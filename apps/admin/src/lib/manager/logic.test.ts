import { describe, expect, test } from "bun:test";

import type { SaleRecord } from "@/lib/dashboard-analytics";
import type { ClassEntry } from "@/lib/dashboard-classes";
import {
  bonusSummary,
  goalState,
  logText,
  metricFact,
  monthProgress,
  monthTitle,
  moveId,
  ownersOf,
  planTable,
  prevDelta,
  prevGoalOf,
  prevState,
  renewalFact,
  shiftMonth,
  sourceText,
  targetText,
  trialFact,
  type FactInput,
  type ManagerGoal,
  type ManagerTask,
} from "./logic";

let seq = 0;
function sale(p: Partial<SaleRecord> & { clientId: string; soldAt: string }): SaleRecord {
  seq++;
  return {
    id: `s${seq}`,
    createdAt: `${p.soldAt}T10:00:${String(seq % 60).padStart(2, "0")}Z`,
    totalAmount: 100,
    membershipName: "8 занятий",
    trial: false,
    single: false,
    carryover: false,
    personal: false,
    method: "cash",
    source: "admin",
    promoCode: null,
    discount: 0,
    sellerKey: null,
    sellerName: null,
    endsAt: null,
    cancelled: false,
    noMembership: false,
    installments: [],
    ...p,
  };
}

function goal(p: Partial<ManagerGoal> = {}): ManagerGoal {
  seq++;
  return {
    id: `g${seq}`,
    board: "manager",
    month: "2027-01-01",
    title: "Цель",
    details: null,
    instruction: null,
    owners: null,
    metric: null,
    studio_id: null,
    direction: "gte",
    unit: "num",
    target: 10,
    bonus: 100,
    condition: null,
    condition_met: false,
    input_value: null,
    manual_value: null,
    manual_note: null,
    prev_input: null,
    prev_value: null,
    hidden: false,
    sort_order: seq,
    closed_value: null,
    closed_done: null,
    ...p,
  };
}

const JAN = { from: "2027-01-01", to: "2027-01-31" };

describe("месяцы", () => {
  test("сдвиг и подпись", () => {
    expect(shiftMonth("2026-12-01", 1)).toBe("2027-01-01");
    expect(shiftMonth("2027-01-01", -1)).toBe("2026-12-01");
    expect(monthTitle("2027-01-01")).toBe("Январь 2027");
  });
  test("сколько осталось", () => {
    expect(monthProgress("2027-01-01", "2026-12-28").state).toBe("future");
    expect(monthProgress("2027-01-01", "2027-01-31")).toEqual({ state: "current", daysLeft: 1 });
    expect(monthProgress("2027-01-01", "2027-02-01").state).toBe("past");
  });
});

describe("показатели", () => {
  test("продления: в месяц входят те, у кого 14 дней закончились в нём", () => {
    const sales = [
      // Закончился 20 декабря, отсрочка до 3 января — итог января; продлён.
      sale({ clientId: "a", soldAt: "2026-11-20", endsAt: "2026-12-20" }),
      sale({ clientId: "a", soldAt: "2027-01-03" }),
      // Купил на 15-й день — не продление.
      sale({ clientId: "b", soldAt: "2026-11-20", endsAt: "2026-12-20" }),
      sale({ clientId: "b", soldAt: "2027-01-04" }),
      // Закончился 17 января: решение — в феврале.
      sale({ clientId: "c", soldAt: "2026-12-17", endsAt: "2027-01-17" }),
      // Пробное и возврат — не в счёт.
      sale({ clientId: "d", soldAt: "2026-12-20", endsAt: "2026-12-25", trial: true }),
      sale({ clientId: "e", soldAt: "2026-11-25", endsAt: "2026-12-25", cancelled: true }),
    ];
    expect(renewalFact(sales, JAN)).toEqual({ value: 50, detail: "1 из 2" });
    expect(renewalFact(sales, { from: "2027-02-01", to: "2027-02-28" }).detail).toBe("0 из 1");
  });

  const entry = (p: Partial<ClassEntry>): ClassEntry => ({
    id: "e",
    studioId: "s",
    kind: "group",
    startsAt: 1,
    date: "2027-01-05",
    weekday: 0,
    time: "10:00",
    cancelled: false,
    workoutId: null,
    workoutName: "",
    workoutColor: null,
    capacity: null,
    trainers: [],
    bookings: [],
    ...p,
  });
  test("пробное → покупка: неделя от визита, не от продажи пробного", () => {
    const visit = (client: string, date: string, status = "attended") =>
      entry({ date, bookings: [{ status, client, trial: true }] });
    const entries = [
      visit("a", "2026-12-26"), // срок решения — 3 января
      visit("b", "2027-01-10"),
      visit("c", "2027-01-28"), // решение в феврале
      visit("d", "2027-01-12", "no_show"), // не дошёл — не в счёт
      visit("e", "2026-12-20"), // решение было в декабре
    ];
    const sales = [
      sale({ clientId: "a", soldAt: "2026-12-10", trial: true }),
      sale({ clientId: "a", soldAt: "2027-01-02" }),
      sale({ clientId: "b", soldAt: "2027-01-18" }), // восьмой день
      sale({ clientId: "e", soldAt: "2026-12-20" }),
    ];
    expect(trialFact(sales, entries, JAN)).toEqual({ value: 50, detail: "1 из 2" });
  });

  const input: FactInput = {
    sales: [],
    otherSales: [],
    refunds: [],
    overdue: 4500,
    entries: [
      entry({
        bookings: [
          { status: "attended", client: "a", trial: true },
          { status: "attended", client: "b" },
          { status: "no_show", client: "c", trial: true },
        ],
      }),
      entry({ bookings: [{ status: "attended", client: "a", trial: true }] }),
      entry({ kind: "personal", bookings: [{ status: "attended", client: "d" }] }),
      // Прошлая неделя грузится для пробных — в сам месяц не входит.
      entry({ date: "2026-12-29", bookings: [{ status: "attended", client: "y", trial: true }] }),
      entry({ cancelled: true, bookings: [{ status: "attended", client: "z" }] }),
    ],
  };
  const fact = (key: Parameters<typeof metricFact>[0], input_value: number | null = null) =>
    metricFact(key, input, { input_value }, "2027-01-01", "2027-01-20", 100);

  test("заявка → пробное: без заявок доли нет, но видно, сколько пришло", () => {
    expect(fact("lead_to_trial")).toEqual({ value: null, detail: "Пришли на пробное: 1" });
    expect(fact("lead_to_trial", 4)).toEqual({ value: 25, detail: "1 из 4" });
  });
  test("человек на занятии, персональные, долг", () => {
    expect(fact("avg_per_class").value).toBe(1.5);
    expect(fact("personal").value).toBe(1);
    expect(fact("overdue").value).toBe(4500);
  });
  test("до начала месяца фактов нет", () => {
    expect(
      metricFact("overdue", input, { input_value: null }, "2027-01-01", "2026-12-28", 1).value,
    ).toBeNull();
  });
});

describe("цель и премия", () => {
  test("не меньше / не больше, остаток", () => {
    expect(goalState(goal(), { value: 10 }, false).done).toBe(true);
    const short = goalState(goal(), { value: 6 }, false);
    expect(short.done).toBe(false);
    expect(short.progress).toBe(60);
    expect(short.left).toBe("Осталось 4");
    const debt = goal({ direction: "lte", unit: "gel", target: 5000 });
    expect(goalState(debt, { value: 5000 }, false).done).toBe(true);
    expect(goalState(debt, { value: 10000 }, false).progress).toBe(50);
    expect(targetText(goal({ unit: "pct", target: 45 }))).toBe("не меньше 45%");
    expect(goalState(goal(), undefined, false).done).toBe(false);
  });
  test("условие: без отметки не выполнена", () => {
    const g = goal({ condition: "Нет скидок" });
    expect(goalState(g, { value: 12 }, false).done).toBe(false);
    expect(goalState(g, { value: 12 }, false).left).toContain("Нет скидок");
    expect(goalState({ ...g, condition_met: true }, { value: 12 }, false).done).toBe(true);
  });
  test("ручной факт важнее показателя, закрытый месяц — снимок", () => {
    const g = goal({ metric: "returned", manual_value: 11, manual_note: "сверили" });
    expect(goalState(g, { value: 3 }, false)).toMatchObject({ value: 11, corrected: true });
    const closed = { ...g, closed_value: 9, closed_done: false };
    expect(goalState(closed, { value: 99 }, true)).toMatchObject({ value: 9, done: false });
  });
  test("премия: выполненные цели и задачи, скрытые — мимо", () => {
    const goals = [goal(), goal(), goal({ hidden: true })];
    const states = new Map([
      [goals[0].id, goalState(goals[0], { value: 10 }, false)],
      [goals[2].id, goalState(goals[2], { value: 10 }, false)],
    ]);
    const task = { bonus: 50, status: "done" } as ManagerTask;
    expect(bonusSummary(goals, states, [task, { ...task, status: "todo" }])).toEqual({
      earned: 150,
      possible: 300,
      goalsDone: 1,
      goalsTotal: 2,
    });
  });
});

describe("прошлый месяц", () => {
  const jan = goal({ title: "Продления", metric: "renewal", unit: "pct", target: 43 });
  const feb = goal({ ...jan, id: "feb", month: "2027-02-01", target: 45 });

  test("такая же цель: по названию, иначе по показателю", () => {
    expect(prevGoalOf(feb, [jan])?.id).toBe(jan.id);
    expect(prevGoalOf({ ...feb, title: "Продлили" }, [jan])?.id).toBe(jan.id);
    expect(prevGoalOf({ ...feb, metric: "sold", title: "Другое" }, [jan])).toBeNull();
  });
  test("без своей цели — показатель портала или внесённое руками", () => {
    const fact = { value: 41, detail: "54 из 131" };
    expect(prevState(jan, null, fact, "2027-01-01", "2026-12-28")).toEqual({
      value: 41,
      detail: "54 из 131",
      running: true,
      linked: false,
    });
    const manual = { ...jan, prev_value: 40 };
    expect(prevState(manual, null, fact, "2027-01-01", "2027-01-05").value).toBe(40);
  });
  test("закрытый прошлый месяц — снимок, не начавшийся — план", () => {
    const closed = { ...jan, closed_value: 44, closed_done: true };
    expect(prevState(feb, closed, { value: 99 }, "2027-02-01", "2027-02-10").value).toBe(44);
    expect(prevState(feb, jan, undefined, "2027-02-01", "2026-12-28")).toMatchObject({
      value: null,
      plan: "не меньше 43%",
    });
  });
  test("разница: доли — сразу, накопленное — когда месяц закончился", () => {
    const prev = { value: 41, running: false, linked: false };
    expect(prevDelta(jan, 44, prev, true)).toEqual({ text: "+3 п. п.", better: true });
    const back = goal({ metric: "returned" });
    expect(prevDelta(back, 1, { ...prev, value: 3 }, true)).toBeNull();
    expect(prevDelta(back, 5, { ...prev, value: 3 }, false)).toEqual({ text: "+2", better: true });
    const debt = goal({ metric: "overdue", unit: "gel", direction: "lte" });
    expect(prevDelta(debt, 9000, { ...prev, value: 8000 }, true)?.better).toBe(false);
  });
  test("откуда берётся факт", () => {
    expect(sourceText({ metric: "renewal", condition: null })).toBe(
      "Считается автоматически с портала.",
    );
    expect(sourceText({ metric: "lead_to_trial", condition: null })).toContain("новых заявок");
    expect(sourceText({ metric: null, condition: "x" })).toBe(
      "Вносим вручную. Условие отмечаем вручную.",
    );
  });
});

test("план по месяцам: цель узнаётся по названию", () => {
  const rows = planTable(
    ["2027-01-01", "2027-02-01"],
    [
      goal({ title: "Возврат", target: 5 }),
      goal({ title: "возврат ", target: 9, month: "2027-02-01" }),
      goal({ title: "Новая", month: "2027-02-01" }),
    ],
  );
  expect(rows.map((r) => r.cells.map((c) => c?.target ?? null))).toEqual([
    [5, 9],
    [null, 10],
  ]);
});

test("порядок, ответственные, журнал", () => {
  expect(moveId(["a", "b", "c"], "a", "c", true)).toEqual(["b", "c", "a"]);
  expect(moveId(["a", "b", "c"], "c", "a", false)).toEqual(["c", "a", "b"]);
  expect(ownersOf({ owners: "Анна, Мария" })).toEqual(["Анна", "Мария"]);
  expect(
    logText({
      id: 1,
      month: "2027-01-01",
      entity: "goal",
      title: "Возврат",
      action: "update",
      changes: { target: [10, 15], studio_id: [null, "x"] },
      by_name: null,
      at: "",
    }),
  ).toBe("Цель «Возврат». план: 10 → 15; клуб изменено");
});
