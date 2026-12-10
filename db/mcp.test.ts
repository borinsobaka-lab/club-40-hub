/**
 * Тесты схемы MCP-сервера для Claude (db/migrations/2026-12-10_zz_mcp_readonly.sql):
 * роль mcp_reader видит только схему mcp и только читает, в представлениях
 * нет персональных данных клиентов, тексты обратной связи обезличены,
 * отчёты аналитики считают как дашборд.
 *
 * Нужна база с полной схемой — как для db/packages.test.ts:
 *   bash db/test/build-schema.sh postgres://postgres@localhost:5432/base40_test
 *   TEST_SCHEMA_DATABASE_URL=postgres://postgres@localhost:5432/base40_test bun test db
 * Без переменной тесты пропускаются. Каждый сценарий откатывается.
 */
import { SQL } from "bun";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

const url = process.env.TEST_SCHEMA_DATABASE_URL;

type Tx = SQL;

class Rollback extends Error {}

describe.skipIf(!url)("MCP: схема только для чтения (база)", () => {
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

  async function studio(tx: Tx): Promise<string> {
    const [{ id }] =
      await tx`insert into studios (name, format) values ('Клуб MCP', 'packages') returning id`;
    return id as string;
  }

  async function client(tx: Tx, studioId: string, first = "Тамара", last = "Квернадзе") {
    const [{ id }] = await tx`
      insert into clients (studio_id, first_name, last_name, email, phone, registration_date)
      values (${studioId}, ${first}, ${last}, ${`c-${crypto.randomUUID()}@example.com`},
              '+995555123456', current_date)
      returning id`;
    return id as string;
  }

  async function pack(tx: Tx, studioId: string): Promise<string> {
    const [{ id }] = await tx`
      insert into memberships (studio_id, name, kind, visits_count, duration_days, price)
      values (${studioId}, 'Пакет 8', 'package', 8, 30, 300) returning id`;
    return id as string;
  }

  async function sell(tx: Tx, studioId: string, clientId: string, m: string, total: number) {
    const [{ id }] = await tx`
      insert into sales (studio_id, client_id, membership_id, total_amount, sold_at, sale_kind,
                         payment_method, comment)
      values (${studioId}, ${clientId}, ${m}, ${total}, current_date, 'new', 'cash',
              'Клиентка Тамара, тел. 555 12 34 56')
      returning id`;
    return id as string;
  }

  test("в представлениях mcp нет персональных данных клиентов", async () => {
    const cols = await db`
      select c.table_name, c.column_name
        from information_schema.columns c
        join information_schema.views v
          on v.table_schema = c.table_schema and v.table_name = c.table_name
       where c.table_schema = 'mcp'`;
    const allowed = new Set(["staff.full_name", "superadmins.email_sha256"]);
    const bad = (cols as { table_name: string; column_name: string }[]).filter(
      (c) =>
        /phone|email|birth|notes|comment|first_name|last_name|full_name|client_name|contact|reason|message/.test(
          c.column_name,
        ) && !allowed.has(`${c.table_name}.${c.column_name}`),
    );
    expect(bad).toEqual([]);
  });

  test("mcp_reader: только схема mcp и только чтение", async () => {
    await scenario(async (tx) => {
      const s = await studio(tx);
      await client(tx, s);
      await tx`set local role mcp_reader`;
      expect(await failure(tx, () => tx`select count(*) from public.clients`)).toContain(
        "permission denied",
      );
      expect(await failure(tx, () => tx`select count(*) from public.sales`)).toContain(
        "permission denied",
      );
      const [{ n }] = await tx`select count(*)::int as n from mcp.clients where studio_id = ${s}`;
      expect(n).toBe(1);
      expect(
        await failure(tx, () => tx`select * from mcp.scrub_texts(array['x'])`),
      ).toBeNull();
    });
    // Настройки роли: всё — в транзакции только для чтения.
    const [{ cfg }] = await db`
      select array_to_string(rolconfig, ',') as cfg from pg_roles where rolname = 'mcp_reader'`;
    expect(cfg).toContain("default_transaction_read_only=on");
  });

  test("обратная связь: имена (и в падеже) и контакты вырезаны", async () => {
    await scenario(async (tx) => {
      const s = await studio(tx);
      await client(tx, s);
      await tx`
        insert into feedback (studio_id, topic, message, source, client_name, client_contact)
        values (${s}, 'staff',
                'Тамара Квернадзе здесь. Позвоните Тамаре: +995 555 12-34-56, tamara@mail.ru, @tamara_k. Спасибо тренеру!',
                'portal', 'Тамара', '555123456')`;
      await tx`
        insert into nps_responses (studio_id, score, comment)
        values (${s}, 10, 'Меня зовут Нино, всё супер')`;
      const rows = (await tx`
        select kind, score, text from mcp.feedback_items(${[s]}::uuid[], current_date - 1, current_date + 2)
         order by kind`) as { kind: string; score: number | null; text: string }[];
      expect(rows.map((r) => r.kind)).toEqual(["feedback", "nps"]);
      const fb = rows[0].text;
      expect(fb).not.toMatch(/Тамар|Квернадзе|555|mail\.ru|tamara/i);
      expect(fb).toContain("[имя] [имя] здесь");
      expect(fb).toContain("Спасибо тренеру!");
      expect(rows[1]).toMatchObject({ score: 10, text: "Меня зовут [имя], всё супер" });
    });
  });

  test("продажи: выручка, платежи, рассрочка, тип покупки", async () => {
    await scenario(async (tx) => {
      const s = await studio(tx);
      const m = await pack(tx, s);
      const a = await client(tx, s);
      const b = await client(tx, s, "Нино", "Беридзе");
      await sell(tx, s, a, m, 200);
      const sale = await sell(tx, s, b, m, 300);
      await tx`
        insert into sale_installments (sale_id, due_date, amount, paid, paid_at)
        values (${sale}, current_date, 150, true, current_date),
               (${sale}, current_date + 30, 150, false, null)`;
      const [{ r }] = await tx`
        select mcp.analytics_sales(${[s]}::uuid[], current_date - 1, current_date + 2) as r`;
      expect(r.tiles).toMatchObject({
        membership_revenue: 500,
        memberships_sold: 2,
        membership_payments: 350,
        membership_payments_count: 2,
      });
      expect(r.revenue_by_origin.new).toEqual({ revenue: 500, count: 2 });
      const [row] = await tx`
        select payment_state, unpaid_amount::int as unpaid from mcp.sales where id = ${sale}`;
      expect(row).toEqual({ payment_state: "pending", unpaid: 150 });
    });
  });

  test("занятия, клиенты и маркетинг считаются", async () => {
    await scenario(async (tx) => {
      const s = await studio(tx);
      const m = await pack(tx, s);
      const a = await client(tx, s);
      await sell(tx, s, a, m, 300);
      const [{ id: w }] =
        await tx`insert into workouts (studio_id, name) values (${s}, 'Стретчинг') returning id`;
      const [{ id: e }] = await tx`
        insert into schedule_entries (studio_id, workout_id, kind, starts_at, ends_at, capacity)
        values (${s}, ${w}, 'group', now() - interval '2 hours', now() - interval '1 hour', 10)
        returning id`;
      const [{ id: bk }] = await tx`
        insert into schedule_bookings (studio_id, entry_id, client_id, status)
        values (${s}, ${e}, ${a}, 'booked') returning id`;
      await tx`update schedule_bookings set status = 'attended' where id = ${bk}`;

      const [{ c }] = await tx`
        select mcp.analytics_classes(${[s]}::uuid[], current_date - 1, current_date + 2) as c`;
      expect(c.tiles).toMatchObject({
        visits: 1,
        classes_held: 1,
        unique_clients: 1,
        fill_rate_pct: 10,
      });
      expect(c.workouts[0]).toMatchObject({ workout: "Стретчинг", classes: 1, visits: 1 });

      const [{ k }] = await tx`
        select mcp.analytics_clients(${[s]}::uuid[], current_date - 1, current_date + 2) as k`;
      expect(k.tiles.members_now).toBe(1);
      expect(Number(k.tiles.avg_ltv)).toBe(300);

      const [{ mk }] = await tx`
        select mcp.analytics_marketing(${[s]}::uuid[], current_date - 1, current_date + 2) as mk`;
      expect(mk.tiles).toMatchObject({ new_clients: 1, new_buyers: 1, first_purchase_revenue: 300 });
      expect(mk.new_clients_funnel).toMatchObject({ visited_class: 1, bought_membership: 1 });
    });
  });
});
