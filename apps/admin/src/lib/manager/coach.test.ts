import { describe, expect, test } from "bun:test";

import type { SaleRecord } from "@/lib/dashboard-analytics";
import type { ClassEntry } from "@/lib/dashboard-classes";
import {
  awayClients,
  minimumState,
  repeatedIssues,
  trainerRows,
  visitScore,
  type CoachVisit,
  type Marks,
} from "./coach";
import { metricFact } from "./logic";

const NOW = 100;
const T1 = { id: "t1", name: "Анна" };
const T2 = { id: "t2", name: "Мария" };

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
  trainers: [T1],
  bookings: [],
  ...p,
});
const came = (client: string, trial = false) => ({
  status: "attended",
  client,
  clientId: client,
  trial,
});
const visit = (trainer: string, day: string, marks: Marks = {}): CoachVisit => ({
  id: `${trainer}-${day}`,
  visited_on: day,
  trainer_id: trainer,
  trainer_name: trainer,
  studio_id: null,
  class_title: null,
  marks,
  good: null,
  improve: null,
  created_by_name: null,
});

describe("чек-лист", () => {
  test("оценка: пустые пункты не в счёт", () => {
    const s = visitScore({ greeting: "yes", names: "no", timing: "partly" });
    expect([s.yes, s.total]).toEqual([1, 3]);
    expect(s.issues.map((i) => i.label)).toEqual(["Обращение по имени", "Тайминг"]);
  });
  test("повтор — два раза из трёх последних, старое забываем", () => {
    const visits = [
      visit("t1", "2027-01-01", { praise: "no" }),
      visit("t1", "2027-01-05", { names: "no", praise: "no" }),
      visit("t1", "2027-01-10", { names: "partly" }),
      visit("t1", "2027-01-15", { names: "yes" }),
      visit("t2", "2027-01-15", { praise: "no" }),
    ];
    expect(repeatedIssues(visits, "t1")).toEqual(["Обращение по имени"]);
    expect(repeatedIssues(visits, "t2")).toEqual([]);
  });
});

describe("обязательный минимум", () => {
  const month = { month: "2027-01-01", min_visits: 2, min_meetings: 1 };
  const meeting = {
    id: "m",
    held_on: "2027-01-20",
    topic: "Тема",
    notes: null,
    agreements: null,
    created_by_name: null,
  };
  test("считается только свой месяц", () => {
    const one = [visit("t1", "2027-01-31"), visit("t1", "2026-12-31")];
    expect(minimumState(month, one, [meeting])?.met).toBe(false);
    const two = [...one, visit("t2", "2027-01-01")];
    expect(minimumState(month, two, [meeting])).toMatchObject({
      visits: 2,
      meetings: 1,
      met: true,
    });
    expect(minimumState(month, two, [])?.met).toBe(false);
  });
  test("не задан — его нет", () => {
    expect(minimumState({ ...month, min_visits: null, min_meetings: null }, [], [])).toBeNull();
  });
});

describe("показатели старшего тренера", () => {
  const entries = [
    ...[1, 2, 3, 4].map((d) =>
      entry({ date: `2027-01-0${d}`, bookings: [came("a"), ...(d < 4 ? [came("b")] : [])] }),
    ),
    entry({ cancelled: true }),
    entry({ startsAt: 500, cancelled: true }), // ещё впереди — не в счёт
    entry({ kind: "personal", bookings: [came("a")] }),
    entry({ kind: "personal", trainers: [T2], bookings: [came("c")] }),
    entry({ kind: "personal", bookings: [{ status: "no_show", client: "c" }] }),
  ];
  const fact = (key: "regular" | "cancelled" | "personal") =>
    metricFact(
      key,
      { sales: [], otherSales: [], refunds: [], overdue: 0, entries },
      { input_value: null },
      "2027-01-01",
      "2027-01-20",
      NOW,
    );
  test("регулярно — 4 групповых и больше", () => {
    expect(fact("regular")).toEqual({ value: 50, detail: "1 из 2" });
  });
  test("отмены — от всех прошедших групповых", () => {
    expect(fact("cancelled")).toEqual({ value: 20, detail: "1 из 5" });
  });
  test("персональные: сколько и сколько тренеров", () => {
    expect(fact("personal")).toEqual({ value: 2, detail: "Тренеров: 2" });
  });
});

describe("тренеры за месяц", () => {
  test("занятия, отмены, пробные прошлой недели, последнее посещение", () => {
    const entries = [
      entry({ bookings: [came("a"), came("b"), came("c")] }),
      entry({ cancelled: true }),
      // Пробное 28 декабря: решение — 5 января, занятие в январские не входит.
      entry({ date: "2026-12-28", bookings: [came("n", true)] }),
      entry({ date: "2026-12-30", trainers: [T2] }),
    ];
    const sale = {
      clientId: "n",
      soldAt: "2027-01-02",
      trial: false,
      single: false,
      carryover: false,
      cancelled: false,
      noMembership: false,
    } as SaleRecord;
    const rows = trainerRows(
      entries,
      [sale],
      [visit("t1", "2026-11-01"), visit("t1", "2026-12-01")],
      { from: "2027-01-01", to: "2027-01-31" },
      NOW,
    );
    expect(rows.length).toBe(1); // у второй в январе занятий не было
    expect(rows[0]).toMatchObject({
      classes: 1,
      avg: 3,
      planned: 2,
      cancelled: 1,
      trials: "1 из 1",
      lastVisit: "2026-12-01",
    });
  });
});

describe("кого позвать", () => {
  const today = "2027-01-31";
  test("пропал 14 дней и больше, без записи впереди; тренер — к кому ходил чаще", () => {
    const entries = [
      entry({ date: "2027-01-02", bookings: [came("a"), came("c")] }),
      entry({ date: "2027-01-03", bookings: [came("a")] }),
      entry({ date: "2027-01-17", trainers: [T2], bookings: [came("a")] }),
      entry({ date: "2027-01-18", bookings: [came("b")] }), // 13 дней — рано
      entry({
        date: "2027-02-02",
        startsAt: 500,
        bookings: [{ status: "booked", client: "c", clientId: "c" }],
      }),
    ];
    const rows = awayClients(entries, today, NOW);
    expect(rows.map((r) => r.clientId)).toEqual(["a"]);
    expect(rows[0]).toMatchObject({ days: 14, visits: 3, trainer: { id: "t1" } });
  });
  test("отменённое клубом занятие посещением не считается", () => {
    const rows = awayClients(
      [entry({ date: "2027-01-02", cancelled: true, bookings: [came("a")] })],
      today,
      NOW,
    );
    expect(rows).toEqual([]);
  });
});
