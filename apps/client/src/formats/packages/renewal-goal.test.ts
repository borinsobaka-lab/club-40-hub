import { describe, expect, test } from "bun:test";

import { monthGoal, type GoalMembership } from "./month-goal";
import { renewalNotice } from "./renewal";

const TODAY = "2026-12-29";

function mine(over: Record<string, unknown> = {}) {
  return {
    status: "active",
    ends_at: "2027-03-01" as string | null,
    visits_left: 10 as number | null,
    balance_kind: "group" as "group" | "personal" | null,
    memberships: { kind: "package" as string | null },
    ...over,
  };
}

describe("пора продлить", () => {
  test("3 тренировки или 10 дней — да, 4 и 11 — нет", () => {
    expect(renewalNotice([mine()], TODAY)).toBeNull();
    expect(renewalNotice([mine({ visits_left: 4, ends_at: "2027-01-09" })], TODAY)).toBeNull();
    expect(renewalNotice([mine({ visits_left: 3 })], TODAY)).toMatchObject({
      visits: 3,
      days: null,
    });
    expect(renewalNotice([mine({ ends_at: "2027-01-08" })], TODAY)).toMatchObject({
      visits: null,
      days: 10,
    });
    expect(renewalNotice([mine({ visits_left: 1, ends_at: TODAY })], TODAY)).toMatchObject({
      visits: 1,
      days: 0,
    });
  });

  test("продление куплено, пробное, разовое, персональные, заморозка — нет", () => {
    const low = mine({ visits_left: 1 });
    expect(renewalNotice([low, mine({ status: "pending" })], TODAY)).toBeNull();
    // Ждёт пакет персональных — это не продление тренировок.
    expect(
      renewalNotice([low, mine({ status: "pending", balance_kind: "personal" })], TODAY),
    ).not.toBeNull();
    for (const over of [
      { memberships: { kind: "trial" } },
      { memberships: { kind: "single" } },
      { balance_kind: "personal", memberships: { kind: "personal" } },
      { status: "frozen" },
      { ends_at: "2026-12-28" },
    ])
      expect(renewalNotice([mine({ visits_left: 1, ...over })], TODAY)).toBeNull();
  });

  test("безлимит — только по сроку; абонемент переноса — как пакет", () => {
    expect(renewalNotice([mine({ visits_left: null })], TODAY)).toBeNull();
    expect(
      renewalNotice([mine({ visits_left: 2, memberships: { kind: "carryover" } })], TODAY),
    ).not.toBeNull();
  });
});

function pack(count: number | null, days: number | null, over: Partial<GoalMembership> = {}) {
  return {
    status: "active",
    created_at: "2026-10-01T08:00:00Z",
    started_at: "2026-10-01",
    ends_at: null,
    visits_left: count,
    balance_kind: "group",
    memberships: { kind: "package", visits_count: count, personal_count: 0, duration_days: days },
    ...over,
  } as GoalMembership;
}
const now = new Date("2026-12-10T10:00:00Z");
const goal = (frequency: number | null, memberships: GoalMembership[], visits: string[] = []) =>
  monthGoal({ now, frequency, memberships, visits })?.goal ?? null;

describe("цель на месяц", () => {
  test("между желанием и темпом абонемента", () => {
    // 24 на 120 дней — 6,2 в месяц; 2 раза в неделю — 8,9.
    expect(goal(2, [pack(24, 120)])).toBe(8);
    expect(goal(3, [pack(50, 360)])).toBe(9);
    // Хочет реже, чем нужно, чтобы не сгорело, — темп абонемента.
    expect(goal(1, [pack(36, 180)])).toBe(6);
  });

  test("нет анкеты — по абонементу, нет абонемента или безлимит — по анкете", () => {
    expect(goal(null, [pack(16, 90)])).toBe(6);
    expect(goal(2, [])).toBe(9);
    expect(goal(2, [pack(null, 30)])).toBe(9);
    expect(goal(null, [])).toBeNull();
    // Пробное темпа не задаёт.
    const trial = pack(1, 30);
    trial.memberships!.kind = "trial";
    expect(goal(null, [trial])).toBeNull();
  });

  test("отстала — темп по остатку, но не чаще двух раз в неделю", () => {
    const late = { ends_at: "2027-01-31", visits_left: 14 };
    expect(goal(1, [pack(24, 120, late)])).toBe(7);
    expect(goal(1, [pack(36, 180, { ends_at: "2027-01-31", visits_left: 30 })])).toBe(9);
  });

  test("тренировки в этом месяце цель не двигают", () => {
    const m = (left: number) => pack(24, 120, { ends_at: "2027-01-31", visits_left: left });
    const before = goal(1, [m(14)]);
    const after = monthGoal({
      now,
      frequency: 1,
      memberships: [m(12)],
      visits: ["2026-12-02T08:00:00Z", "2026-12-09T08:00:00Z", "2026-11-30T08:00:00Z"],
    });
    expect(after).toEqual({ goal: before!, done: 2, daysLeft: 22 });
  });

  test("купила в середине месяца — только на оставшуюся часть", () => {
    const bought = { created_at: "2026-12-18T08:00:00Z", started_at: null };
    const at = (visits: string[]) =>
      monthGoal({
        now: new Date("2026-12-20T10:00:00Z"),
        frequency: 2,
        memberships: [pack(24, 120, bought)],
        visits,
      })!.goal;
    expect(at([])).toBe(3);
    // Ходила в начале месяца по прежнему — месяц целый.
    expect(at(["2026-12-01T08:00:00Z"])).toBe(8);
  });

  test("отходила весь абонемент — цель по нему остаётся; заморожен — цели нет", () => {
    const done = pack(24, 120, { status: "expired", visits_left: 0, ends_at: "2027-01-20" });
    expect(goal(2, [done], ["2026-12-05T08:00:00Z"])).toBe(8);
    expect(goal(2, [pack(24, 120, { status: "frozen" })])).toBeNull();
  });

  test("сутки и месяц — по Тбилиси", () => {
    const r = monthGoal({
      now: new Date("2026-12-31T21:00:00Z"),
      frequency: 2,
      memberships: [],
      visits: ["2026-12-31T07:00:00Z"],
    });
    expect(r).toEqual({ goal: 9, done: 0, daysLeft: 31 });
  });
});
