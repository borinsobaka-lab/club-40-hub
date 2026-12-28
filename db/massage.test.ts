/**
 * Тесты раздела «Массаж» (db/migrations/2026-12-28_zzz_massage.sql): доступ,
 * обмен с Worker'ом (ключ, перенос data.json, версия, копия), записи и занятость
 * кабинета, перенос, расписание, абонементы на массаж, подарочные массажи из
 * абонементов клубов, оплаты и выплаты, события для писем.
 *
 * Нужна база с полной схемой (db/test/build-schema.sh) и
 * TEST_SCHEMA_DATABASE_URL; без неё пропускаются. Каждый сценарий откатывается.
 */
import { SQL } from "bun";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

const url = process.env.TEST_SCHEMA_DATABASE_URL;
const KEY = "mk_test_key_0123456789_0123456789_0123456789";

type Tx = SQL;
class Rollback extends Error {}

/** Документ прежней системы (вымышленные данные). */
function legacy() {
  const at = Date.UTC(2026, 6, 1);
  return {
    version: 1,
    users: [
      {
        id: "u1",
        role: "owner",
        username: "boss",
        name: "Босс",
        email: "boss@example.com",
        salt: "s",
        passwordHash: "h",
        createdAt: at,
      },
      {
        id: "u2",
        role: "staff",
        username: "anna",
        name: "Анна",
        email: "anna@example.com",
        salt: "s",
        passwordHash: "h",
        specialistId: "sp1",
        createdAt: at,
      },
    ],
    brand: { name: { en: "NEBA" }, address: { ru: "Тбилиси" }, avatar: null, banner: null },
    settings: { minLeadMinutes: 120, rooms: 1, phone: "+995 555 00 00 00", whatsapp: "" },
    services: [
      {
        id: "svc1",
        name: { ru: "Спина" },
        description: {},
        durationMin: 60,
        price: 79,
        image: null,
        createdAt: at,
      },
      {
        id: "svc2",
        name: { ru: "Всё тело" },
        description: {},
        durationMin: 90,
        price: 120,
        image: null,
        createdAt: at,
      },
    ],
    specialists: [
      {
        id: "sp1",
        firstName: { ru: "Анна" },
        lastName: {},
        role: {},
        bio: {},
        avatar: null,
        serviceIds: ["svc1", "svc2"],
        createdAt: at,
      },
      {
        id: "sp2",
        firstName: { ru: "Кето" },
        lastName: {},
        role: {},
        bio: {},
        avatar: null,
        serviceIds: ["svc1"],
        payoutPerSession: 50,
        createdAt: at,
      },
    ],
    schedules: [] as Record<string, unknown>[],
    bookings: [
      {
        id: "old1",
        specialistId: "sp1",
        serviceId: "svc1",
        date: "2026-07-20",
        start: "10:00",
        end: "11:00",
        status: "confirmed",
        clientName: "Мария",
        clientPhone: "+995 599 11 22 33",
        consent: true,
        paidAt: at,
        createdAt: at,
      },
      {
        id: "old2",
        specialistId: "sp1",
        serviceId: "svc1",
        date: "2026-07-21",
        start: "10:00",
        end: "11:00",
        status: "cancelled",
        cancelledAt: at,
        clientName: "Мария",
        createdAt: at,
      },
    ],
    reviews: [
      {
        id: "r1",
        specialistId: "sp1",
        authorName: "Мария",
        rating: 5,
        text: "",
        date: "2026-07-21",
        avatar: null,
        createdAt: at,
      },
    ],
    clientInvites: [{ email: "m@example.com", lastAt: at, count: 1 }],
    memberships: [],
  };
}

describe.skipIf(!url)("Массаж (база)", () => {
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
  async function asServer(tx: Tx) {
    await tx`reset role`;
    await tx`select set_config('request.jwt.claim.sub', '', true)`;
  }
  async function asWorker(tx: Tx) {
    await asServer(tx);
    await tx`set local role anon`;
  }
  async function staff(tx: Tx, studioId: string, name: string, rights: string[]) {
    await tx`set local session_replication_role = replica`;
    const [{ id }] =
      await tx`insert into auth.users (email) values (${`u-${crypto.randomUUID()}@example.com`}) returning id`;
    await tx`insert into user_roles (user_id, studio_id, role) values (${id}, ${studioId}, 'admin')`;
    await tx`insert into profiles (id, studio_id, full_name) values (${id}, ${studioId}, ${name})`;
    await tx`insert into access_user_rights (user_id, portal, rights) values (${id}, true, ${tx.array(rights, "text")})`;
    await tx`set local session_replication_role = origin`;
    return id as string;
  }
  const day = async (tx: Tx, shift: number) => {
    const [{ d }] = await tx`select (massage_today() + ${shift}::int)::text as d`;
    return d as string;
  };

  /** Подключённый массаж: рабочие дни у обоих массажистов завтра и послезавтра. */
  async function setup(tx: Tx) {
    const [{ id: studio }] =
      await tx`insert into studios (name, format) values ('Клуб', 'packages') returning id`;
    const boss = await staff(tx, studio, "Босс", [
      "massage.view",
      "massage.manage",
      "portal.admin",
    ]);
    const desk = await staff(tx, studio, "Анна Админ", ["massage.view"]);
    const other = await staff(tx, studio, "Посторонний", []);
    await tx`update massage_state set worker_key_hash = encode(sha256(convert_to(${KEY}, 'UTF8')), 'hex')`;
    const [d1, d2] = [await day(tx, 1), await day(tx, 2)];
    const doc = legacy();
    for (const sp of ["sp1", "sp2"])
      for (const d of [d1, d2])
        doc.schedules.push({
          specialistId: sp,
          date: d,
          windows: [{ start: "10:00", end: "18:00" }],
          breaks: [{ start: "14:00", end: "15:00" }],
        });
    await asWorker(tx);
    await tx`select massage_sync_import(${KEY}, ${doc}::jsonb)`;
    await asServer(tx);
    return { studio: studio as string, boss, desk, other, d1, d2 };
  }

  const book = async (tx: Tx, p: Record<string, unknown>) => {
    const [{ id }] =
      await tx`select massage_booking_create(${{ specialist_id: "sp1", service_id: "svc1", start: "10:00", ...p }}::jsonb) as id`;
    return id as string;
  };
  const row = async (tx: Tx, id: string) =>
    (await tx`select * from massage_bookings where id = ${id}`)[0];
  async function gifted(tx: Tx, studio: string, count = 2, phone = "+995 555 12 34 56") {
    const [{ id: client }] =
      await tx`insert into clients (studio_id, full_name, first_name, last_name, phone) values (${studio}, 'Гостева Ольга', 'Ольга', 'Гостева', ${phone}) returning id`;
    const [{ id: m }] =
      await tx`insert into memberships (studio_id, name, price, duration_days, visits_count, massages_count) values (${studio}, 'Пакет', 500, 60, 20, ${count}) returning id`;
    const [{ id: sale }] =
      await tx`insert into sales (studio_id, client_id, membership_id, total_amount, sold_at) values (${studio}, ${client}, ${m}, 500, now()) returning id`;
    const [cm] = await tx`select * from client_memberships where sale_id = ${sale}`;
    return { client: client as string, cm, sale: sale as string };
  }
  const left = async (tx: Tx, id: string) =>
    (await tx`select massages_left as n from client_memberships where id = ${id}`)[0].n as number;

  test("доступ: право раздела, секреты закрыты всем, Worker — только с ключом", () =>
    scenario(async (tx) => {
      const { boss, desk, other, d1 } = await setup(tx);
      await as(tx, other);
      expect((await tx`select * from massage_bookings`).length).toBe(0);
      expect(await failure(tx, () => book(tx, { date: d1 }))).toContain("Нет доступа");
      expect((await tx`select massage_status() as s`)[0].s).toBeNull();
      expect((await tx`select * from massage_client_search('Гостева')`).length).toBe(0);

      await as(tx, desk);
      expect((await tx`select * from massage_bookings`).length).toBe(2);
      expect(
        await failure(
          tx,
          () => tx`insert into massage_reviews (specialist_id, rating) values ('sp1', 5)`,
        ),
      ).toContain("permission denied");
      expect(await failure(tx, () => tx`select * from massage_users`)).toContain(
        "permission denied",
      );
      expect(await failure(tx, () => tx`select * from massage_state`)).toContain(
        "permission denied",
      );
      expect(await failure(tx, () => tx`select massage_doc()`)).toContain("permission denied");
      expect(
        await failure(tx, () => tx`select massage_settings_save('{"rooms": 3}'::jsonb)`),
      ).toContain("Нет доступа");
      expect(await failure(tx, () => tx`select massage_worker_key_create()`)).toContain(
        "суперадминистратор",
      );

      await asWorker(tx);
      expect(
        await failure(
          tx,
          () => tx`select massage_sync_get('mk_wrong_key_0123456789_0123456789_012')`,
        ),
      ).toContain("неверный ключ");
      expect(await failure(tx, () => tx`select massage_sync_put(null, 1, '{}'::jsonb)`)).toContain(
        "неверный ключ",
      );
      expect(await failure(tx, () => tx`select * from massage_bookings`)).toContain(
        "permission denied",
      );

      await as(tx, boss);
      const [{ k }] = await tx`select massage_worker_key_create() as k`;
      await asWorker(tx);
      expect(await failure(tx, () => tx`select massage_sync_get(${KEY})`)).toContain(
        "неверный ключ",
      );
      expect((await tx`select massage_sync_get(${k}) as r`)[0].r.ready).toBe(true);
    }));

  test("до подключения портал ничего не пишет; пустой файл не переносится; перенос — один раз", () =>
    scenario(async (tx) => {
      const [{ id: studio }] =
        await tx`insert into studios (name, format) values ('Клуб', 'packages') returning id`;
      const desk = await staff(tx, studio, "А", ["massage.view"]);
      await as(tx, desk);
      expect(await failure(tx, () => book(tx, { date: "2027-01-10" }))).toContain(
        "ещё не подключён",
      );
      await asServer(tx);
      await tx`update massage_state set worker_key_hash = encode(sha256(convert_to(${KEY}, 'UTF8')), 'hex')`;
      await asWorker(tx);
      expect((await tx`select massage_sync_get(${KEY}) as r`)[0].r).toEqual({ ready: false });
      expect(
        await failure(tx, () => tx`select massage_sync_import(${KEY}, '{"users": []}'::jsonb)`),
      ).toContain("нет сотрудников");
      await tx`select massage_sync_import(${KEY}, ${legacy()}::jsonb)`;
      const empty = { ...legacy(), bookings: [], specialists: [{ id: "zz" }] };
      expect(
        (await tx`select massage_sync_import(${KEY}, ${empty}::jsonb) as r`)[0].r.already,
      ).toBe(true);
      expect((await tx`select massage_sync_get(${KEY}) as r`)[0].r.data.bookings.length).toBe(2);
    }));

  test("перенос укладывается в 3 с роли anon при тысячах клиентов; клиент находится по телефонам и почте", () =>
    scenario(async (tx) => {
      const [{ id: studio }] =
        await tx`insert into studios (name, format) values ('Клуб', 'packages') returning id`;
      await tx`set local session_replication_role = replica`;
      await tx`insert into clients (studio_id, full_name, phone, phone2, email)
               select ${studio}, 'К' || i, '+99555' || lpad(i::text, 7, '0'), '+99577' || lpad(i::text, 7, '0'),
                      'q' || i || '@example.com' from generate_series(1, 6000) i`;
      await tx`set local session_replication_role = origin`;
      await tx`update massage_state set worker_key_hash = encode(sha256(convert_to(${KEY}, 'UTF8')), 'hex')`;
      const doc = legacy();
      const contacts = [
        { clientPhone: "55 000 00 07" },
        { clientPhone: "+995 77 0000008" },
        { clientPhone: "", clientEmail: "Q9@example.com " },
      ];
      const sample = doc.bookings[1];
      for (let i = 0; i < 300; i++)
        doc.bookings.push({ ...sample, id: `many${i}`, clientPhone: `+7900${1000000 + i}` });
      contacts.forEach((c, i) => doc.bookings.push({ ...sample, id: `known${i}`, ...c }));
      await asWorker(tx);
      await tx`set local statement_timeout = '3s'`;
      await tx`select massage_sync_import(${KEY}, ${doc}::jsonb)`;
      await asServer(tx);
      const names =
        await tx`select c.full_name as n from massage_bookings b join clients c on c.id = b.client_id
                             where b.id like 'known%' order by b.id`;
      expect(names.map((x: { n: string }) => x.n)).toEqual(["К7", "К8", "К9"]);
    }));

  test("документ: туда и обратно без потерь, без лишних правок, снимки цены и ставки", () =>
    scenario(async (tx) => {
      await setup(tx);
      await asWorker(tx);
      const [{ r }] = await tx`select massage_sync_get(${KEY}) as r`;
      const was = legacy();
      expect(r.data.users).toEqual(was.users);
      expect(r.data.services).toEqual(was.services);
      expect(r.data.bookings).toEqual([
        { ...was.bookings[0], source: "site" },
        { ...was.bookings[1], source: "admin" },
      ]);
      expect(r.data.clientInvites).toEqual(was.clientInvites);
      const [{ p }] =
        await tx`select massage_sync_put(${KEY}, ${r.version}, ${r.data}::jsonb) as p`;
      expect(p.ok).toBe(true);
      const [{ r2 }] = await tx`select massage_sync_get(${KEY}) as r2`;
      expect(r2.data).toEqual(r.data);
      await asServer(tx);
      const b = await row(tx, "old1");
      expect([Number(b.price), Number(b.payout)]).toEqual([79, 40]);
    }));

  test("Worker с устаревшей копией получает конфликт; записи из документа не пропадают", () =>
    scenario(async (tx) => {
      const { desk, d1 } = await setup(tx);
      await asWorker(tx);
      const [{ r }] = await tx`select massage_sync_get(${KEY}) as r`;
      await as(tx, desk);
      const id = await book(tx, { date: d1, client_name: "Нино" });
      await asWorker(tx);
      expect(
        (await tx`select massage_sync_put(${KEY}, ${r.version}, ${r.data}::jsonb) as p`)[0].p
          .conflict,
      ).toBe(true);
      const [{ f }] = await tx`select massage_sync_get(${KEY}) as f`;
      expect(f.data.bookings.map((b: { id: string }) => b.id)).toContain(id);
      const cut = { ...f.data, bookings: [] };
      await tx`select massage_sync_put(${KEY}, ${f.version}, ${cut}::jsonb)`;
      expect((await tx`select massage_sync_get(${KEY}) as x`)[0].x.data.bookings.length).toBe(3);
    }));

  test("занятость: окно, перерыв, свои записи, общий кабинет, услуга мастера", () =>
    scenario(async (tx) => {
      const { desk, boss, d1 } = await setup(tx);
      await as(tx, desk);
      await book(tx, { date: d1, start: "10:00" });
      const why = (p: Record<string, unknown>) => failure(tx, () => book(tx, { date: d1, ...p }));
      expect(await why({ start: "10:30" })).toContain("занято");
      expect(await why({ start: "10:30", specialist_id: "sp2" })).toContain("Кабинет");
      expect(await why({ start: "13:30" })).toContain("перерыв");
      expect(await why({ start: "17:30" })).toContain("не работает");
      expect(await why({ start: "16:00", specialist_id: "sp2", service_id: "svc2" })).toContain(
        "не делает",
      );
      expect(await why({ start: "11:00" })).toBeNull();
      await as(tx, boss);
      await tx`select massage_settings_save('{"rooms": 2}'::jsonb)`;
      await as(tx, desk);
      expect(await why({ start: "10:00", specialist_id: "sp2" })).toBeNull();
    }));

  test("запись, перенос и отмена: письма — событиями, перенос сбрасывает напоминание", () =>
    scenario(async (tx) => {
      const { desk, d1, d2 } = await setup(tx);
      await as(tx, desk);
      const id = await book(tx, { date: d1, client_name: "Нино", client_email: " N@Example.com " });
      let b = await row(tx, id);
      expect([b.source, b.created_by_name, b.client_email, b.end_time]).toEqual([
        "portal",
        "Анна Админ",
        "n@example.com",
        "11:00",
      ]);
      await asServer(tx);
      await tx`update massage_bookings set reminder_sent_at = now() where id = ${id}`;
      await as(tx, desk);
      await tx`select massage_booking_move(${id}, 'sp2', 'svc1', ${d2}::date, '12:00')`;
      b = await row(tx, id);
      expect([b.specialist_id, b.start_time, b.reminder_sent_at, Number(b.payout)]).toEqual([
        "sp2",
        "12:00",
        null,
        50,
      ]);
      await tx`select massage_booking_cancel(${id})`;
      await tx`select massage_booking_cancel(${id})`;
      expect((await row(tx, id)).cancelled_by_name).toBe("Анна Админ");
      await asWorker(tx);
      const [{ e }] = await tx`select massage_sync_events(${KEY}) as e`;
      expect(e.map((x: { kind: string }) => x.kind)).toEqual(["created", "moved", "cancelled"]);
      expect(e[0].note).toStartWith("Новая запись (из портала): Нино → Анна · ");
      expect(e[1].payload).toEqual({ oldSpecialistId: "sp1", oldDate: d1, oldStart: "10:00" });
      expect((await tx`select massage_sync_events(${KEY}) as e`)[0].e).toEqual([]);
      await tx`select massage_sync_events_done(${KEY}, ${tx.array(
        e.map((x: { id: number }) => x.id),
        "bigint",
      )})`;
      await asServer(tx);
      expect(
        (await tx`select count(*)::int as n from massage_events where done_at is null`)[0].n,
      ).toBe(0);
    }));

  test("расписание: сохраняются только переданные дни, записи вне часов — в ответе", () =>
    scenario(async (tx) => {
      const { desk, d1, d2 } = await setup(tx);
      await as(tx, desk);
      await book(tx, { date: d1, start: "10:00" });
      const [{ n }] = await tx`select massage_days_save(${[
        {
          specialist_id: "sp1",
          date: d1,
          windows: [
            { start: "12:00", end: "20:00" },
            { start: "9:00", end: "x" },
          ],
          breaks: [],
        },
        { specialist_id: "sp2", date: d1, windows: [], breaks: [] },
      ]}::jsonb) as n`;
      expect(n).toBe(1);
      const days =
        await tx`select specialist_id, date::text as date, windows from massage_days order by date, specialist_id`;
      expect(
        days.map((x: { specialist_id: string; date: string }) => `${x.specialist_id} ${x.date}`),
      ).toEqual([`sp1 ${d1}`, `sp1 ${d2}`, `sp2 ${d2}`]);
      expect(days[0].windows).toEqual([{ start: "12:00", end: "20:00" }]);
    }));

  test("абонемент на массаж: списание по телефону, отмена возвращает, клиент не платит", () =>
    scenario(async (tx) => {
      const { desk, d1, d2 } = await setup(tx);
      await as(tx, desk);
      const [{ id: m }] =
        await tx`select massage_membership_save(${{ client_name: "Кето", client_phone: "599 777 888", total: 1, price: 300, payment_method: "card" }}::jsonb) as id`;
      const a = await book(tx, { date: d1, client_phone: "+995 599 777 888" });
      const b = await book(tx, { date: d2, client_phone: "+995599777888" });
      expect([(await row(tx, a)).membership, (await row(tx, b)).membership]).toEqual([true, false]);
      expect(
        await failure(tx, () => tx`select massage_booking_client_paid(${a}, 'cash')`),
      ).toContain("не платит");
      await tx`select massage_booking_cancel(${a})`;
      expect((await row(tx, b)).membership_id).toBe(m);
      expect((await tx`select used from massage_memberships where id = ${m}`)[0].used).toBe(1);
      await tx`select massage_membership_delete(${m})`;
      expect((await row(tx, b)).membership).toBe(false);
    }));

  test("подарочный массаж: остаток из абонемента клуба, списание, отмена с сайта, смена оплаты", () =>
    scenario(async (tx) => {
      const { studio, desk, d1, d2 } = await setup(tx);
      const g = await gifted(tx, studio);
      expect(g.cm.massages_left).toBe(2);
      await as(tx, desk);
      const [found] = await tx`select * from massage_client_search('ольга гост')`;
      expect([found.name, found.gifts]).toEqual(["Ольга Гостева", 2]);
      // Карточку клуба запись находит по телефону сама.
      const a = await book(tx, { date: d1, client_phone: "555123456" });
      expect((await row(tx, a)).client_id).toBe(g.client);
      await tx`select massage_booking_set_kind(${a}, 'gift')`;
      const b = await book(tx, { date: d2, client_id: g.client, gift: true });
      await asServer(tx);
      expect(await left(tx, g.cm.id)).toBe(0);
      await as(tx, desk);
      expect(
        await failure(tx, () =>
          book(tx, { date: d2, start: "11:00", client_id: g.client, gift: true }),
        ),
      ).toContain("нет подарочных");

      // Клиент отменил по ссылке из письма — Worker присылает документ.
      await asWorker(tx);
      const [{ r }] = await tx`select massage_sync_get(${KEY}) as r`;
      const bk = r.data.bookings.find((x: { id: string }) => x.id === a);
      expect([bk.gift, bk.membership, bk.membershipOptOut]).toEqual([true, true, true]);
      bk.status = "cancelled";
      bk.cancelledAt = Date.now();
      await tx`select massage_sync_put(${KEY}, ${r.version}, ${r.data}::jsonb)`;
      await asServer(tx);
      expect(await left(tx, g.cm.id)).toBe(1);
      expect((await row(tx, b)).gift).toBe(true);

      await as(tx, desk);
      await tx`select massage_booking_set_kind(${b}, 'self')`;
      await tx`select massage_booking_client_paid(${b}, 'cash')`;
      const p = await row(tx, b);
      expect([p.gift, p.gift_membership_id, Number(p.client_paid_amount)]).toEqual([
        false,
        null,
        79,
      ]);
      const [gifts] = await tx`select * from massage_gifts()`;
      expect([gifts.left_count, gifts.booked_count]).toEqual([2, 0]);
    }));

  test("подарочный массаж: отхоженный абонемент годится до конца срока, возврат снимает подарок", () =>
    scenario(async (tx) => {
      const { studio, desk, d1, d2 } = await setup(tx);
      const g = await gifted(tx, studio);
      await tx`update client_memberships set status = 'expired', starts_on_first_visit = false, started_at = massage_today() - 5, ends_at = ${d1}::date where id = ${g.cm.id}`;
      await as(tx, desk);
      const a = await book(tx, { date: d1, client_id: g.client, gift: true });
      expect(
        await failure(tx, () => book(tx, { date: d2, client_id: g.client, gift: true })),
      ).toContain("нет подарочных");
      expect(
        await failure(
          tx,
          () => tx`select massage_booking_move(${a}, 'sp1', 'svc1', ${d2}::date, '10:00')`,
        ),
      ).toContain("закончится раньше");
      await asServer(tx);
      await tx`update client_memberships set status = 'refunded' where id = ${g.cm.id}`;
      expect((await row(tx, a)).gift).toBe(false);
      await as(tx, desk);
      expect(
        (await tx`select * from massage_gifts(${tx.array([g.client], "uuid")})`)[0].left_count,
      ).toBe(0);
      expect(
        await failure(tx, () =>
          book(tx, { date: d1, start: "11:00", client_id: g.client, gift: true }),
        ),
      ).toContain("нет подарочных");
    }));

  test("продажу абонемента с записанным подарочным массажем можно удалить", () =>
    scenario(async (tx) => {
      const { studio, desk, d1 } = await setup(tx);
      const g = await gifted(tx, studio);
      await as(tx, desk);
      const a = await book(tx, { date: d1, client_id: g.client, gift: true });
      await asServer(tx);
      await tx`delete from sales where id = ${g.sale}`;
      expect((await tx`select 1 from client_memberships where id = ${g.cm.id}`).length).toBe(0);
      const b = await row(tx, a);
      expect([b.gift, b.gift_membership_id, b.status]).toEqual([false, null, "confirmed"]);
    }));

  test("выплаты и ставки: новая ставка — только сеансам впереди", () =>
    scenario(async (tx) => {
      const { boss, desk, d1 } = await setup(tx);
      await as(tx, desk);
      const id = await book(tx, { date: d1 });
      await as(tx, boss);
      const [sp] = await tx`select * from massage_specialists where id = 'sp1'`;
      await tx`select massage_specialist_save(${{ ...sp, payout_per_session: 45, email: "New@example.com" }}::jsonb)`;
      expect(Number((await row(tx, id)).payout)).toBe(45);
      expect(Number((await row(tx, "old1")).payout)).toBe(40);
      expect((await tx`select massage_staff_list() as l`)[0].l[1].email).toBe("new@example.com");
      expect(await failure(tx, () => tx`select massage_specialist_delete('sp1')`)).toContain(
        "деактивируйте",
      );
      expect(
        (
          await tx`select massage_bookings_payout(${tx.array(["old1", id, "old2"], "text")}, false) as n`
        )[0].n,
      ).toBe(1);
      expect((await row(tx, "old1")).paid_at).toBeNull();
    }));

  test("итог сеанса: сумма по умолчанию и своя, пробный, не пришёл, снятие отметки", () =>
    scenario(async (tx) => {
      const { desk, d1, d2 } = await setup(tx);
      const yesterday = await day(tx, -1);
      /** Прошедший неотмеченный сеанс: записан на завтра, перенесён в прошлое сервером. */
      const past = async (start: string, p: Record<string, unknown> = {}) => {
        await as(tx, desk);
        const id = await book(tx, { date: d1, start, ...p });
        await asServer(tx);
        await tx`update massage_bookings set date = ${yesterday}::date where id = ${id}`;
        await as(tx, desk);
        return id;
      };
      const done = (
        id: string,
        kind: string | null,
        amount: number | null,
        method: string | null,
      ) =>
        tx`select massage_booking_complete(${id}, 'done', ${kind}, ${amount}::numeric, ${method})`;

      await as(tx, desk);
      const future = await book(tx, { date: d2 });
      expect(await failure(tx, () => done(future, null, null, "cash"))).toContain("ещё не начался");

      const a = await past("10:00");
      expect(await failure(tx, () => done(a, "self", null, null))).toContain("как клиент заплатил");
      await done(a, "self", null, "cash");
      let r = await row(tx, a);
      expect([r.outcome, Number(r.client_paid_amount), r.client_payment_method]).toEqual([
        "done",
        79,
        "cash",
      ]);
      expect(r.outcome_by_name).toBe("Анна Админ");
      await done(a, "self", 60.5, "card");
      expect(Number((await row(tx, a)).client_paid_amount)).toBe(60.5);

      // Выплатили массажисту — итог не снять; сняли выплату — можно, оплата уходит с отметкой.
      expect(
        (await tx`select massage_bookings_payout(${tx.array([a], "text")}, true) as n`)[0].n,
      ).toBe(1);
      expect(await failure(tx, () => tx`select massage_booking_complete(${a}, null)`)).toContain(
        "уже выплачено",
      );
      await tx`select massage_bookings_payout(${tx.array([a], "text")}, false)`;
      await tx`select massage_booking_complete(${a}, null)`;
      r = await row(tx, a);
      expect([r.outcome, r.client_paid_at, r.client_paid_amount]).toEqual([null, null, null]);

      // Неотмеченный сеанс массажисту не выплачивается; не пришёл — без просьбы об отзыве.
      expect(
        (await tx`select massage_bookings_payout(${tx.array([a], "text")}, true) as n`)[0].n,
      ).toBe(0);
      await tx`select massage_booking_complete(${a}, 'no_show')`;
      r = await row(tx, a);
      expect([r.outcome, r.client_paid_at, r.review_request_sent_at !== null]).toEqual([
        "no_show",
        null,
        true,
      ]);
      await tx`select massage_booking_complete(${a}, null)`;
      expect((await row(tx, a)).review_request_sent_at).toBeNull();

      // Пробный: бесплатно по умолчанию, сумма — руками; абонемент его не спишет.
      const t = await past("11:00", { trial: true, client_phone: "+995 555 77 77 77" });
      await tx`select massage_membership_save(${{ client_phone: "+995555777777", total: 5, sold_on: yesterday }}::jsonb)`;
      await done(t, null, null, null);
      r = await row(tx, t);
      expect([r.trial, r.membership, Number(r.client_paid_amount)]).toEqual([true, false, 0]);
      await done(t, "trial", 30, "transfer");
      expect(Number((await row(tx, t)).client_paid_amount)).toBe(30);

      // Предоплата остаётся, если клиент не пришёл.
      const pre = await past("12:00");
      await tx`select massage_booking_client_paid(${pre}, 'card', 79)`;
      await asServer(tx);
      await tx`update massage_bookings set client_paid_at = now() - interval '2 days' where id = ${pre}`;
      await as(tx, desk);
      await tx`select massage_booking_complete(${pre}, 'no_show')`;
      expect(Number((await row(tx, pre)).client_paid_amount)).toBe(79);
    }));

  test("подарочный состоялся: массаж списан, доплату можно вписать; перенос снимает итог", () =>
    scenario(async (tx) => {
      const { studio, desk, d1, d2 } = await setup(tx);
      const { client, cm } = await gifted(tx, studio);
      await as(tx, desk);
      const id = await book(tx, { date: d1, client_id: client });
      await asServer(tx);
      await tx`update massage_bookings set date = massage_today() - 1 where id = ${id}`;
      await as(tx, desk);
      await tx`select massage_booking_complete(${id}, 'done', 'gift')`;
      let r = await row(tx, id);
      expect([r.gift, r.outcome, r.client_paid_at]).toEqual([true, "done", null]);
      expect(await left(tx, cm.id)).toBe(1);
      await tx`select massage_booking_complete(${id}, 'done', 'gift', 20, 'cash')`;
      expect(Number((await row(tx, id)).client_paid_amount)).toBe(20);
      await tx`select massage_booking_move(${id}, 'sp1', 'svc1', ${d2}, '11:00')`;
      r = await row(tx, id);
      expect(r.outcome).toBeNull();
    }));

  test("массажист: видит и отмечает только своё, после выплаты не правит", () =>
    scenario(async (tx) => {
      const { studio, desk, other, d1 } = await setup(tx);
      const master = await staff(tx, studio, "Анна Массажист", ["massage.own"]);
      await asServer(tx);
      await tx`update massage_specialists set email = (select upper(email) from auth.users where id = ${master}) where id = 'sp1'`;
      await as(tx, desk);
      const mine = await book(tx, { date: d1, start: "10:00" });
      const alien = await book(tx, { date: d1, start: "12:00", specialist_id: "sp2" });
      await asServer(tx);
      await tx`update massage_bookings set date = massage_today() - 1 where id in (${mine}, ${alien})`;
      await tx`insert into massage_reviews (id, specialist_id, author_name, rating) values
        ('own', 'sp1', 'Мария', 5), ('alien', 'sp2', 'Олег', 5)`;

      await as(tx, master);
      const seen = await tx`select distinct specialist_id as s from massage_bookings`;
      expect(seen.map((x: { s: string }) => x.s)).toEqual(["sp1"]);
      expect(
        (await tx`select id from massage_reviews where id in ('own', 'alien')`).map(
          (x: { id: string }) => x.id,
        ),
      ).toEqual(["own"]);
      expect(
        (await tx`select id from massage_specialists`).map((x: { id: string }) => x.id),
      ).toEqual(["sp1"]);
      expect((await tx`select distinct specialist_id from massage_days`).length).toBe(1);
      expect((await tx`select * from massage_services`).length).toBe(2);
      for (const t of ["massage_settings", "massage_memberships", "massage_invites"])
        expect((await tx.unsafe(`select * from ${t}`)).length).toBe(0);
      expect((await tx`select massage_status() as s`)[0].s).toMatchObject({
        ready: true,
        own: true,
        linked: true,
      });
      expect((await tx`select * from massage_gifts()`).length).toBe(0);

      await tx`select massage_booking_complete(${mine}, 'done', 'self', 79, 'cash')`;
      expect((await row(tx, mine)).outcome_by_name).toBe("Анна Массажист");
      expect(
        await failure(
          tx,
          () => tx`select massage_booking_complete(${alien}, 'done', 'self', 79, 'cash')`,
        ),
      ).toContain("Нет доступа");
      expect(await failure(tx, () => tx`select massage_booking_cancel(${mine})`)).toContain(
        "Нет доступа",
      );
      expect(
        await failure(
          tx,
          () => tx`select massage_bookings_payout(${tx.array([mine], "text")}, true)`,
        ),
      ).toContain("Нет доступа");
      expect(await failure(tx, () => tx`select massage_set_kind(${mine}, 'trial')`)).toContain(
        "permission denied",
      );

      await as(tx, desk);
      await tx`select massage_bookings_payout(${tx.array([mine], "text")}, true)`;
      await as(tx, master);
      expect(
        await failure(
          tx,
          () => tx`select massage_booking_complete(${mine}, 'done', 'self', 1, 'cash')`,
        ),
      ).toContain("администратор");
      await as(tx, other);
      expect(
        await failure(tx, () => tx`select massage_booking_complete(${mine}, 'done')`),
      ).toContain("Нет доступа");
    }));

  test("выплату отметили в прежней админке — сеанс состоялся", () =>
    scenario(async (tx) => {
      const { desk, d1 } = await setup(tx);
      await as(tx, desk);
      const id = await book(tx, { date: d1 });
      await asServer(tx);
      await tx`update massage_bookings set date = massage_today() - 1 where id = ${id}`;
      const [{ doc }] = await tx`select massage_doc() as doc`;
      doc.bookings.find((b: { id: string }) => b.id === id).paidAt = Date.now();
      await tx`select massage_put_bookings(${doc.bookings}::jsonb, false)`;
      const r = await row(tx, id);
      expect([r.outcome, r.paid_at !== null, r.outcome_at !== null]).toEqual(["done", true, true]);
    }));

  test("массажист в приложении: связь ставит управляющий; свои записи и выплаты", () =>
    scenario(async (tx) => {
      const { studio, boss, desk, d1, d2 } = await setup(tx);
      const [{ id: card }] =
        await tx`insert into clients (studio_id, full_name, email) values (${studio}, 'Анна', 'app@example.com') returning id`;
      // Учётную запись к карточке привязывает handle_new_user.
      const [{ id: user }] =
        await tx`insert into auth.users (email) values ('app@example.com') returning id`;
      await tx`update clients set user_id = ${user} where id = ${card}`;
      const link = () =>
        tx`insert into app_masseur_links (client_id, specialist_id) values (${card}, 'sp1')`;
      await tx`update massage_bookings set date = date - 400`;

      await as(tx, user);
      for (const q of [
        tx`select masseur_app_me() as r`,
        tx`select masseur_schedule() as r`,
        tx`select masseur_payouts() as r`,
      ])
        expect((await q)[0].r).toBeNull();
      // Клиент сам себя массажистом не сделает, сотрудник без права управления — тоже.
      expect(await failure(tx, link)).toContain("row-level security");
      await as(tx, desk);
      expect(await failure(tx, link)).toContain("row-level security");
      await as(tx, boss);
      await link();
      const future = await book(tx, { date: d1, name: "Ольга", phone: "+995 555 11 22 33" });
      await book(tx, { date: d2, specialist_id: "sp2", name: "Чужой" });
      const ids: string[] = [];
      for (const start of ["11:00", "12:00", "13:00"])
        ids.push(await book(tx, { date: d2, start, name: "Мария" }));
      const [done, missed, waiting] = ids;
      await asServer(tx);
      // Прошедшие — в прошлом месяце: тест не зависит от сегодняшнего числа.
      await tx`update massage_bookings set date = (date_trunc('month', massage_today()) - interval '3 days')::date
                where id = any (${tx.array(ids, "text")})`;
      await as(tx, boss);
      await tx`select massage_booking_complete(${done}, 'done', 'self', 79, 'cash')`;
      await tx`select massage_booking_complete(${missed}, 'no_show')`;

      await as(tx, user);
      expect((await tx`select masseur_app_me() as r`)[0].r.specialist_id).toBe("sp1");
      const [{ r: plan }] = await tx`select masseur_schedule(30) as r`;
      expect(plan.days.map((d: { date: string }) => d.date)).toEqual([d1, d2]);
      expect(plan.days[0].windows).toEqual([{ start: "10:00", end: "18:00" }]);
      expect(plan.days[0].bookings.map((b: { id: string }) => b.id)).toEqual([future]);
      expect(plan.days[0].bookings[0].kind).toBe("self");
      expect(plan.days[1].bookings).toEqual([]);

      const [{ r: pay }] = await tx`select masseur_payouts(-1) as r`;
      const byId = Object.fromEntries(pay.sessions.map((x: { id: string }) => [x.id, x]));
      expect(Object.keys(byId).sort()).toEqual([...ids].sort());
      expect([byId[done].outcome, byId[missed].outcome, byId[waiting].outcome]).toEqual([
        "done",
        "no_show",
        null,
      ]);
      const payout = Number(byId[done].payout);
      expect([pay.done_count, pay.waiting_count, Number(pay.total), Number(pay.paid)]).toEqual([
        1,
        1,
        payout,
        0,
      ]);
      expect(Number(pay.due_all)).toBeGreaterThanOrEqual(payout);
      // Напрямую таблицы закрыты, итог и связь клиент не меняет.
      expect((await tx`select * from massage_bookings`).length).toBe(0);
      expect((await tx`select * from app_masseur_links`).length).toBe(0);
      expect(
        await failure(tx, () => tx`select masseur_booking_json(null::massage_bookings)`),
      ).toContain("permission denied");

      await as(tx, desk);
      await tx`select massage_bookings_payout(${tx.array([done], "text")}, true)`;
      await as(tx, user);
      expect(Number((await tx`select masseur_payouts(-1) as r`)[0].r.paid)).toBe(payout);
    }));

  test("массажист вносит оплату в приложении: только свой сеанс, наличные или QR", () =>
    scenario(async (tx) => {
      const { studio, boss, desk, d1, d2 } = await setup(tx);
      const [{ id: card }] =
        await tx`insert into clients (studio_id, full_name, email) values (${studio}, 'Анна', 'app@example.com') returning id`;
      const [{ id: user }] =
        await tx`insert into auth.users (email) values ('app@example.com') returning id`;
      await tx`update clients set user_id = ${user} where id = ${card}`;
      await as(tx, boss);
      const mine = await book(tx, { date: d2, name: "Мария" });
      const missed = await book(tx, { date: d2, start: "13:00", name: "Олег" });
      const alien = await book(tx, { date: d1, specialist_id: "sp2", name: "Чужой" });
      const save = (id: string, outcome: string, amount: number | null, method: string | null) =>
        tx`select masseur_session_complete(${id}, ${outcome}, ${amount}, ${method})`;

      // Не массажисту закрыто.
      await as(tx, user);
      expect(await failure(tx, () => save(mine, "done", 79, "qr"))).toContain("Нет доступа");
      await as(tx, boss);
      await tx`insert into app_masseur_links (client_id, specialist_id) values (${card}, 'sp1')`;
      await as(tx, user);
      expect(await failure(tx, () => save(mine, "done", 79, "qr"))).toContain("ещё не начался");
      expect((await tx`select masseur_schedule() as r`)[0].r.pending).toEqual([]);

      await asServer(tx);
      await tx`update massage_bookings set date = massage_today() - 3 where id in (${mine}, ${missed}, ${alien})`;
      await as(tx, user);
      const pending = async () =>
        (await tx`select masseur_schedule() as r`)[0].r.pending.map((b: { id: string }) => b.id);
      expect(await pending()).toEqual([mine, missed]);
      expect(await failure(tx, () => save(alien, "done", 79, "qr"))).toContain("Нет доступа");
      expect(await failure(tx, () => save(mine, "done", 79, null))).toContain("как клиент");
      expect(await failure(tx, () => save(mine, "done", 79, "bitcoin"))).toContain("как клиент");
      await save(mine, "done", 60, "qr");
      await save(missed, "no_show", null, null);
      expect(await pending()).toEqual([]);
      await asServer(tx);
      const read = async (id: string) =>
        (
          await tx`select outcome, client_paid_amount::float8 as amount, client_payment_method as method, client_paid_at is not null as paid
                     from massage_bookings where id = ${id}`
        )[0];
      expect({ ...(await read(mine)) }).toEqual({
        outcome: "done",
        amount: 60,
        method: "qr",
        paid: true,
      });
      expect((await read(missed)).outcome).toBe("no_show");
      // Ошибся — исправил; после выплаты массажисту — уже нет.
      await as(tx, user);
      await save(mine, "done", 79, "cash");
      await as(tx, desk);
      await tx`select massage_bookings_payout(${tx.array([mine], "text")}, true)`;
      await as(tx, user);
      expect(await failure(tx, () => save(mine, "done", 10, "cash"))).toContain("администратор");
      expect(
        await failure(
          tx,
          () => tx`select massage_session_save(${mine}, 'done', null, 1, 'cash', true)`,
        ),
      ).toContain("permission denied");
      await asServer(tx);
      expect({ ...(await read(mine)) }).toMatchObject({ amount: 79, method: "cash" });
    }));

  test("отзывы о массаже — в рейтинге и карточке сотрудника", () =>
    scenario(async (tx) => {
      const { studio, boss } = await setup(tx);
      const [{ id: trainer }] =
        await tx`insert into trainers (full_name, role) values ('Анна', 'masseur') returning id`;
      await tx`insert into trainer_studios (trainer_id, studio_id) values (${trainer}, ${studio})`;
      const [{ id: card }] =
        await tx`insert into clients (studio_id, full_name, email) values (${studio}, 'Клиент', 'rev@example.com') returning id`;
      const [{ id: user }] =
        await tx`insert into auth.users (email) values ('rev@example.com') returning id`;
      await tx`update clients set user_id = ${user} where id = ${card}`;
      const rating = async () => {
        await asServer(tx);
        const [t] =
          await tx`select rating_avg::float8 as avg, rating_count as n from trainers where id = ${trainer}`;
        return [t.avg, t.n];
      };
      const published = async () => {
        await as(tx, user);
        return (
          await tx`select author, message, rating from client_trainer_comments_published(${trainer})`
        ).map((x: Record<string, unknown>) => ({ ...x }));
      };
      await tx`delete from massage_reviews`;
      await tx`insert into massage_reviews (id, specialist_id, author_name, rating, text, date) values
        ('r1', 'sp1', 'Мария Котова', 5, 'Супер', '2026-12-01'),
        ('r2', 'sp1', 'Client', 4, 'Хорошо', '2026-12-02'),
        ('r3', 'sp1', 'Олег', 3, '', '2026-12-03'),
        ('r4', 'sp2', 'Чужой', 1, 'Не сюда', '2026-12-04')`;
      expect(await rating()).toEqual([null, 0]);
      expect(await published()).toEqual([]);

      await asServer(tx);
      await tx`update massage_specialists set trainer_id = ${trainer} where id = 'sp1'`;
      expect(await rating()).toEqual([4, 3]);
      expect(await published()).toEqual([
        { author: null, message: "Хорошо", rating: 4 },
        { author: "Мария К.", message: "Супер", rating: 5 },
      ]);
      expect(
        (
          await tx`select comments_count as n from client_trainer_comment_counts(array[${trainer}]::uuid[])`
        )[0].n,
      ).toBe(2);

      // Новый отзыв, правка и удаление — сразу в рейтинге.
      await asServer(tx);
      await tx`insert into massage_reviews (id, specialist_id, author_name, rating) values ('r5', 'sp1', 'Ия', 5)`;
      expect(await rating()).toEqual([4.25, 4]);
      await tx`update massage_reviews set rating = 5 where id = 'r3'`;
      expect(await rating()).toEqual([4.75, 4]);
      await as(tx, boss);
      await tx`select massage_review_delete('r2')`;
      expect(await rating()).toEqual([5, 3]);
      await tx`update massage_specialists set trainer_id = null where id = 'sp1'`;
      expect(await rating()).toEqual([null, 0]);

      // Массажист в портале читает только свои.
      const [{ id: masseur }] = await tx`select id from auth.users where email = 'rev@example.com'`;
      await as(tx, masseur);
      expect((await tx`select id from massage_reviews`).length).toBe(0);
    }));

  test("отключённый массажист спрятан из «Студии» приложения, включённый — виден", () =>
    scenario(async (tx) => {
      const { desk } = await setup(tx);
      const [{ id: linked }] =
        await tx`insert into trainers (full_name, role) values ('Анна', 'masseur') returning id`;
      const [{ id: free }] =
        await tx`insert into trainers (full_name, role) values ('Без связи', 'masseur') returning id`;
      const hidden = async () => {
        await as(tx, desk);
        const [{ r }] = await tx`select massage_hidden_masseurs() as r`;
        await asServer(tx);
        return r;
      };
      await asServer(tx);
      await tx`update massage_specialists set trainer_id = ${linked}, inactive = false where id = 'sp1'`;
      expect(await hidden()).toEqual([]);
      await tx`update massage_specialists set inactive = true where id = 'sp1'`;
      expect(await hidden()).toEqual([linked]);
      expect(await hidden()).not.toContain(free);
      // Стал тренером — массаж ни при чём.
      await tx`update trainers set role = 'trainer' where id = ${linked}`;
      expect(await hidden()).toEqual([]);
      await tx`update trainers set role = 'masseur' where id = ${linked}`;
      await tx`update massage_specialists set inactive = false where id = 'sp1'`;
      expect(await hidden()).toEqual([]);
      // Деактивировали сотрудника — его карточка массажиста клиентов не принимает.
      await tx`update trainers set deactivated_at = now() where id = ${linked}`;
      expect(await hidden()).toEqual([linked]);
      const [sp] = await tx`select inactive from massage_specialists where id = 'sp1'`;
      expect(sp.inactive).toBe(true);
    }));

  test("приложение: каталог, свободное время, запись, подарочный, отмена и пуши", () =>
    scenario(async (tx) => {
      const { studio, desk, boss, d1, d2 } = await setup(tx);
      const { client: card, cm } = await gifted(tx, studio, 1);
      const appUser = async (id: string, email: string) => {
        await tx`update clients set email = ${email} where id = ${id}`;
        const [{ id: user }] =
          await tx`insert into auth.users (email) values (${email}) returning id`;
        await tx`update clients set user_id = ${user} where id = ${id}`;
        return user as string;
      };
      const me = await appUser(card, "olga@example.com");
      const [{ id: mcard }] =
        await tx`insert into clients (studio_id, full_name, email) values (${studio}, 'Мастер', 'm@example.com') returning id`;
      const masseur = await appUser(mcard, "m@example.com");
      await as(tx, boss);
      await tx`insert into app_masseur_links (client_id, specialist_id) values (${mcard}, 'sp1')`;
      const pushes = async (user: string) => {
        await asServer(tx);
        return (
          await tx`select n.trigger_key as k, n.message as m from push_recipients r
                     join push_notifications n on n.id = r.notification_id
                    where r.user_id = ${user} and n.trigger_key like 'mass%'`
        ).map((x) => x.k as string);
      };
      const book = async (p: Record<string, unknown>) =>
        (
          await tx`select massage_app_book(${{
            specialistId: "sp1",
            serviceId: "svc1",
            date: d1,
            start: "10:00",
            name: "Ольга Гостева",
            phone: "+995 555 12 34 56",
            email: "Olga@example.com",
            consent: true,
            lang: "ka",
            ...p,
          }}::jsonb) as r`
        )[0].r;

      // Не клиенту клуба закрыто; внутреннее наружу не выдано.
      await as(tx, desk);
      expect((await tx`select massage_app_catalog() as r`)[0].r).toBeNull();
      expect((await book({})).reason).toBe("no_client");
      await as(tx, me);
      for (const q of [
        () => tx`select * from massage_free_slots(${d1}::date, ${d1}::date)`,
        () => tx`select massage_push_reminders()`,
      ])
        expect(await failure(tx, q)).toContain("permission denied");
      expect((await tx`select * from massage_bookings`).length).toBe(0);

      const [{ r: cat }] = await tx`select massage_app_catalog() as r`;
      expect(cat.services.map((x: { id: string }) => x.id)).toEqual(["svc1", "svc2"]);
      expect(cat.specialists[0].serviceIds).toEqual(["svc1", "svc2"]);
      expect(JSON.stringify(cat)).not.toContain("@");
      const slots = async () => (await tx`select massage_app_slots(30) as r`)[0].r.slots;
      const before = await slots();
      // 10:00–18:00, перерыв 14:00–15:00.
      expect(before.sp1.svc1[d1]).toEqual(
        "10:00 10:30 11:00 11:30 12:00 12:30 13:00 15:00 15:30 16:00 16:30 17:00".split(" "),
      );
      expect(before.sp1.svc2[d1]).toEqual(
        "10:00 10:30 11:00 11:30 12:00 12:30 15:00 15:30 16:00 16:30".split(" "),
      );

      expect((await book({ consent: false })).reason).toBe("consent");
      expect((await book({ email: "нет" })).reason).toBe("data");
      expect((await book({ phone: "12" })).reason).toBe("data");
      for (const start of ["10:15", "13:30", "18:00", "09:00"])
        expect((await book({ start })).reason).toBe("taken");
      expect((await book({ specialistId: "sp2", serviceId: "svc2" })).reason).toBe("taken");

      const first = await book({});
      expect(first).toMatchObject({ ok: true, booking: { kind: "self", price: 79, end: "11:00" } });
      // Кабинет один: время закрылось и у другого мастера.
      expect((await book({})).reason).toBe("taken");
      expect((await slots()).sp2.svc1[d1][0]).toBe("11:00");
      expect(await pushes(me)).toEqual(["massage_booked"]);
      expect(await pushes(masseur)).toEqual(["masseur_booked"]);
      const [row] =
        await tx`select source, client_id, client_email, lang from massage_bookings where id = ${first.booking.id}`;
      expect(row).toMatchObject({
        source: "app",
        client_id: card,
        client_email: "olga@example.com",
        lang: "ka",
      });
      expect(
        (await tx`select kind from massage_events where booking_id = ${first.booking.id}`).map(
          (x) => x.kind,
        ),
      ).toEqual(["created"]);

      // Подарочный: списан при записи, второго нет; отмена возвращает.
      await as(tx, me);
      const my = async () => (await tx`select massage_app_my() as r`)[0].r;
      expect((await my()).gifts).toBe(1);
      const gift = await book({ date: d2, gift: true });
      expect(gift.booking.kind).toBe("gift");
      expect((await my()).gifts).toBe(0);
      expect((await book({ date: d2, start: "12:00", gift: true })).reason).toBe("no_gift");
      expect((await my()).bookings.map((b: { id: string }) => b.id)).toEqual([
        first.booking.id,
        gift.booking.id,
      ]);

      // Чужую не отменить; свою — да, второй раз — нет.
      await as(tx, masseur);
      const cancel = async (id: string) => (await tx`select massage_app_cancel(${id}) as r`)[0].r;
      expect((await cancel(gift.booking.id)).reason).toBe("not_found");
      await as(tx, me);
      expect((await cancel(gift.booking.id)).ok).toBe(true);
      expect((await cancel(gift.booking.id)).reason).toBe("not_found");
      expect((await my()).gifts).toBe(1);
      await asServer(tx);
      expect(
        (await tx`select massages_left from client_memberships where id = ${cm.id}`)[0]
          .massages_left,
      ).toBe(1);
      // Отменил сам — пуш только массажисту.
      expect((await pushes(me)).filter((k) => k === "massage_cancelled")).toEqual([]);
      expect(await pushes(masseur)).toContain("masseur_cancelled");

      // Перенос и отмена из портала.
      await as(tx, desk);
      await tx`select massage_booking_move(${first.booking.id}, 'sp1', 'svc1', ${d1}, '12:00')`;
      expect(await pushes(me)).toContain("massage_moved");
      expect(await pushes(masseur)).toContain("masseur_moved");
      const [{ m }] =
        await tx`select message as m from push_notifications where trigger_key = 'masseur_moved'`;
      expect(m).toContain("Ольга Гостева — «Спина», новое время:");
      expect(m).toContain("12:00");

      // Напоминание — за 3 часа, один раз; раньше — нет.
      await tx`update massage_bookings set created_at = now() - interval '2 days' where id = ${first.booking.id}`;
      const remind = async (time: string) =>
        (
          await tx`select massage_push_reminders((${d1}::date + ${time}::time) at time zone 'Asia/Tbilisi') as n`
        )[0].n;
      expect(await remind("08:50")).toBe(0);
      expect(await remind("09:05")).toBe(1);
      expect(await remind("09:06")).toBe(0);

      await as(tx, desk);
      await tx`select massage_booking_cancel(${first.booking.id})`;
      expect(await pushes(me)).toContain("massage_cancelled");

      // Не больше пяти предстоящих.
      await as(tx, me);
      for (const start of ["10:00", "11:00", "12:00", "15:00", "16:00"])
        expect((await book({ date: d2, start })).ok).toBe(true);
      expect((await book({ date: d1 })).reason).toBe("limit");
      // Выключенный триггер молчит.
      await asServer(tx);
      await tx`update push_triggers set enabled = false where key like 'mass%'`;
      const n = (await pushes(masseur)).length;
      await as(tx, desk);
      await tx`select massage_booking_cancel((select id from massage_bookings where date = ${d2} and status = 'confirmed' limit 1))`;
      expect((await pushes(masseur)).length).toBe(n);
    }));

  test("приглашение — не чаще раза в 14 дней", () =>
    scenario(async (tx) => {
      const { boss } = await setup(tx);
      await as(tx, boss);
      await tx`select massage_invite('M@example.com', 'Мария', 'ru')`;
      expect(
        await failure(tx, () => tx`select massage_invite('m@example.com', 'Мария', 'ru')`),
      ).toContain("14 дней");
    }));
});
