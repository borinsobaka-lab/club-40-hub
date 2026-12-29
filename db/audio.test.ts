/**
 * Тесты раздела «Аудиоаналитика» (db/migrations/2026-12-28_zzzz_audio_analytics.sql):
 * кто что видит, очередь разбора, отчёт и дашборд, договорённости, голоса за
 * оценки, метрики, пропуска к сервису, стирание файлов, права роли сервиса.
 *
 * Нужна база с полной схемой (db/test/build-schema.sh) и
 * TEST_SCHEMA_DATABASE_URL; без неё пропускаются. Каждый сценарий откатывается.
 */
import { SQL } from "bun";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

const url = process.env.TEST_SCHEMA_DATABASE_URL;
type Tx = SQL;
class Rollback extends Error {}

describe.skipIf(!url)("Аудиоаналитика (база)", () => {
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
  async function as(tx: Tx, userId: string) {
    await tx`reset role`;
    await tx`select set_config('request.jwt.claim.sub', ${userId}::text, true)`;
    await tx`set local role authenticated`;
  }
  async function asOwner(tx: Tx) {
    await tx`reset role`;
    await tx`select set_config('request.jwt.claim.sub', '', true)`;
  }
  async function asWorker(tx: Tx) {
    await asOwner(tx);
    await tx`set local role audio_worker`;
  }
  async function person(tx: Tx, studioId: string, name: string, rights: string[]) {
    await tx`set local session_replication_role = replica`;
    const [{ id }] =
      await tx`insert into auth.users (email) values (${`u-${crypto.randomUUID()}@example.com`}) returning id`;
    await tx`insert into user_roles (user_id, studio_id, role) values (${id}, ${studioId}, 'admin')`;
    await tx`insert into profiles (id, studio_id, full_name) values (${id}, ${studioId}, ${name})`;
    await tx`insert into access_user_rights (user_id, portal, rights) values (${id}, true, ${tx.array(rights, "text")})`;
    await tx`set local session_replication_role = origin`;
    return id as string;
  }
  const trainer = async (tx: Tx, name: string, role: string, studio: string | null) => {
    const [{ id }] =
      await tx`insert into trainers (full_name, role) values (${name}, ${role}) returning id`;
    if (studio)
      await tx`insert into trainer_studios (trainer_id, studio_id) values (${id}, ${studio})`;
    return id as string;
  };
  const shift = async (tx: Tx, p: Record<string, unknown>) => {
    const row = { status: "done", dialogs_total: 0, sales_count: 0, cost_usd: 0.5, ...p };
    const [{ id }] = await tx`insert into audio_recordings ${tx(row)} returning id`;
    return id as string;
  };
  const dialog = async (tx: Tx, rec: string, start: number, type = "sale") => {
    const [{ id }] =
      await tx`insert into audio_dialogs (recording_id, start_s, end_s, type, brief) values (${rec}, ${start}, ${start + 60}, ${type}, 'Абонемент') returning id`;
    return id as string;
  };
  const evaluate = (tx: Tx, rec: string, dlg: string, metric: string, score: number | null) =>
    tx`insert into audio_evaluations (recording_id, dialog_id, metric_id, applicable, score) values (${rec}, ${dlg}, ${metric}, ${score !== null}, ${score})`;

  async function setup(tx: Tx) {
    const [{ id: a }] =
      await tx`insert into studios (name, format, address) values ('Клуб А', 'packages', 'Ваке') returning id`;
    const [{ id: b }] =
      await tx`insert into studios (name, format) values ('Клуб Б', 'packages') returning id`;
    const anna = await trainer(tx, "Анна", "admin", a);
    const keto = await trainer(tx, "Кето", "senior_admin", b);
    const work = ["audio.dashboard", "audio.shifts", "audio.agreements"];
    const setup = ["audio.script", "audio.metrics", "audio.app", "audio.settings"];
    const boss = await person(tx, a, "Босс", [...work, ...setup, "audio.manage"]);
    const viewer = await person(tx, a, "Старшая", [...work, "audio.view"]);
    const desk = await person(tx, a, "Анна Админ", work);
    const other = await person(tx, a, "Посторонний", []);
    const [{ id: metric }] =
      await tx`insert into audio_metrics (name, prompt) values ('Продажа', 'Оцени качество продажи') returning id`;
    return {
      a: a as string,
      b: b as string,
      anna,
      keto,
      boss,
      viewer,
      desk,
      other,
      metric: metric as string,
    };
  }

  test("видимость: чужие смены закрыты, таблицы напрямую не читаются", () =>
    scenario(async (tx) => {
      const s = await setup(tx);
      const mine = await shift(tx, { studio_id: s.a, trainer_id: s.anna, date: "2026-12-01" });
      const alien = await shift(tx, { studio_id: s.b, trainer_id: s.keto, date: "2026-12-01" });
      const nobody = await shift(tx, { studio_id: s.b, trainer_id: null, date: "2026-12-01" });
      const dlg = await dialog(tx, alien, 10);
      await tx`insert into audio_turns (dialog_id, speaker, start_s, end_s, text) values (${dlg}, 'speaker_0', 10, 12, 'Здравствуйте')`;

      await as(tx, s.other);
      expect((await tx`select audio_status() as s`)[0].s).toBeNull();
      expect(await failure(tx, () => tx`select audio_days()`)).toContain("Нет доступа");
      expect(await failure(tx, () => tx`select * from audio_recordings`)).toContain(
        "permission denied",
      );

      // «Свои», пока не отмечено, кто он в справочнике, — ничего.
      await as(tx, s.desk);
      expect((await tx`select audio_days() as d`)[0].d.total).toBe(0);
      expect(await failure(tx, () => tx`select audio_report(${nobody})`)).toContain("не найдена");
      expect((await tx`select audio_summary('2026-12-01', '2026-12-02') as d`)[0].d.unlinked).toBe(
        true,
      );
      await as(tx, s.boss);
      const people = (await tx`select audio_people_list() as p`)[0].p;
      expect(people.map((p: { user_id: string }) => p.user_id)).toEqual([s.desk]);
      await tx`select audio_people_set(${s.desk}, ${s.anna})`;

      await as(tx, s.desk);
      const days = (await tx`select audio_days() as d`)[0].d;
      expect(days.rows.map((r: { id: string }) => r.id)).toEqual([mine]);
      expect(days.rows[0].cost_usd).toBeUndefined();
      expect(await failure(tx, () => tx`select audio_report(${alien})`)).toContain("не найдена");
      expect(await failure(tx, () => tx`select audio_turns_of(${dlg})`)).toContain("не найдена");
      expect(await failure(tx, () => tx`select audio_ticket('audio', ${alien})`)).toContain(
        "не найдена",
      );
      expect(await failure(tx, () => tx`select audio_process(${mine})`)).toContain("Нет доступа");
      expect(await failure(tx, () => tx`select audio_metrics_list()`)).toContain("Нет доступа");
      expect(await failure(tx, () => tx`select audio_can_manage()`)).toContain("permission denied");

      await as(tx, s.viewer);
      expect((await tx`select audio_days() as d`)[0].d.total).toBe(3);
      expect((await tx`select audio_days(${tx.array([s.b], "uuid")}) as d`)[0].d.total).toBe(2);
      expect((await tx`select audio_turns_of(${dlg}) as t`)[0].t[0].text).toBe("Здравствуйте");
      expect(await failure(tx, () => tx`select audio_delete(${mine})`)).toContain("Нет доступа");
    }));

  test("подразделы: право открывает только свой, «все смены» — отдельно", () =>
    scenario(async (tx) => {
      const s = await setup(tx);
      const id = await shift(tx, { studio_id: s.a, trainer_id: s.anna, date: "2026-12-01" });
      const calls: Record<string, () => Promise<unknown>> = {
        dashboard: () => tx`select audio_summary('2026-12-01', '2026-12-02')`,
        shifts: () => tx`select audio_days()`,
        agreements: () => tx`select audio_agreements_list()`,
        script: () => tx`select audio_script_get()`,
        metrics: () => tx`select audio_metrics_list()`,
        app: () => tx`select audio_releases_list()`,
        settings: () => tx`select audio_people_list()`,
      };
      for (const own of Object.keys(calls)) {
        await asOwner(tx);
        const user = await person(tx, s.a, `Только ${own}`, [`audio.${own}`]);
        await as(tx, user);
        expect((await tx`select audio_status() as s`)[0].s.can_view_all).toBe(false);
        for (const [key, run] of Object.entries(calls)) {
          const error = await failure(tx, run);
          if (key === own) expect(error).toBeNull();
          else expect(error).toContain("Нет доступа");
        }
        // Имена сотрудников — только тому, кто видит все смены или связывает людей.
        const dir = (await tx`select audio_directory() as d`)[0].d;
        expect(dir.trainers.length > 0).toBe(own === "settings");
      }
      // «Все смены» без «Смен» саму смену не открывают.
      await asOwner(tx);
      const lead = await person(tx, s.a, "Без смен", ["audio.agreements", "audio.view"]);
      await as(tx, lead);
      for (const run of [
        () => tx`select audio_report(${id})`,
        () => tx`select audio_ticket('audio', ${id})`,
        () => tx`select audio_review_set(${id}, true)`,
        () => tx`select audio_process(${id})`,
      ])
        expect(await failure(tx, run)).toContain("Нет доступа");
    }));

  test("роль «Администратор клуба»: три подраздела и только свои; суперадминистратору — всё", () =>
    scenario(async (tx) => {
      const keys = async (system: string) =>
        (
          await tx`select rp.perm_key as k from access_role_permissions rp join access_roles r on r.id = rp.role_id
                    where r.system_key = ${system} and rp.perm_key like 'audio.%' order by 1`
        ).map((r) => r.k);
      expect(await keys("studio_admin")).toEqual([
        "audio.agreements",
        "audio.dashboard",
        "audio.shifts",
      ]);
      await tx`set local session_replication_role = replica`;
      const [{ id }] =
        await tx`insert into auth.users (email) values (${`u-${crypto.randomUUID()}@example.com`}) returning id`;
      await tx`set local session_replication_role = origin`;
      await tx`insert into portal_users (user_id) values (${id}) on conflict do nothing`;
      await tx`insert into access_assignments (role_id, subject_type, user_id, scope_type)
               select id, 'user', ${id}, 'all' from access_roles where system_key = 'superadmin'`;
      await tx`select access_flush()`;
      const [{ rights }] =
        await tx`select array_to_json(rights) as rights from access_user_rights where user_id = ${id}`;
      expect(rights.filter((r: string) => r.startsWith("audio."))).toHaveLength(9);
    }));

  test("очередь: завершить, обработать, удалить; файлы уходят на стирание", () =>
    scenario(async (tx) => {
      const s = await setup(tx);
      const id = await shift(tx, {
        studio_id: s.a,
        trainer_id: s.anna,
        date: "2026-12-01",
        status: "recording",
      });
      await as(tx, s.boss);
      expect(await failure(tx, () => tx`select audio_process(${id})`)).toContain("не завершена");
      expect(await failure(tx, () => tx`select audio_finish(${id})`)).toContain("только удалить");
      await asOwner(tx);
      await tx`insert into audio_segments (recording_id, idx, key) values (${id}, 0, 'x')`;
      await as(tx, s.boss);
      await tx`select audio_finish(${id})`;
      await tx`select audio_process(${id}, true)`;
      expect(await failure(tx, () => tx`select audio_process(${id})`)).toContain("уже в очереди");
      await asOwner(tx);
      const [row] = await tx`select * from audio_recordings where id = ${id}`;
      expect([row.status, row.full_rerun, row.attempts]).toEqual(["queued", true, 0]);

      await tx`update audio_recordings set status = 'processing', heartbeat_at = now() where id = ${id}`;
      await as(tx, s.boss);
      expect(await failure(tx, () => tx`select audio_delete(${id})`)).toContain("разбирается");
      await asOwner(tx);
      await tx`update audio_recordings set heartbeat_at = now() - interval '11 minutes' where id = ${id}`;
      await as(tx, s.boss);
      expect((await tx`select audio_days() as d`)[0].d.rows[0].stale).toBe(true);
      await tx`select audio_process(${id})`;
      await tx`select audio_delete(${id})`;
      await asOwner(tx);
      expect((await tx`select prefix from audio_file_purge`).map((r) => r.prefix)).toEqual([
        `recordings/${id}/`,
        `transcripts/${id}.json`,
      ]);
    }));

  test("дашборд: конверсия по сумме, сравнение с прошлым периодом, «свои» — только свои", () =>
    scenario(async (tx) => {
      const s = await setup(tx);
      const day = async (
        date: string,
        t: string,
        studio: string,
        dialogs: number,
        sales: number,
        scores: (number | null)[],
      ) => {
        const id = await shift(tx, {
          studio_id: studio,
          trainer_id: t,
          date,
          dialogs_total: dialogs,
          sales_count: sales,
          speech_duration_s: 100,
        });
        for (const [i, score] of scores.entries())
          await evaluate(tx, id, await dialog(tx, id, i * 100), s.metric, score);
      };
      await day("2026-12-05", s.anna, s.a, 1, 1, [10]);
      await day("2026-12-06", s.anna, s.a, 9, 1, [4, 4, null]);
      await day("2026-12-06", s.keto, s.b, 10, 5, [8]);
      await day("2026-12-03", s.anna, s.a, 4, 2, [5]);
      // Не разобранная смена и смена вне обоих периодов в расчёт не идут.
      await shift(tx, {
        studio_id: s.a,
        date: "2026-12-06",
        status: "uploaded",
        dialogs_total: 99,
      });
      await day("2026-11-01", s.anna, s.a, 50, 50, [1]);

      await as(tx, s.boss);
      const all = (await tx`select audio_summary('2026-12-05', '2026-12-07') as d`)[0].d;
      expect(all.prev_from).toBe("2026-12-02");
      expect(all.totals).toMatchObject({ shifts: 3, dialogs: 20, sales: 7, conversion: 0.35 });
      expect(all.totals.cost_usd).toBeCloseTo(1.5);
      expect(all.previous).toMatchObject({ shifts: 1, dialogs: 4, sales: 2, conversion: 0.5 });
      expect(all.metrics).toHaveLength(1);
      expect(all.metrics[0]).toMatchObject({ triggered: 4, avg_score: 6.5, prev_avg_score: 5 });
      expect(all.people.map((p: { name: string }) => p.name)).toEqual(["Анна", "Кето"]);
      expect(all.people[0].metrics[0]).toMatchObject({ avg_score: 6, prev_avg_score: 5 });
      expect(all.trend.map((t: { date: string }) => t.date)).toEqual(["2026-12-05", "2026-12-06"]);
      expect(all.trend[1].scores[s.metric]).toBe(5.3);

      const club = (
        await tx`select audio_summary('2026-12-05', '2026-12-07', null, ${tx.array([s.b], "uuid")}) as d`
      )[0].d;
      expect(club.totals.shifts).toBe(1);
      const empty = (await tx`select audio_summary('2020-01-01', '2020-01-02') as d`)[0].d;
      expect(empty.totals).toMatchObject({ shifts: 0, dialogs: 0, conversion: null });

      await tx`select audio_people_set(${s.desk}, ${s.anna})`;
      await as(tx, s.desk);
      const own = (await tx`select audio_summary('2026-12-05', '2026-12-07', ${s.keto}) as d`)[0].d;
      expect(own.totals).toMatchObject({ shifts: 2, dialogs: 10 });
      expect(own.totals.cost_usd).toBeUndefined();
    }));

  test("договорённости: всплывают в следующей смене, итог подводит руководитель", () =>
    scenario(async (tx) => {
      const s = await setup(tx);
      const first = await shift(tx, { studio_id: s.a, trainer_id: s.anna, date: "2026-12-01" });
      const second = await shift(tx, { studio_id: s.b, trainer_id: s.anna, date: "2026-12-02" });
      const dlg = await dialog(tx, first, 30);
      await as(tx, s.boss);
      await tx`select audio_people_set(${s.desk}, ${s.anna})`;
      await tx`select audio_agreement_add(${first}, 'Спрашивать про цель', ${dlg})`;
      expect(
        await failure(
          tx,
          () => tx`select audio_agreement_add(${second}, 'Чужой разговор', ${dlg})`,
        ),
      ).toContain("не найден");
      const report = async (id: string) =>
        (await tx`select audio_report(${id}) as r`)[0].r as {
          agreements: { id: string; dialog_start_s: number }[];
          carried: { id: string; text: string }[];
        };
      expect((await report(first)).carried).toHaveLength(0);
      expect((await report(first)).agreements[0].dialog_start_s).toBe(30);
      const [carried] = (await report(second)).carried;
      expect(carried.text).toBe("Спрашивать про цель");

      await as(tx, s.desk);
      expect((await tx`select audio_status() as s`)[0].s.open_agreements).toBe(1);
      expect(
        await failure(tx, () => tx`select audio_agreement_mark(${carried.id}, 'done')`),
      ).toContain("Нет доступа");
      expect(await failure(tx, () => tx`select audio_agreement_delete(${carried.id})`)).toContain(
        "только свою",
      );
      await as(tx, s.viewer);
      await tx`select audio_agreement_mark(${carried.id}, 'done', ${second})`;
      expect((await report(second)).carried).toHaveLength(0);
      const [closed] = (await tx`select audio_agreements_list('closed') as l`)[0].l;
      expect(closed).toMatchObject({ status: "done", resolved_by_name: "Старшая" });
      expect(closed.resolved_recording_id).toBe(second);
    }));

  test("скрипт: сценарии становятся метриками, правятся только в скрипте", () =>
    scenario(async (tx) => {
      const s = await setup(tx);
      const save = (fields: Record<string, string>) =>
        tx`select audio_script_save((${JSON.stringify(fields)}::text)::jsonb)`;
      const metrics = async () =>
        (await tx`select audio_metrics_list() as m`)[0].m.filter(
          (m: { script_key: string | null }) => m.script_key,
        );
      await as(tx, s.viewer);
      expect(await failure(tx, () => save({}))).toContain("Нет доступа");
      expect(await failure(tx, () => tx`select audio_script_get()`)).toContain("Нет доступа");

      await as(tx, s.boss);
      const sale = "1. Спросить об ощущениях после занятия. 2. Показать абонементы";
      const renewal = "1. Напомнить об остатке занятий. 2. Предложить продление";
      await save({ prices: " 50 занятий — 990 ₾ ", sale, renewal, лишнее: "x" });
      const got = (await tx`select audio_script_get() as g`)[0].g;
      expect(got.fields.prices).toBe("50 занятий — 990 ₾");
      expect(got.fields["лишнее"]).toBeUndefined();
      expect(got.updated_by_name).toBe("Босс");
      let list = await metrics();
      expect(list.map((m: { script_key: string }) => m.script_key)).toEqual(["sale", "renewal"]);
      expect(list[0].prompt).toBe(sale);

      // Повтор правит ту же метрику, пустое поле выключает.
      const id = list[0].id;
      await save({ sale: `${sale}. 3. Договориться о следующем шаге` });
      list = await metrics();
      expect(list[0].id).toBe(id);
      expect(list.map((m: { active: boolean }) => m.active)).toEqual([true, false]);
      expect(await failure(tx, () => save({ call: "коротко" }))).toContain("слишком короткий");
      expect(await failure(tx, () => save({ about: "я".repeat(15001) }))).toContain("15 000");
      for (const run of [
        () => tx`select audio_metric_delete(${id})`,
        () => tx`select audio_metric_set_active(${id}, false)`,
        () => tx`select audio_metric_save(${id}, 'Другое', 'Другая инструкция', 5)`,
      ])
        expect(await failure(tx, run)).toContain("берётся из скрипта");

      await asWorker(tx);
      expect((await tx`select fields from audio_script`)[0].fields.sale).toContain("ощущениях");
    }));

  test("«Разобрано»: ставит руководитель и только у разобранной ИИ смены", () =>
    scenario(async (tx) => {
      const s = await setup(tx);
      const base = { studio_id: s.a, trainer_id: s.anna, date: "2026-12-01" };
      const id = await shift(tx, base);
      const raw = await shift(tx, { ...base, status: "uploaded" });
      await tx`insert into audio_people (user_id, trainer_id) values (${s.desk}, ${s.anna})`;
      const ids = async (status: string) =>
        (await tx`select audio_days(p_status => ${status}) as d`)[0].d.rows.map(
          (r: { id: string }) => r.id,
        );
      await as(tx, s.desk);
      expect(await failure(tx, () => tx`select audio_review_set(${id}, true)`)).toContain(
        "Нет доступа",
      );
      await as(tx, s.viewer);
      expect(await failure(tx, () => tx`select audio_review_set(${raw}, true)`)).toContain(
        "дождитесь разбора",
      );
      expect(await ids("to_review")).toEqual([id]);
      await tx`select audio_review_set(${id}, true, ' Обсудили цену ')`;
      expect([await ids("to_review"), await ids("reviewed")]).toEqual([[], [id]]);
      await as(tx, s.desk);
      const r = (await tx`select audio_report(${id}) as r`)[0].r.recording;
      expect([r.review_note, r.reviewed_by_name, !!r.reviewed_at]).toEqual([
        "Обсудили цену",
        "Старшая",
        true,
      ]);
      await as(tx, s.viewer);
      await tx`select audio_review_set(${id}, false)`;
      expect(await ids("to_review")).toEqual([id]);
    }));

  test("голоса: повторный меняет мнение, пересчёт смены их не стирает", () =>
    scenario(async (tx) => {
      const s = await setup(tx);
      const rec = await shift(tx, {
        studio_id: s.a,
        trainer_id: s.anna,
        trainer_name: "Анна",
        date: "2026-12-01",
      });
      const dlg = await dialog(tx, rec, 45);
      await evaluate(tx, rec, dlg, s.metric, 3);
      await as(tx, s.boss);
      await tx`select audio_people_set(${s.desk}, ${s.anna})`;
      await as(tx, s.desk);
      await tx`select audio_vote(${dlg}, ${s.metric}, true)`;
      await tx`select audio_vote(${dlg}, ${s.metric}, false, 'Клиент спешил')`;
      const votes = (await tx`select audio_report(${rec}) as r`)[0].r.feedback;
      expect(votes).toHaveLength(1);
      expect(votes[0]).toMatchObject({ agree: false, mine: true, author_name: "Анна Админ" });
      await as(tx, s.boss);
      expect((await tx`select audio_report(${rec}) as r`)[0].r.feedback[0].mine).toBe(false);

      await asOwner(tx);
      await tx`delete from audio_dialogs where recording_id = ${rec}`;
      await as(tx, s.boss);
      const [m] = (await tx`select audio_metrics_list() as m`)[0].m;
      expect(m.disagreements).toHaveLength(1);
      expect(m.disagreements[0]).toMatchObject({ start_s: 45, comment: "Клиент спешил" });

      const dlg2 = await (async () => {
        await asOwner(tx);
        const id = await dialog(tx, rec, 45);
        await evaluate(tx, rec, id, s.metric, 9);
        return id;
      })();
      await as(tx, s.desk);
      await tx`select audio_vote(${dlg2}, ${s.metric}, true)`;
      await tx`select audio_vote(${dlg2}, ${s.metric}, null)`;
      expect((await tx`select audio_report(${rec}) as r`)[0].r.feedback).toHaveLength(0);
    }));

  test("метрики: проверка полей, удаление уносит оценки", () =>
    scenario(async (tx) => {
      const s = await setup(tx);
      const rec = await shift(tx, { studio_id: s.a, date: "2026-12-01" });
      await evaluate(tx, rec, await dialog(tx, rec, 0), s.metric, 7);
      await as(tx, s.boss);
      expect(
        await failure(tx, () => tx`select audio_metric_save(null, 'Т', 'длинная инструкция', 5)`),
      ).toContain("название");
      const [{ id }] =
        await tx`select audio_metric_save(null, ' Приветствие ', 'Оцени приветствие клиента', 5) as id`;
      await tx`select audio_metric_set_active(${id}, false)`;
      const list = (await tx`select audio_metrics_list() as m`)[0].m;
      expect(list.map((m: { name: string }) => m.name)).toEqual(["Продажа", "Приветствие"]);
      expect(list[1]).toMatchObject({ scale_max: 5, active: false });
      await tx`select audio_metric_delete(${s.metric})`;
      expect((await tx`select audio_report(${rec}) as r`)[0].r.metrics).toEqual([]);
    }));

  test("сервис: списки приложения, пропуска, ключ; остальной портал закрыт", () =>
    scenario(async (tx) => {
      const s = await setup(tx);
      await trainer(tx, "Ушедшая", "admin", null);
      await trainer(tx, "Тренер", "trainer", s.a);
      const rec = await shift(tx, { studio_id: s.a, date: "2026-12-01", audio_key: "k" });
      const silent = await shift(tx, { studio_id: s.a, date: "2026-12-02" });
      await as(tx, s.boss);
      await tx`select audio_studio_show(${s.b}, false)`;
      const [{ key }] = await tx`select audio_app_key_create() as key`;
      const [{ t }] = await tx`select audio_ticket('audio', ${rec}) as t`;
      expect(await failure(tx, () => tx`select audio_ticket('audio', ${silent})`)).toContain(
        "нет звука",
      );
      await as(tx, s.viewer);
      expect(await failure(tx, () => tx`select audio_ticket('release')`)).toContain("Нет доступа");

      await asWorker(tx);
      const names = (await tx`select * from audio_app_studios()`).map((r) => r.name);
      expect(names).toContain("Клуб А");
      expect(names).not.toContain("Клуб Б");
      const people = await tx`select * from audio_app_staff()`;
      expect(Object.keys(people[0])).toContain("photo_url");
      const staff = people.map((r) => r.full_name);
      expect(staff).toEqual(expect.arrayContaining(["Анна", "Кето"]));
      expect(staff).not.toContain("Ушедшая");
      expect(staff).not.toContain("Тренер");
      const hash = (v: string) => new Bun.CryptoHasher("sha256").update(v).digest("hex");
      expect((await tx`select app_key_hash as h from audio_settings`)[0].h).toBe(hash(key));
      expect(
        (await tx`select recording_id from audio_tickets where token_hash = ${hash(t)}`)[0]
          .recording_id,
      ).toBe(rec);
      await tx`insert into audio_recordings (studio_id, trainer_id, date) values (${s.a}, ${s.anna}, '2026-12-03')`;
      for (const table of ["clients", "sales", "profiles", "trainers", "studios", "audio_people"])
        expect(await failure(tx, () => tx.unsafe(`select * from ${table} limit 1`))).toContain(
          "permission denied",
        );
      expect(await failure(tx, () => tx`select audio_app_key_create()`)).toContain(
        "permission denied",
      );
    }));
});
