/**
 * Перенос дня выплаты зарплаты (db/migrations/2026-12-28_payroll_pay_dates.sql):
 * день выплаты — граница периодов, переносится одна выплата одного формата,
 * отмеченную выплату не перенести, приложение получает новые даты.
 *
 *   bash db/test/build-schema.sh postgres://postgres@localhost:5432/base40_test
 *   TEST_SCHEMA_DATABASE_URL=postgres://postgres@localhost:5432/base40_test bun test db
 *
 * Без переменной тесты пропускаются; сценарии откатываются.
 */
import { SQL } from "bun";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

const url = process.env.TEST_SCHEMA_DATABASE_URL;

type Tx = SQL;

class Rollback extends Error {}

describe.skipIf(!url)("перенос дня выплаты (база)", () => {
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

  /** Ошибка запроса текстом; транзакция остаётся живой. */
  async function failure(tx: Tx, run: (tx: Tx) => Promise<unknown>): Promise<string> {
    await tx`savepoint t`;
    try {
      await run(tx);
      await tx`release savepoint t`;
      return "";
    } catch (e) {
      await tx`rollback to savepoint t`;
      return (e as Error).message;
    }
  }

  async function asUser(tx: Tx, id: string) {
    await tx`select set_config('request.jwt.claim.sub', ${id}::text, true)`;
    await tx`set local role authenticated`;
  }
  async function asServer(tx: Tx) {
    await tx`reset role`;
    await tx`select set_config('request.jwt.claim.sub', '', true)`;
  }

  async function user(tx: Tx, email: string): Promise<string> {
    await tx`set local session_replication_role = replica`;
    const [{ id }] = await tx`insert into auth.users (email) values (${email}) returning id`;
    await tx`set local session_replication_role = origin`;
    return id;
  }

  async function club(tx: Tx) {
    const [{ id: studio }] = await tx`
      insert into studios (name, format) values ('Ваке', 'packages') returning id`;
    const owner = await user(tx, `owner-${studio}@example.com`);
    await tx`insert into user_roles (user_id, studio_id, role) values (${owner}, ${studio}, 'owner')`;
    const [{ id: coach }] = await tx`
      insert into trainers (full_name, role) values ('Нино', 'trainer') returning id`;
    await tx`insert into trainer_studios (trainer_id, studio_id) values (${coach}, ${studio})`;
    await tx`insert into trainer_pay_rates (trainer_id, pay_format) values (${coach}, 'progressive')`;
    return { studio, owner, coach };
  }

  /** Номер выплаты: год, месяц (1–12), половина. */
  const idx = (y: number, m: number, half: 0 | 1) => (y * 12 + m - 1) * 2 + half;
  const day = async (tx: Tx, format: string, i: number) =>
    (await tx`select payroll_pay_day(${format}, ${i})::text as d`)[0].d as string;

  test("дни по графику", async () => {
    await scenario(async (tx) => {
      expect(await day(tx, "progressive", idx(2030, 12, 0))).toBe("2030-12-11");
      expect(await day(tx, "progressive", idx(2030, 12, 1))).toBe("2030-12-26");
      expect(await day(tx, "classic", idx(2030, 12, 0))).toBe("2030-12-20");
      expect(await day(tx, "classic", idx(2030, 12, 1))).toBe("2031-01-01");
    });
  });

  test("перенос меняет одну выплату одного формата, день по графику — возвращает", async () => {
    await scenario(async (tx) => {
      const c = await club(tx);
      await asUser(tx, c.owner);
      await tx`select payroll_set_pay_date('progressive', '2030-12-26', '2030-12-29')`;
      const rows = await tx`select format, planned_on::text, pay_on::text from payroll_pay_dates`;
      expect(rows.map((r: Record<string, string>) => ({ ...r }))).toEqual([
        { format: "progressive", planned_on: "2030-12-26", pay_on: "2030-12-29" },
      ]);
      await asServer(tx);
      expect(await day(tx, "progressive", idx(2030, 12, 1))).toBe("2030-12-29");
      expect(await day(tx, "progressive", idx(2031, 1, 0))).toBe("2031-01-11");
      expect(await day(tx, "progressive", idx(2031, 12, 1))).toBe("2031-12-26");
      expect(await day(tx, "classic", idx(2030, 12, 1))).toBe("2031-01-01");

      await asUser(tx, c.owner);
      await tx`select payroll_set_pay_date('progressive', '2030-12-26', '2030-12-26')`;
      expect((await tx`select 1 from payroll_pay_dates`).length).toBe(0);
    });
  });

  test("границы: только между соседними выплатами и только день по графику", async () => {
    await scenario(async (tx) => {
      const c = await club(tx);
      await asUser(tx, c.owner);
      const move = (planned: string, on: string) =>
        failure(tx, () => tx`select payroll_set_pay_date('progressive', ${planned}, ${on})`);
      expect(await move("2030-12-26", "2031-01-11")).toContain("между соседними выплатами");
      expect(await move("2030-12-26", "2030-12-11")).toContain("между соседними выплатами");
      expect(await move("2030-12-20", "2030-12-22")).toContain("выплаты нет");
      expect(await move("2030-12-26", "2031-01-10")).toBe("");
      // Соседняя выплата считается уже от перенесённой.
      expect(await move("2031-01-11", "2031-01-10")).toContain("между соседними выплатами");
      // Классическая: выплата 1-го — тоже.
      await tx`select payroll_set_pay_date('classic', '2031-01-01', '2030-12-29')`;
      await asServer(tx);
      expect(await day(tx, "classic", idx(2030, 12, 1))).toBe("2030-12-29");
    });
  });

  test("без раздела «Сотрудники» не перенести, напрямую таблицу не изменить", async () => {
    await scenario(async (tx) => {
      const c = await club(tx);
      const stranger = await user(tx, `client-${c.studio}@example.com`);
      await tx`insert into payroll_pay_dates (format, planned_on, pay_on)
               values ('progressive', '2030-12-26', '2030-12-29')`;
      await asUser(tx, stranger);
      expect(
        await failure(
          tx,
          () => tx`select payroll_set_pay_date('progressive', '2030-12-26', '2030-12-28')`,
        ),
      ).toContain("Нет доступа");
      expect((await tx`select 1 from payroll_pay_dates`).length).toBe(0);
      await asUser(tx, c.owner);
      expect((await tx`select 1 from payroll_pay_dates`).length).toBe(1);
      expect(await failure(tx, () => tx`delete from payroll_pay_dates`)).toContain("denied");
    });
  });

  test("отмеченную выплату не перенести; отметка — только за действующий период", async () => {
    await scenario(async (tx) => {
      const c = await club(tx);
      await asUser(tx, c.owner);
      const pay = (from: string, to: string) =>
        failure(
          tx,
          () => tx`insert into payroll_payouts (trainer_id, period_start, period_end, amount)
                     values (${c.coach}, ${from}, ${to}, 100)`,
        );
      const move = (on: string) =>
        failure(tx, () => tx`select payroll_set_pay_date('progressive', '2030-12-26', ${on})`);

      expect(await pay("2030-12-11", "2030-12-25")).toBe("");
      expect(await move("2030-12-29")).toContain("уже отмечена: Нино");
      await tx`delete from payroll_payouts where trainer_id = ${c.coach}`;
      expect(await move("2030-12-29")).toBe("");

      // Страница, открытая до переноса, старый период не отметит.
      expect(await pay("2030-12-11", "2030-12-25")).toContain("Обновите страницу");
      expect(await pay("2030-12-11", "2030-12-28")).toBe("");
      expect(await move("2030-12-26")).toContain("уже отмечена");
      expect(await pay("2030-12-29", "2031-01-10")).toBe("");
      // Прежние периоды обоих форматов — как были.
      expect(await pay("2030-11-26", "2030-12-10")).toBe("");
      expect(await pay("2030-12-01", "2030-12-19")).toBe("");
      expect(await pay("2030-12-20", "2030-12-31")).toBe("");
    });
  });

  test("приложение: текущий период и следующий сдвигаются вместе с выплатой", async () => {
    for (const format of ["classic", "progressive"]) {
      await scenario(async (tx) => {
        const period = async (shift: number) =>
          (
            await tx`select period_from::text, period_to::text, pay_on::text, planned_on::text
                       from trainer_payout_period(${format}, ${shift})`
          )[0] as Record<"period_from" | "period_to" | "pay_on" | "planned_on", string>;
        const cur = await period(0);
        const next = await period(1);
        const [{ today }] =
          await tx`select (now() at time zone 'Asia/Tbilisi')::date::text as today`;
        expect(cur.period_from <= today && today <= cur.period_to).toBe(true);
        expect(cur.pay_on).toBe(cur.planned_on);

        // Текущую выплату — на 2 дня позже: период длиннее, следующий короче.
        await tx`insert into payroll_pay_dates (format, planned_on, pay_on)
                 values (${format}, ${cur.planned_on}, ${cur.planned_on}::date + 2)`;
        const [e] = await tx`
          select (${cur.planned_on}::date + 1)::text as to_day, (${cur.planned_on}::date + 2)::text as pay`;
        expect(await period(0)).toMatchObject({
          period_from: cur.period_from,
          period_to: e.to_day,
          pay_on: e.pay,
          planned_on: cur.planned_on,
        });
        expect(await period(1)).toMatchObject({
          period_from: e.pay,
          period_to: next.period_to,
          pay_on: next.pay_on,
        });
        // Прошлую — на завтра: сегодня ещё идёт прошлый период (если завтра до текущей выплаты).
        const prev = await period(-1);
        const [{ tomorrow }] = await tx`select (${today}::date + 1)::text as tomorrow`;
        if (tomorrow < e.pay && tomorrow !== prev.planned_on) {
          await tx`insert into payroll_pay_dates (format, planned_on, pay_on)
                   values (${format}, ${prev.planned_on}, ${tomorrow})`;
          expect(await period(0)).toMatchObject({
            period_from: prev.period_from,
            period_to: today,
            pay_on: tomorrow,
          });
        }
      });
    }
  });

  test("ответ «Выплат» приложения: planned_on рядом с pay_on", async () => {
    await scenario(async (tx) => {
      const c = await club(tx);
      const [{ p }] = await tx`select staff_payouts_for(${c.coach}, 0) as p`;
      expect(p.planned_on).toBe(p.pay_on);
      await tx`insert into payroll_pay_dates (format, planned_on, pay_on)
               values ('progressive', ${p.planned_on}, ${p.planned_on}::date + 1)`;
      const [{ p: moved }] = await tx`select staff_payouts_for(${c.coach}, 0) as p`;
      expect(moved.planned_on).toBe(p.planned_on);
      expect(moved.pay_on > p.pay_on).toBe(true);
      expect(moved.period_to).toBe(p.pay_on);
    });
  });
});
