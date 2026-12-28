/**
 * Тесты раздела «Настя» — цели руководителя (db/migrations/
 * 2026-12-28_zzzzzzz_manager_goals.sql и …_zzzzzzzzz_manager_prev_month.sql) и
 * «Лиза» — старшего тренера (2026-12-29_manager_coach_board.sql):
 * кто видит и правит цели, утверждённый месяц, закрытие и надбавка в зарплату,
 * копия месяца, журнал.
 *
 * Нужна база с полной схемой — как для db/workday.test.ts:
 *   bash db/test/build-schema.sh postgres://postgres@localhost:5432/base40_test
 *   TEST_SCHEMA_DATABASE_URL=postgres://postgres@localhost:5432/base40_test bun test db
 * Без переменной тесты пропускаются. Каждый сценарий откатывается.
 */
import { SQL } from "bun";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

const url = process.env.TEST_SCHEMA_DATABASE_URL;

type Tx = SQL;

class Rollback extends Error {}

describe.skipIf(!url)("руководитель клуба (база)", () => {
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

  async function person(tx: Tx, rights: string[]): Promise<string> {
    await tx`set local session_replication_role = replica`;
    const [{ id }] =
      await tx`insert into auth.users (email) values (${`u-${crypto.randomUUID()}@example.com`}) returning id`;
    await tx`set local session_replication_role = origin`;
    await tx`insert into access_user_rights (user_id, portal, rights) values (${id}, true, ${rights}::text[])
             on conflict (user_id) do update set portal = true, rights = excluded.rights`;
    return id as string;
  }

  async function as(tx: Tx, userId: string) {
    await tx`select set_config('request.jwt.claim.sub', ${userId}::text, true)`;
    await tx`set local role authenticated`;
  }
  async function asServer(tx: Tx) {
    await tx`reset role`;
    await tx`select set_config('request.jwt.claim.sub', '', true)`;
  }

  /** Прошедший месяц: две цели (≥ и ≤ с условием), задача, получатель премии. */
  async function setup(tx: Tx) {
    const boss = await person(tx, ["manager.admin"]);
    const lead = await person(tx, ["manager.edit"]);
    const other = await person(tx, ["crm.view"]);
    const [{ id: payee }] =
      await tx`insert into trainers (full_name, role) values ('Руководитель', 'senior_admin') returning id`;
    const month = "2026-01-01";
    await as(tx, boss);
    await tx`insert into manager_months (month, base_salary, payee_id) values (${month}, 1000, ${payee})`;
    const [{ id: up }] = await tx`
      insert into manager_goals (month, title, metric, target, bonus, sort_order)
      values (${month}, 'Возврат', 'returned', 10, 100, 1) returning id`;
    const [{ id: down }] = await tx`
      insert into manager_goals (month, title, metric, direction, unit, target, bonus, condition, sort_order)
      values (${month}, 'Просрочка', 'overdue', 'lte', 'gel', 5000, 100, 'Нет скидок мимо прайса', 2) returning id`;
    const [{ id: task }] = await tx`
      insert into manager_tasks (month, title, due_on, goal_id) values (${month}, 'Обзвон', '2026-01-31', ${up}) returning id`;
    await asServer(tx);
    return { boss, lead, other, payee, month, up, down, task };
  }

  const approve = async (tx: Tx, boss: string, month: string) => {
    await as(tx, boss);
    await tx`update manager_months set status = 'approved' where month = ${month}`;
    await asServer(tx);
  };

  test("видят только те, кому открыт раздел", () =>
    scenario(async (tx) => {
      const { lead, other, month } = await setup(tx);
      await as(tx, other);
      expect((await tx`select * from manager_goals`).length).toBe(0);
      expect((await tx`select * from manager_months`).length).toBe(0);
      expect((await tx`select * from manager_log`).length).toBe(0);
      expect(
        await failure(
          tx,
          () => tx`insert into manager_tasks (month, title) values (${month}, 'x')`,
        ),
      ).not.toBeNull();
      await asServer(tx);
      await as(tx, lead);
      expect((await tx`select * from manager_goals where month = ${month}`).length).toBe(2);
      await asServer(tx);
    }));

  test("черновик правит и руководитель, но не оклад", () =>
    scenario(async (tx) => {
      const { lead, month, up } = await setup(tx);
      await as(tx, lead);
      await tx`update manager_goals set target = 12 where id = ${up}`;
      expect(
        await failure(
          tx,
          () => tx`update manager_months set base_salary = 9999 where month = ${month}`,
        ),
      ).toContain("утверждает");
      await asServer(tx);
    }));

  test("утверждённые план и премию руководитель не меняет, факты и задачи — ведёт", () =>
    scenario(async (tx) => {
      const { boss, lead, month, up, down, task } = await setup(tx);
      await approve(tx, boss, month);
      await as(tx, lead);
      for (const run of [
        () => tx`update manager_goals set target = 1 where id = ${up}`,
        () => tx`update manager_goals set bonus = 5000 where id = ${up}`,
        () => tx`delete from manager_goals where id = ${up}`,
        () =>
          tx`insert into manager_goals (month, title, target, bonus) values (${month}, 'Лёгкая', 1, 900)`,
        () => tx`insert into manager_tasks (month, title, bonus) values (${month}, 'Своя', 900)`,
        () => tx`update manager_tasks set bonus = 900 where id = ${task}`,
      ])
        expect(await failure(tx, run)).toContain("утверждает");
      expect(await failure(tx, () => tx`select manager_month_close(${month}, '{}')`)).toContain(
        "утверждает",
      );
      await tx`update manager_goals set condition_met = true, input_value = 40, prev_input = 30, prev_value = 9 where id = ${down}`;
      await tx`insert into manager_tasks (month, title) values (${month}, 'Ещё задача')`;
      await tx`update manager_tasks set status = 'done' where id = ${task}`;
      expect(
        (await tx`select done_at from manager_tasks where id = ${task}`)[0].done_at,
      ).not.toBeNull();
      await asServer(tx);
      await as(tx, boss);
      await tx`update manager_goals set target = 8 where id = ${up}`;
      await asServer(tx);
    }));

  test("поправить показатель портала можно только с пояснением", () =>
    scenario(async (tx) => {
      const { lead, up } = await setup(tx);
      await as(tx, lead);
      expect(
        await failure(tx, () => tx`update manager_goals set manual_value = 11 where id = ${up}`),
      ).not.toBeNull();
      await tx`update manager_goals set manual_value = 11, manual_note = 'Сверили вручную' where id = ${up}`;
      await asServer(tx);
    }));

  test("закрытие: снимок, одна надбавка, открыть снова — до выплаты", () =>
    scenario(async (tx) => {
      const { boss, payee, month, up, down } = await setup(tx);
      await as(tx, boss);
      const facts = { [up]: 10, [down]: 4000 };
      expect(
        await failure(tx, () => tx`select manager_month_close(${month}, ${facts}::jsonb)`),
      ).toContain("утверждённый");
      await tx`update manager_months set status = 'approved' where month = ${month}`;
      // Просрочка в норме, но условие не отмечено — цель не выполнена.
      const [{ sum }] = await tx`select manager_month_close(${month}, ${facts}::jsonb) as sum`;
      expect(Number(sum)).toBe(100);
      const goals =
        await tx`select id, closed_value, closed_done from manager_goals where month = ${month} order by sort_order`;
      expect(goals.map((g: { closed_done: boolean }) => g.closed_done)).toEqual([true, false]);
      expect(
        await failure(tx, () => tx`select manager_month_close(${month}, ${facts}::jsonb)`),
      ).toContain("утверждённый");
      expect(
        await failure(tx, () => tx`update manager_goals set target = 1 where id = ${up}`),
      ).toContain("закрыт");
      await asServer(tx);
      const adj =
        await tx`select amount, kind from payroll_adjustments where trainer_id = ${payee}`;
      expect(adj.length).toBe(1);
      expect(Number(adj[0].amount)).toBe(100);

      await as(tx, boss);
      await tx`select manager_month_reopen(${month})`;
      await tx`update manager_goals set condition_met = true where id = ${down}`;
      const [{ again }] = await tx`select manager_month_close(${month}, ${facts}::jsonb) as again`;
      expect(Number(again)).toBe(200);
      await asServer(tx);
      expect((await tx`select 1 from payroll_adjustments where trainer_id = ${payee}`).length).toBe(
        1,
      );

      await tx`set local session_replication_role = replica`;
      await tx`insert into payroll_payouts (trainer_id, period_start, period_end, amount)
               values (${payee}, workday_today() - 1, workday_today() + 1, 200)`;
      await tx`set local session_replication_role = origin`;
      await as(tx, boss);
      expect(await failure(tx, () => tx`select manager_month_reopen(${month})`)).toContain(
        "выплачена",
      );
      await asServer(tx);
    }));

  test("пробный месяц в зарплату не идёт, незаконченный не закрыть", () =>
    scenario(async (tx) => {
      const { boss, payee, month, up } = await setup(tx);
      await as(tx, boss);
      await tx`update manager_months set status = 'approved', trial = true where month = ${month}`;
      await tx`select manager_month_close(${month}, ${{ [up]: 10 }}::jsonb)`;
      await tx`insert into manager_months (month, status) values (date_trunc('month', workday_today())::date, 'approved')`;
      expect(
        await failure(
          tx,
          () => tx`select manager_month_close(date_trunc('month', workday_today())::date, '{}')`,
        ),
      ).toContain("не закончился");
      await asServer(tx);
      expect((await tx`select 1 from payroll_adjustments where trainer_id = ${payee}`).length).toBe(
        0,
      );
    }));

  test("копия месяца: цели без фактов, незакрытые задачи, исходный не меняется", () =>
    scenario(async (tx) => {
      const { lead, month, up, task } = await setup(tx);
      await as(tx, lead);
      await tx`update manager_goals set manual_value = 3, manual_note = 'x', instruction = 'Где смотреть', prev_value = 7 where id = ${up}`;
      await tx`insert into manager_tasks (month, title, status) values (${month}, 'Готовая', 'done')`;
      await tx`select manager_month_copy(${month}, '2026-02-01')`;
      const goals =
        await tx`select title, manual_value, prev_value, instruction, target from manager_goals where month = '2026-02-01' order by sort_order`;
      expect(goals.length).toBe(2);
      expect(goals[0].manual_value).toBeNull();
      expect(goals[0].prev_value).toBeNull();
      expect(goals[0].instruction).toBe("Где смотреть");
      const tasks =
        await tx`select title, due_on::text as due, goal_id from manager_tasks where month = '2026-02-01'`;
      expect(tasks.length).toBe(1);
      expect(tasks[0].due).toBe("2026-02-28");
      expect(tasks[0].goal_id).not.toBeNull();
      await tx`update manager_goals set target = 99 where month = '2026-02-01'`;
      expect(Number((await tx`select target from manager_goals where id = ${up}`)[0].target)).toBe(
        10,
      );
      expect((await tx`select 1 from manager_tasks where id = ${task}`).length).toBe(1);
      expect(
        await failure(tx, () => tx`select manager_month_copy(${month}, '2026-02-01')`),
      ).toContain("уже есть");
      await asServer(tx);
    }));

  test("журнал: что было и что стало", () =>
    scenario(async (tx) => {
      const { boss, month, up } = await setup(tx);
      await as(tx, boss);
      await tx`update manager_goals set target = 15 where id = ${up}`;
      const [row] =
        await tx`select action, changes, by_id from manager_log where month = ${month} order by id desc limit 1`;
      expect(row.action).toBe("update");
      expect(row.changes.target).toEqual([10, 15]);
      expect(row.by_id).toBe(boss);
      await asServer(tx);
    }));

  /** Раздел «Лиза»: прошедший месяц с одной целью и минимумом. */
  async function coachSetup(tx: Tx) {
    const boss = await person(tx, ["manager.admin", "coach.admin"]);
    const coach = await person(tx, ["coach.edit"]);
    const manager = await person(tx, ["manager.edit"]);
    const [{ id: payee }] =
      await tx`insert into trainers (full_name, role) values ('Старший тренер', 'trainer') returning id`;
    const month = "2026-01-01";
    await as(tx, boss);
    await tx`insert into manager_months (board, month, payee_id, status) values ('manager', ${month}, ${payee}, 'draft')`;
    await tx`insert into manager_months (board, month, payee_id, min_visits, min_meetings)
             values ('coach', ${month}, ${payee}, 1, 1)`;
    const [{ id: goal }] = await tx`
      insert into manager_goals (board, month, title, metric, target, bonus)
      values ('coach', ${month}, 'Персональные', 'personal', 20, 100) returning id`;
    await tx`update manager_months set status = 'approved' where board = 'coach'`;
    await asServer(tx);
    return { boss, coach, manager, payee, month, goal };
  }

  test("разделы не пересекаются: каждый видит свой", () =>
    scenario(async (tx) => {
      const { coach, manager, month, goal } = await coachSetup(tx);
      await as(tx, coach);
      expect(
        (await tx`select board from manager_months`).map((r: { board: string }) => r.board),
      ).toEqual(["coach"]);
      expect((await tx`select board from manager_boards`).length).toBe(1);
      expect(
        await failure(
          tx,
          () => tx`insert into manager_tasks (month, title) values (${month}, 'чужая')`,
        ),
      ).not.toBeNull();
      expect(
        await failure(tx, () => tx`update manager_goals set target = 1 where id = ${goal}`),
      ).toContain("утверждает");
      expect(await failure(tx, () => tx`select * from manager_people()`)).toContain("доступа");
      await tx`insert into coach_visits (visited_on, marks) values ('2026-01-10', '{"names":"no"}')`;
      await asServer(tx);
      await as(tx, manager);
      expect((await tx`select 1 from manager_goals where id = ${goal}`).length).toBe(0);
      expect((await tx`select 1 from coach_visits`).length).toBe(0);
      expect(
        await failure(tx, () => tx`insert into coach_visits (visited_on) values ('2026-01-10')`),
      ).not.toBeNull();
      await asServer(tx);
    }));

  test("минимум не сделан — премии нет; сделан — одна надбавка, прошлое не дописать", () =>
    scenario(async (tx) => {
      const { boss, coach, payee, month, goal } = await coachSetup(tx);
      const facts = { [goal]: 25 };
      await as(tx, boss);
      const [{ none }] =
        await tx`select manager_month_close(${month}, ${facts}::jsonb, 'coach') as none`;
      expect(Number(none)).toBe(0);
      expect(
        (await tx`select closed_done from manager_goals where id = ${goal}`)[0].closed_done,
      ).toBe(true);
      await asServer(tx);
      await as(tx, coach);
      expect(
        await failure(
          tx,
          () =>
            tx`insert into coach_visits (visited_on, trainer_id) values ('2026-01-31', ${payee})`,
        ),
      ).toContain("закрыт");
      await asServer(tx);
      await as(tx, boss);
      await tx`select manager_month_reopen(${month}, 'coach')`;
      await asServer(tx);
      await as(tx, coach);
      await tx`insert into coach_visits (visited_on, trainer_id) values ('2026-01-31', ${payee})`;
      expect((await tx`select trainer_name, created_by from coach_visits`)[0]).toMatchObject({
        trainer_name: "Старший тренер",
        created_by: coach,
      });
      await tx`insert into coach_meetings (held_on, topic) values ('2026-01-20', 'Имя')`;
      expect(
        await failure(
          tx,
          () =>
            tx`insert into coach_meetings (held_on, topic) values (workday_today() + 1, 'Рано')`,
        ),
      ).toContain("не наступила");
      await asServer(tx);
      await as(tx, boss);
      const [{ paid }] =
        await tx`select manager_month_close(${month}, ${facts}::jsonb, 'coach') as paid`;
      expect(Number(paid)).toBe(100);
      expect((await tx`select status from manager_months where board = 'manager'`)[0].status).toBe(
        "draft",
      );
      await asServer(tx);
      expect((await tx`select 1 from payroll_adjustments where trainer_id = ${payee}`).length).toBe(
        1,
      );
    }));

  test("копия — в своём разделе, вместе с минимумом; сотрудника выбирает утверждающий", () =>
    scenario(async (tx) => {
      const { boss, coach, month } = await coachSetup(tx);
      await as(tx, coach);
      await tx`select manager_month_copy(${month}, '2026-02-01', 'coach')`;
      const rows =
        await tx`select board, min_visits from manager_months where month = '2026-02-01'`;
      expect(rows).toEqual([expect.objectContaining({ board: "coach", min_visits: 1 })]);
      expect((await tx`select board from manager_goals where month = '2026-02-01'`)[0].board).toBe(
        "coach",
      );
      await tx`update manager_boards set user_id = ${coach} where board = 'coach'`;
      await asServer(tx);
      expect(
        (await tx`select user_id from manager_boards where board = 'coach'`)[0].user_id,
      ).toBeNull();
      await as(tx, boss);
      await tx`update manager_boards set user_id = ${coach} where board = 'coach'`;
      expect((await tx`select user_id from manager_boards where board = 'coach'`)[0].user_id).toBe(
        coach,
      );
      expect((await tx`select user_id from manager_people()`).length).toBeGreaterThan(0);
      await asServer(tx);
    }));
});
