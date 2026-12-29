/**
 * Тесты списка «Перестали ходить» (db/migrations/2026-12-30_control_inactive_clients.sql):
 * кто в нём, кого не показываем, только сотрудникам сети клуба.
 *
 * Нужна база с полной схемой:
 *   bash db/test/build-schema.sh postgres://postgres@localhost:5432/base40_test
 *   TEST_SCHEMA_DATABASE_URL=postgres://postgres@localhost:5432/base40_test bun test db
 * Без переменной тесты пропускаются. Каждый сценарий откатывается.
 */
import { SQL } from "bun";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

const url = process.env.TEST_SCHEMA_DATABASE_URL;

type Tx = SQL;

class Rollback extends Error {}

describe.skipIf(!url)("«Перестали ходить» (база)", () => {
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

  async function user(tx: Tx): Promise<string> {
    await tx`set local session_replication_role = replica`;
    const [{ id }] =
      await tx`insert into auth.users (email) values (${`u-${crypto.randomUUID()}@example.com`}) returning id`;
    await tx`set local session_replication_role = origin`;
    return id as string;
  }

  async function studio(tx: Tx, format = "packages"): Promise<string> {
    const [{ id }] =
      await tx`insert into studios (name, format) values ('Тест', ${format}) returning id`;
    return id as string;
  }

  async function staff(tx: Tx, studioId: string, name: string): Promise<string> {
    const id = await user(tx);
    await tx`insert into user_roles (user_id, studio_id, role) values (${id}, ${studioId}, 'admin')`;
    await tx`insert into profiles (id, studio_id, full_name) values (${id}, ${studioId}, ${name})
             on conflict (id) do update set full_name = excluded.full_name`;
    return id;
  }

  async function client(tx: Tx, studioId: string): Promise<string> {
    const [{ id }] = await tx`
      insert into clients (studio_id, first_name, last_name, full_name, email)
      values (${studioId}, 'Анна', 'Тестова', 'Тестова Анна',
              ${`c-${crypto.randomUUID()}@example.com`}) returning id`;
    return id as string;
  }

  /** Продажа N дней назад; абонемент сразу действует, срок — ещё 60 дней. */
  async function sell(
    tx: Tx,
    studioId: string,
    clientId: string,
    daysAgo: number,
    kind = "package",
  ) {
    const [{ id: m }] = await tx`
      insert into memberships (studio_id, name, kind, visits_count, duration_days, price)
      values (${studioId}, ${"Пакет " + crypto.randomUUID()}, ${kind},
              ${kind === "package" ? 8 : 1}, 30, 100) returning id`;
    const [{ id }] = await tx`
      insert into sales (studio_id, client_id, membership_id, total_amount, sold_at, sale_kind)
      values (${studioId}, ${clientId}, ${m}, 100,
              (now() at time zone 'Asia/Tbilisi')::date - ${daysAgo}::int,
              ${kind === "trial" ? "trial" : "new"}) returning id`;
    return id as string;
  }

  /** Запись на занятие через N дней (минус — прошедшее) с нужной отметкой. */
  async function book(tx: Tx, studioId: string, clientId: string, inDays: number, status: string) {
    const [{ id: w }] = await tx`
      insert into workouts (studio_id, name) values (${studioId}, ${"W " + crypto.randomUUID()}) returning id`;
    const [{ id: e }] = await tx`
      insert into schedule_entries (studio_id, workout_id, starts_at, ends_at)
      values (${studioId}, ${w}, now() + make_interval(days => ${inDays}::int),
              now() + make_interval(days => ${inDays}::int, hours => 1)) returning id`;
    await tx`insert into schedule_bookings (studio_id, entry_id, client_id, status)
             values (${studioId}, ${e}, ${clientId}, 'booked')`;
    if (status !== "booked")
      await tx`update schedule_bookings set status = ${status} where entry_id = ${e}`;
    return e as string;
  }

  async function list(tx: Tx, userId: string, studios: string[]) {
    await tx`select set_config('request.jwt.claim.sub', ${userId}::text, true)`;
    await tx`set local role authenticated`;
    const rows = await tx`select sale_id, last_visit from control_inactive_clients(
      ${tx.array(studios, "uuid")}, 14)`;
    await tx`reset role`;
    return new Set(rows.map((r: { sale_id: string }) => r.sale_id));
  }

  test("не был 14 дней и не записан — в списке; был, записан, купил недавно, пробное — нет", () =>
    scenario(async (tx) => {
      const s = await studio(tx);
      const s2 = await studio(tx);
      const admin = await staff(tx, s, "Админ");
      const mk = async (days: number, kind = "package") => {
        const c = await client(tx, s);
        return { c, sale: await sell(tx, s, c, days, kind) };
      };
      const gone = await mk(40);
      await book(tx, s, gone.c, -20, "attended");
      const never = await mk(20);
      const recent = await mk(40);
      await book(tx, s, recent.c, -5, "attended");
      const elsewhere = await mk(40);
      await book(tx, s2, elsewhere.c, -5, "attended");
      const booked = await mk(40);
      await book(tx, s, booked.c, 3, "booked");
      const unmarked = await mk(40);
      await book(tx, s, unmarked.c, -2, "booked");
      const cancelled = await mk(40);
      await book(tx, s, cancelled.c, 3, "cancelled");
      const fresh = await mk(5);
      const trial = await mk(20, "trial");

      const got = await list(tx, admin, [s]);
      expect(got.has(gone.sale)).toBe(true);
      expect(got.has(never.sale)).toBe(true);
      expect(got.has(cancelled.sale)).toBe(true);
      for (const x of [recent, elsewhere, booked, unmarked, fresh, trial])
        expect(got.has(x.sale)).toBe(false);
      expect(got.size).toBe(3);
      // Клуб продажи — по фильтру.
      expect((await list(tx, admin, [s2])).size).toBe(0);
    }));

  test("клиент и посторонний ничего не получают", () =>
    scenario(async (tx) => {
      const s = await studio(tx);
      const sub = await studio(tx, "subscription");
      const stranger = await staff(tx, sub, "Чужой");
      const nobody = await user(tx);
      await sell(tx, s, await client(tx, s), 40);
      expect((await list(tx, stranger, [s])).size).toBe(0);
      expect((await list(tx, nobody, [s])).size).toBe(0);
    }));
});
