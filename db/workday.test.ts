/**
 * Тесты «Рабочего дня» (db/migrations/2026-10-26_workday_checklist.sql):
 * кто видит, правит и отмечает пункты, отметка только за сегодня, клуб пункта
 * — клуб блока, порядок и копия из другого клуба, стартовый набор Lady Stretch.
 *
 * Нужна база с полной схемой — как для db/knowledge-base.test.ts:
 *   bash db/test/build-schema.sh postgres://postgres@localhost:5432/base40_test
 *   TEST_SCHEMA_DATABASE_URL=postgres://postgres@localhost:5432/base40_test bun test db
 * Без переменной тесты пропускаются. Каждый сценарий откатывается.
 */
import { SQL } from "bun";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const url = process.env.TEST_SCHEMA_DATABASE_URL;

type Tx = SQL;

class Rollback extends Error {}

describe.skipIf(!url)("рабочий день (база)", () => {
  let db: SQL;

  beforeAll(() => {
    db = new SQL(url!);
  });
  afterAll(async () => {
    await db.close();
  });

  async function scenario(fn: (tx: Tx) => Promise<void>) {
    try {
      await db.begin(async (tx) => {
        await fn(tx as unknown as Tx);
        throw new Rollback();
      });
    } catch (e) {
      if (!(e instanceof Rollback)) throw e;
    }
  }

  async function failure(tx: Tx, run: () => Promise<unknown>): Promise<string | null> {
    await tx`savepoint t`;
    try {
      await run();
      await tx`release savepoint t`;
      return null;
    } catch (e) {
      await tx`rollback to savepoint t`;
      return (e as Error).message;
    }
  }

  async function user(tx: Tx): Promise<string> {
    await tx`set local session_replication_role = replica`;
    const [{ id }] = await tx`insert into auth.users (email) values (${`u-${crypto.randomUUID()}@example.com`}) returning id`;
    await tx`set local session_replication_role = origin`;
    return id as string;
  }

  async function studio(tx: Tx, name = "Тест"): Promise<string> {
    const [{ id }] = await tx`insert into studios (name, format) values (${name}, 'packages') returning id`;
    return id as string;
  }

  async function staff(tx: Tx, studioId: string, role = "admin", name = "Сотрудник"): Promise<string> {
    const id = await user(tx);
    await tx`insert into user_roles (user_id, studio_id, role) values (${id}, ${studioId}, ${role}::app_role)`;
    await tx`insert into profiles (id, studio_id, full_name) values (${id}, ${studioId}, ${name})
             on conflict (id) do update set full_name = excluded.full_name`;
    return id;
  }

  async function as(tx: Tx, userId: string) {
    await tx`select set_config('request.jwt.claim.sub', ${userId}::text, true)`;
    await tx`set local role authenticated`;
  }
  async function asServer(tx: Tx) {
    await tx`reset role`;
    await tx`select set_config('request.jwt.claim.sub', '', true)`;
  }

  /** Открыть раздел сотрудникам клуба (2026-12-28: по умолчанию — только руководству). */
  async function open(tx: Tx, studioId: string) {
    await tx`insert into workday_settings (studio_id, staff_visible, opened_on) values (${studioId}, true, workday_today())
             on conflict (studio_id) do update set staff_visible = true, opened_on = workday_today()`;
  }

  /** Человек модели прав: сетевые права — из access_user_rights. */
  async function managed(tx: Tx, userId: string, rights: string[]) {
    await tx`insert into access_user_rights (user_id, portal, rights) values (${userId}, true, ${rights}::text[])
             on conflict (user_id) do update set portal = true, rights = excluded.rights`;
  }

  async function setup(tx: Tx) {
    const s = await studio(tx);
    const s2 = await studio(tx);
    const owner = await staff(tx, s, "owner", "Владелец");
    const admin = await staff(tx, s, "admin", "Анна Админ");
    const trainer = await staff(tx, s, "trainer", "Тренер");
    const other = await staff(tx, s2, "owner", "Чужой");
    const client = await user(tx);
    await open(tx, s);
    await open(tx, s2);
    await as(tx, owner);
    const [{ id: sec }] = await tx`
      insert into workday_sections (studio_id, title, sort_order) values (${s}, 'Начало рабочего дня', 1) returning id`;
    const [{ id: item }] = await tx`
      insert into workday_items (section_id, title, due_time, sort_order)
      values (${sec}, '  Включить свет  ', '10:00', 1) returning id, studio_id, title`.then((r) => {
      expect(r[0].studio_id).toBe(s);
      expect(r[0].title).toBe("Включить свет");
      return r;
    });
    await asServer(tx);
    return { s, s2, owner, admin, trainer, other, client, sec, item: item as string };
  }

  test("права: читают сотрудники клуба, правит только владелец клуба", () =>
    scenario(async (tx) => {
      const { s, admin, trainer, other, client, sec, item } = await setup(tx);

      for (const who of [admin, trainer]) {
        await as(tx, who);
        expect((await tx`select id from workday_items where studio_id = ${s}`).length).toBe(1);
        expect((await tx`select id from workday_sections where studio_id = ${s}`).length).toBe(1);
        expect(
          await failure(tx, () => tx`insert into workday_items (section_id, title) values (${sec}, 'Ещё')`),
        ).toContain("row-level security");
        await tx`update workday_items set title = 'Взлом' where id = ${item}`;
        await asServer(tx);
        expect((await tx`select title from workday_items where id = ${item}`)[0].title).toBe("Включить свет");
      }

      for (const who of [other, client]) {
        await as(tx, who);
        expect((await tx`select id from workday_items where studio_id = ${s}`).length).toBe(0);
        expect(
          await failure(tx, () => tx`insert into workday_checks (item_id) values (${item})`),
        ).toContain("row-level security");
        await asServer(tx);
      }
    }));

  test("отметка: кто и когда ставит база, только сегодня, снять — только сегодняшнюю", () =>
    scenario(async (tx) => {
      const { s, admin, trainer, item } = await setup(tx);
      await as(tx, admin);
      const [check] = await tx`
        insert into workday_checks (item_id, studio_id, checked_by, checked_by_name)
        values (${item}, ${crypto.randomUUID()}, ${trainer}, 'Подделка')
        returning studio_id, day, checked_by, checked_by_name, (day = workday_today()) as today`;
      expect(check.studio_id).toBe(s);
      expect(check.checked_by).toBe(admin);
      expect(check.checked_by_name).toBe("Анна Админ");
      expect(check.today).toBe(true);

      // Повторная отметка того же пункта — дубль, клиент её пропускает.
      expect(await failure(tx, () => tx`insert into workday_checks (item_id) values (${item})`)).toContain(
        "duplicate key",
      );
      // Вчерашним днём не отметить.
      expect(
        await failure(
          tx,
          () => tx`insert into workday_checks (item_id, day) values (${item}, workday_today() - 1)`,
        ),
      ).toContain("workday_not_today");
      await asServer(tx);

      // Вчерашняя отметка (история) не снимается, сегодняшнюю снимает любой сотрудник.
      await tx`alter table workday_checks disable trigger workday_checks_bi`;
      await tx`insert into workday_checks (item_id, day, studio_id) values (${item}, workday_today() - 1, ${s})`;
      await tx`alter table workday_checks enable trigger workday_checks_bi`;
      await as(tx, trainer);
      await tx`delete from workday_checks where item_id = ${item}`;
      await asServer(tx);
      const left = await tx`select (day = workday_today() - 1) as yesterday from workday_checks where item_id = ${item}`;
      expect(left.map((r) => r.yesterday)).toEqual([true]);
    }));

  test("пункт не переезжает в блок другого клуба", () =>
    scenario(async (tx) => {
      const { s2, owner, other, item } = await setup(tx);
      await as(tx, other);
      const [{ id: foreign }] = await tx`
        insert into workday_sections (studio_id, title) values (${s2}, 'Чужой блок') returning id`;
      await asServer(tx);
      await as(tx, owner);
      expect(
        await failure(tx, () => tx`update workday_items set section_id = ${foreign} where id = ${item}`),
      ).toContain("workday_other_studio");
      await asServer(tx);
    }));

  test("порядок одним запросом и копия из другого клуба", () =>
    scenario(async (tx) => {
      const { s, s2, owner, other, admin, sec, item } = await setup(tx);
      await as(tx, owner);
      const [{ id: item2 }] = await tx`
        insert into workday_items (section_id, title, sort_order) values (${sec}, 'Включить музыку', 2) returning id`;
      await tx`select workday_reorder('item', ${[item2, item]}::uuid[])`;
      // Промежуток «с — до» и показ описания сразу (2026-11-03).
      await tx`update workday_items set start_time = '09:00', due_time = '10:00',
                 details = 'См. **регламент**', details_expanded = true where id = ${item}`;
      expect(
        await failure(tx, () => tx`update workday_items set start_time = '11:00' where id = ${item}`),
      ).toContain("workday_items_time_range_check");
      expect(
        await failure(tx, () => tx`update workday_items set start_time = '08:00' where id = ${item2}`),
      ).toContain("workday_items_time_range_check");
      const order = await tx`select id from workday_items where section_id = ${sec} order by sort_order`;
      expect(order.map((r) => r.id)).toEqual([item2, item]);
      await tx`insert into workday_checks (item_id) values (${item})`;
      await asServer(tx);

      // Владелец другого клуба копирует набор себе — но в чужой клуб не может.
      await tx`insert into user_roles (user_id, studio_id, role) values (${other}, ${s}, 'admin')`;
      await as(tx, other);
      expect(await failure(tx, () => tx`select workday_copy(${s2}, ${s})`)).toContain("workday_forbidden");
      const [{ workday_copy: copied }] = await tx`select workday_copy(${s}, ${s2})`;
      expect(copied).toBe(2);
      const items = await tx`
        select i.title, i.due_time, i.studio_id from workday_items i
          join workday_sections ws on ws.id = i.section_id
         where ws.studio_id = ${s2} order by i.sort_order`;
      expect(items.map((r) => r.title)).toEqual(["Включить музыку", "Включить свет"]);
      expect(items.every((r) => r.studio_id === s2)).toBe(true);
      const [copiedItem] = await tx`
        select start_time, due_time, details_expanded from workday_items
         where studio_id = ${s2} and title = 'Включить свет'`;
      expect([copiedItem.start_time, copiedItem.due_time, copiedItem.details_expanded]).toEqual([
        "09:00:00",
        "10:00:00",
        true,
      ]);
      await asServer(tx);

      // Администратор клуба копировать в свой клуб не может.
      await as(tx, admin);
      expect(await failure(tx, () => tx`select workday_copy(${s2}, ${s})`)).toContain("workday_forbidden");
      await asServer(tx);
    }));

  test("стартовый набор Lady Stretch: Сабуртало и Ваке, повтор не задваивает", () =>
    scenario(async (tx) => {
      const sab = await studio(tx, "Lady Stretch Сабуртало");
      const vake = await studio(tx, "Ваке");
      const sql = readFileSync(
        new URL("./migrations/2026-10-26_workday_checklist.sql", import.meta.url),
        "utf8",
      );
      await tx.unsafe(sql);
      await tx.unsafe(sql);
      const rows = await tx`
        select ws.studio_id, ws.title as section, count(i.id)::int as items,
               bool_or(i.title like 'Открыть дверь в массажный кабинет%') as massage
          from workday_sections ws
          join workday_items i on i.section_id = ws.id
         where ws.studio_id in (${sab}, ${vake})
         group by ws.studio_id, ws.title, ws.sort_order
         order by ws.studio_id = ${sab} desc, ws.sort_order`;
      expect(rows.map((r) => [r.section, r.items, r.massage])).toEqual([
        ["Начало рабочего дня", 11, true],
        ["Рабочий день", 11, false],
        ["Конец рабочего дня", 10, false],
        ["Начало рабочего дня", 11, false],
        ["Рабочий день", 11, false],
        ["Конец рабочего дня", 10, false],
      ]);
      const [report] = await tx`
        select details from workday_items
         where studio_id = ${vake} and title like 'Написать утренний отчет%'`;
      expect(report.details).toContain("Ваке 25.07");
    }));

  test("кто сегодня на смене: только сегодня, только своему клубу", () =>
    scenario(async (tx) => {
      const s = await studio(tx);
      const s2 = await studio(tx, "Другой");
      const admin = await staff(tx, s, "admin");
      const outsider = await staff(tx, s2, "admin");
      await open(tx, s);
      const [{ id: anna }] = await tx`
        insert into trainers (full_name, role, photo_url) values ('Анна', 'admin', 'a.jpg') returning id`;
      const [{ id: olga }] = await tx`
        insert into trainers (full_name, role) values ('Ольга', 'admin') returning id`;
      await tx`insert into admin_shifts (studio_id, trainer_id, shift_date) values
        (${s}, ${anna}, workday_today()),
        (${s}, ${olga}, workday_today() + 1),
        (${s2}, ${olga}, workday_today())`;

      // Смены «Графика» администратор без раздела «Сотрудники» напрямую не
      // читает — только имя и фото сегодняшней смены своего клуба.
      await as(tx, admin);
      const rows = await tx`select * from workday_admins_today(${s})`;
      expect(rows.map((r) => [r.full_name, r.photo_url])).toEqual([["Анна", "a.jpg"]]);
      await asServer(tx);

      await as(tx, outsider);
      expect(await failure(tx, () => tx`select * from workday_admins_today(${s})`)).toContain("workday_forbidden");
      await asServer(tx);
    }));

  test("пока раздел закрыт — видит только суперадминистратор; открывает он же", () =>
    scenario(async (tx) => {
      const { s, owner, admin, item } = await setup(tx);
      await tx`update workday_settings set staff_visible = false, opened_on = null, tracked_from = workday_today() - 30
                where studio_id = ${s}`;
      const boss = await staff(tx, s, "owner", "Руководство");
      await managed(tx, boss, ["portal.admin"]);
      await managed(tx, owner, []);
      const count = async () => (await tx`select id from workday_items where studio_id = ${s}`).length;

      for (const who of [admin, owner]) {
        await as(tx, who);
        expect(await count()).toBe(0);
        expect((await tx`select id from workday_tags`).length).toBe(0);
        // Что раздел закрыт, сотрудник знает — по этому прячется кнопка.
        expect((await tx`select staff_visible from workday_settings where studio_id = ${s}`)[0].staff_visible).toBe(false);
        expect(await failure(tx, () => tx`insert into workday_checks (item_id) values (${item})`)).toContain("row-level");
        expect(await failure(tx, () => tx`select workday_set_visible(${s}, true)`)).toContain("workday_forbidden");
        expect(await failure(tx, () => tx`select workday_day(${[s]}::uuid[], workday_today())`)).toContain("workday_forbidden");
        await asServer(tx);
      }

      await as(tx, boss);
      expect(await count()).toBe(1);
      await tx`select workday_set_visible(${s}, true)`;
      await asServer(tx);
      const [st] = await tx`select staff_visible, tracked_from = workday_today() as fresh from workday_settings where studio_id = ${s}`;
      expect([st.staff_visible, st.fresh]).toEqual([true, true]);

      await as(tx, admin);
      expect(await count()).toBe(1);
      // Анализ — только тем, кто правит пункты; менять доступ — только руководству.
      expect(await failure(tx, () => tx`select workday_report(${[s]}::uuid[], workday_today(), workday_today())`)).toContain("workday_forbidden");
      await asServer(tx);
      await as(tx, owner);
      expect(await failure(tx, () => tx`select workday_set_visible(${s}, false)`)).toContain("workday_forbidden");
      await tx`select workday_day(${[s]}::uuid[], workday_today())`;
      await asServer(tx);
    }));

  test("теги: общие, у пункта — только существующие, удалённый уходит из пунктов", () =>
    scenario(async (tx) => {
      const { owner, admin, item } = await setup(tx);
      await as(tx, owner);
      const [{ id: tag, name }] = await tx`insert into workday_tags (name, color) values ('  #Тест  тег ', 'red') returning id, name`;
      expect(name).toBe("Тест тег");
      expect(await failure(tx, () => tx`insert into workday_tags (name) values ('тест тег')`)).toContain("duplicate key");
      await tx`update workday_items set tag_ids = ${[tag, tag, crypto.randomUUID()]}::uuid[] where id = ${item}`;
      expect((await tx`select tag_ids::text from workday_items where id = ${item}`)[0].tag_ids).toBe(`{${tag}}`);
      await asServer(tx);
      await as(tx, admin);
      expect((await tx`select id from workday_tags where id = ${tag}`).length).toBe(1);
      expect(await failure(tx, () => tx`insert into workday_tags (name) values ('Чужой')`)).toContain("row-level");
      await asServer(tx);
      await as(tx, owner);
      await tx`delete from workday_tags where id = ${tag}`;
      expect((await tx`select tag_ids::text from workday_items where id = ${item}`)[0].tag_ids).toBe("{}");
      await asServer(tx);
    }));

  test("обязательный результат: без текста не отметить, править — только сегодняшний", () =>
    scenario(async (tx) => {
      const { s, owner, admin, trainer, item } = await setup(tx);
      await as(tx, owner);
      expect(await failure(tx, () => tx`update workday_items set requires_result = true where id = ${item}`)).toContain(
        "workday_items_result_check",
      );
      await tx`update workday_items set requires_result = true, result_hint = 'Сколько продаж' where id = ${item}`;
      await asServer(tx);
      await as(tx, admin);
      expect(await failure(tx, () => tx`insert into workday_checks (item_id, result) values (${item}, '  ')`)).toContain(
        "workday_result_required",
      );
      await tx`insert into workday_checks (item_id, result) values (${item}, ' 3 продажи ')`;
      expect((await tx`select result from workday_checks where item_id = ${item}`)[0].result).toBe("3 продажи");
      await tx`update workday_checks set result = '4 продажи' where item_id = ${item} and day = workday_today()`;
      expect(await failure(tx, () => tx`update workday_checks set result = '' where item_id = ${item}`)).toContain(
        "workday_result_required",
      );
      // Кто и когда отметил — не переписать.
      expect(await failure(tx, () => tx`update workday_checks set checked_by = ${trainer} where item_id = ${item}`)).toContain(
        "permission denied",
      );
      await asServer(tx);
      await tx`alter table workday_checks disable trigger user`;
      await tx`insert into workday_checks (item_id, day, studio_id, result) values (${item}, workday_today() - 1, ${s}, 'вчера')`;
      await tx`alter table workday_checks enable trigger user`;
      await as(tx, admin);
      await tx`update workday_checks set result = 'подмена' where item_id = ${item}`;
      const rows = await tx`select result from workday_checks where item_id = ${item} order by day`;
      expect(rows.map((r) => r.result)).toEqual(["вчера", "подмена"]);
      await asServer(tx);
    }));

  type Day = { day: string; done: number; late: number; missed: number; overdue: number; pending: number; admins: { name: string }[] };
  type Item = { title: string; status: string; result: string | null };

  test("анализ: вовремя, поздно, не сделано; правка пунктов не меняет прошлые дни", () =>
    scenario(async (tx) => {
      const { s, s2, owner, sec, item } = await setup(tx);
      await as(tx, owner);
      const [{ id: tag }] = await tx`insert into workday_tags (name) values ('Анализ') returning id`;
      await tx`update workday_items set tag_ids = ${[tag]}::uuid[] where id = ${item}`;
      const [{ id: item2 }] = await tx`
        insert into workday_items (section_id, title, start_time, due_time) values (${sec}, 'Музыка', '09:00', '10:00') returning id`;
      const [{ id: item3 }] = await tx`insert into workday_items (section_id, title) values (${sec}, 'Без времени') returning id`;
      await asServer(tx);
      const [{ id: anna }] = await tx`insert into trainers (full_name, role) values ('Анна', 'admin') returning id`;
      // Позавчера смены нет, вчера — Анна.
      await tx`insert into admin_shifts (studio_id, trainer_id, shift_date) values (${s}, ${anna}, workday_today() - 1)`;
      await tx`update workday_settings set tracked_from = workday_today() - 2, frozen_through = workday_today() - 3 where studio_id = ${s}`;
      await tx`alter table workday_checks disable trigger user`;
      // 10:00:40 по Тбилиси — ещё вовремя, 10:01 — поздно.
      await tx`insert into workday_checks (item_id, day, studio_id, checked_by_name, checked_at, result) values
        (${item}, workday_today() - 1, ${s}, 'Анна', ((workday_today() - 1) + time '10:00:40') at time zone 'Asia/Tbilisi', 'ок'),
        (${item2}, workday_today() - 1, ${s}, 'Анна', ((workday_today() - 1) + time '10:01') at time zone 'Asia/Tbilisi', null)`;
      await tx`alter table workday_checks enable trigger user`;

      const report = async () => {
        const [{ r }] = await tx`select workday_report(${[s]}::uuid[], workday_today() - 10, workday_today() - 1) as r`;
        return r as { days: Day[]; tags: { tag_id: string; done: number; missed: number }[]; items: { title: string }[] };
      };
      const yesterday = async () => {
        const [{ r }] = await tx`select workday_day(${[s]}::uuid[], workday_today() - 1) as r`;
        return r as { admins: { name: string }[]; items: Item[] }[];
      };
      const nums = (d: Day) => [d.done, d.late, d.missed, d.admins.map((a) => a.name).join()];

      await as(tx, owner);
      const before = await report();
      expect(before.days.map(nums)).toEqual([
        [0, 0, 3, ""],
        [1, 1, 1, "Анна"],
      ]);
      // День без смены в тегах и пунктах не считается.
      expect(before.tags.map((t) => [t.tag_id, t.done, t.missed])).toEqual([[tag, 1, 0]]);
      expect(before.items.map((i) => i.title)).toEqual(["Без времени", "Музыка"]);
      const dayBefore = await yesterday();

      // Меняем и удаляем пункты — прошлое сохранилось снимком.
      await tx`update workday_items set title = 'Другое', due_time = '23:00' where id = ${item2}`;
      await tx`delete from workday_items where id = ${item3}`;
      await tx`delete from workday_sections where id = ${sec}`;
      const after = await report();
      expect(after).toEqual(before);
      expect(await yesterday()).toEqual(dayBefore);
      expect(dayBefore[0].items.map((i) => [i.title, i.status, i.result])).toEqual(
        expect.arrayContaining([
          ["Включить свет", "done", "ок"],
          ["Музыка", "late", null],
          ["Без времени", "missed", null],
        ]),
      );
      await asServer(tx);
      // Клуб с историей удаляется целиком.
      await tx`insert into workday_sections (studio_id, title) values (${s}, 'Новый')`;
      expect((await tx`select count(*)::int as n from workday_history where studio_id = ${s}`)[0].n).toBe(6);
      await tx`update profiles set studio_id = ${s2} where studio_id = ${s}`;
      await tx`delete from studios where id = ${s}`;
      expect((await tx`select count(*)::int as n from workday_history where studio_id = ${s}`)[0].n).toBe(0);
    }));

  test("стартовое время и теги: пустое заполняется, поставленное не трогается", () =>
    scenario(async (tx) => {
      const vake = await studio(tx, "Ваке");
      await tx.unsafe(readFileSync(new URL("./migrations/2026-10-26_workday_checklist.sql", import.meta.url), "utf8"));
      await tx`delete from workday_tags`;
      await tx`update workday_items set due_time = '09:15' where studio_id = ${vake} and title like 'Включить Алису%'`;
      const [{ id: end }] = await tx`select id from workday_sections where studio_id = ${vake} and title like 'Конец%'`;
      await tx`insert into workday_items (section_id, title) values (${end}, 'Свой пункт')`;
      await tx.unsafe(readFileSync(new URL("./migrations/2026-12-28_zz_workday_control.sql", import.meta.url), "utf8"));
      const rows = await tx`
        select i.title, to_char(i.start_time, 'HH24:MI') as a, to_char(i.due_time, 'HH24:MI') as b,
               (select string_agg(t.name, ',') from workday_tags t where t.id = any (i.tag_ids)) as tag
          from workday_items i where i.studio_id = ${vake}`;
      expect(rows.every((r) => r.a && r.b && r.a <= r.b)).toBe(true);
      const get = (p: string) => {
        const r = rows.find((x) => x.title.startsWith(p));
        return [r.a, r.b, r.tag];
      };
      expect(get("Включить Алису")).toEqual(["09:15", "09:15", "Подготовка студии"]);
      expect(get("Вынести мусор")).toEqual(["21:00", "21:30", "Уборка"]);
      expect(get("Свой пункт")).toEqual(["21:00", "21:30", null]);
      expect(rows.filter((r) => !r.tag).map((r) => r.title)).toEqual(["Свой пункт"]);
    }));
});
