import { SQL } from "bun";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { scrubText } from "../src/scrub";
import { parsePeriod, pgArray, ToolInputError, TOOLS } from "../src/tools";

// Инструменты на настоящей схеме под ролью mcp_reader. Нужна база с полной
// схемой (как для тестов db/):
//   bash db/test/build-schema.sh postgres://postgres@localhost:5432/base40_test
//   TEST_SCHEMA_DATABASE_URL=postgres://postgres@localhost:5432/base40_test bun test
// Без переменной — пропускаются. Каждый сценарий откатывается.

const url = process.env.TEST_SCHEMA_DATABASE_URL;

class Rollback extends Error {}

describe("параметры и обезличивание", () => {
  test("период: по умолчанию 30 дней, проверки", () => {
    const p = parsePeriod({ date_to: "2026-12-10" });
    expect(p).toEqual({ from: "2026-11-11", to: "2026-12-10" });
    expect(() => parsePeriod({ date_from: "2026-12-10", date_to: "2026-12-01" })).toThrow(ToolInputError);
    expect(() => parsePeriod({ date_from: "2026-02-30" })).toThrow(ToolInputError);
    expect(() => parsePeriod({ date_from: "2020-01-01", date_to: "2026-01-01" })).toThrow(ToolInputError);
  });

  test("контакты вырезаются и в сервере", () => {
    expect(scrubText("пишите a.b@mail.ru или +995 (555) 12-34-56, insta @nino_k, https://x.ge/a")).toBe(
      "пишите [почта] или [телефон], insta [ник], [ссылка]",
    );
    expect(scrubText("занятие в 19:00, 3 раза")).toBe("занятие в 19:00, 3 раза");
  });
});

describe.skipIf(!url)("инструменты на базе (роль mcp_reader)", () => {
  let db: SQL;
  beforeAll(() => {
    db = new SQL(url!);
  });
  afterAll(async () => {
    await db.close();
  });

  const tool = (name: string) => TOOLS.find((t) => t.name === name)!;

  test("все инструменты отвечают, персональных данных в ответе нет", async () => {
    try {
      await db.begin(async (tx) => {
        const [{ id: s }] = await tx`insert into studios (name, format) values ('Ваке MCP', 'packages') returning id`;
        const [{ id: m }] = await tx`
          insert into memberships (studio_id, name, kind, visits_count, duration_days, price)
          values (${s}, 'Пакет 8', 'package', 8, 30, 300) returning id`;
        const [{ id: c }] = await tx`
          insert into clients (studio_id, first_name, last_name, email, phone, registration_date)
          values (${s}, 'Тамара', 'Квернадзе', 'tamara@example.com', '+995555123456', current_date) returning id`;
        const [{ id: adm }] = await tx`insert into trainers (full_name, role) values ('Нино Админ', 'admin') returning id`;
        await tx`insert into admin_shifts (studio_id, trainer_id, shift_date) values (${s}, ${adm}, current_date)`;
        await tx`
          insert into sales (studio_id, client_id, membership_id, total_amount, sold_at, sale_kind, payment_method, seller_id)
          values (${s}, ${c}, ${m}, 300, current_date, 'new', 'cash', ${adm})`;
        const [{ id: w }] = await tx`insert into workouts (studio_id, name, capacity) values (${s}, 'Стретчинг', 8) returning id`;
        const [{ id: e }] = await tx`
          insert into schedule_entries (studio_id, workout_id, kind, starts_at, ends_at)
          values (${s}, ${w}, 'group', now() - interval '2 hours', now() - interval '1 hour') returning id`;
        const [{ id: b }] = await tx`
          insert into schedule_bookings (studio_id, entry_id, client_id, status)
          values (${s}, ${e}, ${c}, 'booked') returning id`;
        await tx`update schedule_bookings set status = 'attended' where id = ${b}`;
        await tx`insert into cash_operations (studio_id, kind, category, amount, comment) values
                   (${s}, 'income', 'Продажа', 300, 'Тамара Квернадзе'), (${s}, 'expense', 'Хозтовары', 40, '')`;
        await tx`insert into nps_responses (studio_id, score, comment, client_id)
                   values (${s}, 9, 'Тамара довольна, звоните 555123456', ${c})`;

        await tx`set local role mcp_reader`;
        const args = { studio_ids: [s], date_from: "2026-01-01", date_to: "2027-01-01" };
        const out: Record<string, unknown> = {};
        for (const t of TOOLS) out[t.name] = await t.run(tx as unknown as SQL, args);

        const text = JSON.stringify(out);
        expect(text).not.toMatch(/Тамар|Квернадзе|tamara|555123456/i);

        const sales = out.membership_sales as { sold: { count: number; revenue: number } };
        expect(sales.sold).toMatchObject({ count: 1, revenue: 300 });
        const sched = out.schedule as { summary: { entries: number; attended: number; capacity: number } };
        expect(sched.summary).toMatchObject({ entries: 1, attended: 1, capacity: 8 });
        const bk = out.bookings as { by_status: Record<string, number> };
        expect(bk.by_status.attended).toBe(1);
        const cl = out.clients_stats as { new_clients: { count: number }; status_now: Record<string, number> };
        expect(cl.new_clients.count).toBe(1);
        expect(cl.status_now.chk).toBe(1);
        const cash = out.cash as { totals: { income: number; expense: number }; balance_now: number };
        expect(cash.totals).toMatchObject({ income: 300, expense: 40 });
        expect(cash.balance_now).toBe(260);
        const fb = out.feedback as { nps: { answers: number; score: number }; items: { text: string }[] };
        expect(fb.nps).toMatchObject({ answers: 1, score: 100 });
        expect(fb.items[0].text).toBe("[имя] довольна, звоните [телефон]");
        const cat = out.catalog as { studios: { name: string }[]; membership_types: unknown[] };
        expect(cat.studios.map((x) => x.name)).toEqual(["Ваке MCP"]);
        const an = out.analytics as { sales: { tiles: { membership_revenue: number } }; classes: { tiles: { visits: number } } };
        expect(an.sales.tiles.membership_revenue).toBe(300);
        expect(an.classes.tiles.visits).toBe(1);

        const sh = out.admin_shifts as { totals: { shifts: number }; by_staff: Record<string, unknown>[] };
        expect(sh.totals.shifts).toBe(1);
        expect(sh.by_staff[0]).toMatchObject({ staff_name: "Нино Админ", shifts: 1, own_sales: 1, own_sales_amount: 300, studio_sales_amount_on_shift_days: 300, own_payments_amount: 300 });
        const shRows = (await tool("admin_shifts").run(tx as unknown as SQL, { ...args, view: "shifts", staff_ids: [adm] })) as { shifts: { total: number } };
        expect(shRows.shifts.total).toBe(1);

        // Строками и с прошлым периодом — тоже отвечают.
        for (const view of ["sales", "payments", "debts"])
          await tool("membership_sales").run(tx as unknown as SQL, { ...args, view });
        await tool("bookings").run(tx as unknown as SQL, { ...args, view: "rows", statuses: ["attended"] });
        await tool("schedule").run(tx as unknown as SQL, { ...args, kinds: ["group", "personal"], include_cancelled: true });
        await tool("cash").run(tx as unknown as SQL, { ...args, include_operations: true });
        await tool("analytics").run(tx as unknown as SQL, { ...args, compare_previous: true });
        await expect(tool("cash").run(tx as unknown as SQL, { studio_ids: ["00000000-0000-0000-0000-000000000000"] })).rejects.toThrow(
          ToolInputError,
        );
        throw new Rollback();
      });
    } catch (e) {
      if (!(e instanceof Rollback)) throw e;
    }
  });
});

test("pgArray — литерал массива Postgres", () => {
  expect(pgArray(null)).toBeNull();
  expect(pgArray([])).toBe("{}");
  expect(pgArray(["a", "b"])).toBe('{"a","b"}');
  expect(pgArray(['x"y', "a\\b"])).toBe('{"x\\"y","a\\\\b"}');
});
