/**
 * Анализ администраторов по «Рабочему дню» (решение владельца 2026-12-28) —
 * первый блок «Руководителю». Состояния пунктов считает база (RPC workday_day
 * и workday_report, 2026-12-28_zz_workday_control.sql): прошлые дни — по
 * пунктам того дня, даже если их потом поменяли. Здесь — итоги без React.
 *
 * За день отвечают администраторы, которые стоят на смене в «Графике»: двое на
 * смене — день засчитан обоим. День без смены в анализ администраторов не идёт.
 */
import { isSoon } from "@/lib/workday/logic";

/** done — вовремя, late — отмечен позже срока, missed — день прошёл без отметки. */
export type WorkdayStatus = "done" | "late" | "missed" | "overdue" | "pending";

export type WorkdayDayItem = {
  id: string;
  section: string;
  title: string;
  start_time: string | null;
  due_time: string | null;
  tag_ids: string[];
  requires_result: boolean;
  checked_at: string | null;
  checked_by_name: string | null;
  result: string | null;
  status: WorkdayStatus;
};

export type ShiftAdmin = { id: string; name: string; photo: string | null };

export type WorkdayClubDay = {
  studio_id: string;
  /** С какого дня ведётся учёт; раньше пунктов нет. */
  tracked_from: string | null;
  staff_visible: boolean;
  admins: ShiftAdmin[];
  items: WorkdayDayItem[];
};

type Counts = Record<WorkdayStatus, number>;

export type WorkdayReport = {
  days: (Counts & { studio_id: string; day: string; admins: ShiftAdmin[] })[];
  tags: { tag_id: string; done: number; late: number; missed: number }[];
  items: {
    studio_id: string;
    item_id: string;
    title: string;
    total: number;
    late: number;
    missed: number;
  }[];
};

/** Итог дня клуба; `soon` — из ожидающих: осталось меньше 15 минут (только сегодня). */
export function clubDaySummary(items: WorkdayDayItem[], nowMinutes: number | null) {
  const out = { total: items.length, done: 0, late: 0, missed: 0, overdue: 0, pending: 0, soon: 0 };
  for (const i of items) {
    out[i.status]++;
    if (nowMinutes !== null && i.status === "pending" && isSoon(i, false, nowMinutes)) out.soon++;
  }
  return out;
}

/** Доля сделанного вовремя, %; ещё не наступившие не в счёт, считать нечего — null. */
export function onTimeRate(c: { done: number; late: number; missed: number }): number | null {
  const base = c.done + c.late + c.missed;
  return base ? (c.done / base) * 100 : null;
}

export type AdminStats = ShiftAdmin & {
  shifts: number;
  done: number;
  late: number;
  /** Не сделано: прошедшие дни без отметки и просроченное сегодня. */
  missed: number;
  /** Просроченных (поздно + не сделано) за смену. */
  perShift: number;
  rate: number | null;
};

/** Администраторы за период: худшие по доле «вовремя» — первыми. */
export function adminStats(days: WorkdayReport["days"]): AdminStats[] {
  const map = new Map<string, AdminStats>();
  for (const d of days) {
    // Смена, где ещё ничего не наступило (сегодня утром), ни о чём не говорит.
    if (d.done + d.late + d.missed + d.overdue === 0) continue;
    for (const a of d.admins) {
      const s = map.get(a.id) ?? {
        ...a,
        shifts: 0,
        done: 0,
        late: 0,
        missed: 0,
        perShift: 0,
        rate: null,
      };
      s.shifts++;
      s.done += d.done;
      s.late += d.late;
      s.missed += d.missed + d.overdue;
      map.set(a.id, s);
    }
  }
  return [...map.values()]
    .map((s) => ({ ...s, perShift: (s.late + s.missed) / s.shifts, rate: onTimeRate(s) }))
    .sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101) || a.name.localeCompare(b.name, "ru"));
}

/** День YYYY-MM-DD, сдвинутый на `days` (без часовых поясов). */
export function shiftDay(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
