import { describe, expect, test } from "bun:test";

import {
  adminStats,
  clubDaySummary,
  onTimeRate,
  shiftDay,
  type WorkdayDayItem,
  type WorkdayReport,
  type WorkdayStatus,
} from "./team";

const item = (status: WorkdayStatus, due_time: string | null): WorkdayDayItem => ({
  id: `${status}-${due_time}`,
  section: "Утро",
  title: "Пункт",
  start_time: null,
  due_time,
  tag_ids: [],
  requires_result: false,
  checked_at: null,
  checked_by_name: null,
  result: null,
  status,
});

const day = (
  date: string,
  admins: string[],
  counts: Partial<Record<WorkdayStatus, number>>,
): WorkdayReport["days"][number] => ({
  studio_id: "s",
  day: date,
  admins: admins.map((n) => ({ id: n, name: n, photo: null })),
  done: 0,
  late: 0,
  missed: 0,
  overdue: 0,
  pending: 0,
  ...counts,
});

describe("анализ администраторов", () => {
  test("итог дня клуба; «скоро» — только сегодня", () => {
    const items = [
      item("done", "10:00"),
      item("overdue", "11:00"),
      item("pending", "12:10"),
      item("pending", "20:00"),
    ];
    expect(clubDaySummary(items, 12 * 60)).toEqual({
      total: 4,
      done: 1,
      late: 0,
      missed: 0,
      overdue: 1,
      pending: 2,
      soon: 1,
    });
    expect(clubDaySummary(items, null).soon).toBe(0);
  });

  test("доля вовремя", () => {
    expect(onTimeRate({ done: 3, late: 1, missed: 0 })).toBe(75);
    expect(onTimeRate({ done: 0, late: 0, missed: 0 })).toBeNull();
  });

  test("по администраторам: худшие первыми, день без смены не в счёт", () => {
    const stats = adminStats([
      day("2026-12-26", ["Анна"], { done: 8, late: 1, missed: 1 }),
      day("2026-12-27", [], { missed: 10 }),
      day("2026-12-27", ["Анна", "Ольга"], { done: 5, missed: 5 }),
      // Сегодня: просроченное — не сделано, ещё не наступившее — не в счёт.
      day("2026-12-28", ["Ольга"], { overdue: 2, pending: 8 }),
      day("2026-12-28", ["Мария"], { pending: 10 }),
    ]);
    expect(stats.map((s) => [s.name, s.shifts, s.done, s.late, s.missed, s.perShift])).toEqual([
      ["Ольга", 2, 5, 0, 7, 3.5],
      ["Анна", 2, 13, 1, 6, 3.5],
    ]);
    expect(Math.round(stats[0].rate!)).toBe(42);
    expect(stats[1].rate).toBe(65);
  });

  test("сдвиг дня через месяц и год", () => {
    expect(shiftDay("2027-01-01", -1)).toBe("2026-12-31");
    expect(shiftDay("2026-02-28", 1)).toBe("2026-03-01");
  });
});
