import { addDays, format, parseISO } from "date-fns";

import type { SaleRecord } from "@/lib/dashboard-analytics";
import { avgPerClass, tallyAll, type ClassEntry } from "@/lib/dashboard-classes";
import type { DayRange } from "@/lib/dashboard-pulse";
import { formatNumber } from "@/lib/format";
import { isPersonalHeld, monthOf, trialFact, type ManagerMonth } from "@/lib/manager/logic";
import { plural } from "@/lib/payroll";

/**
 * «Лиза» — раздел старшего тренера (решение владельца 2026-12-29): чек-лист
 * посещений занятий, обязательный минимум месяца, показатели тренеров и кого
 * позвать на занятие. Здесь — расчёты без React и базы (тест —
 * coach.test.ts); цели и премия — общие с «Настей» (logic.ts).
 */

/** Пункты чек-листа — из таблицы «Обязанности старшего тренера». */
export const CHECKLIST = [
  { key: "greeting", label: "Приветствие" },
  { key: "structure", label: "Структура тренировки" },
  { key: "newcomers", label: "Внимание новеньким" },
  { key: "names", label: "Обращение по имени" },
  { key: "small_talk", label: "Разговор до и после" },
  { key: "praise", label: "Похвала" },
  { key: "technique", label: "Правки техники" },
  { key: "speech", label: "Профессиональная речь" },
  { key: "timing", label: "Тайминг" },
  { key: "breathing", label: "Дыхание" },
] as const;
export type CheckKey = (typeof CHECKLIST)[number]["key"];

export type Mark = "yes" | "partly" | "no";
export const MARK_LABEL: Record<Mark, string> = { yes: "Да", partly: "Частично", no: "Нет" };
export type Marks = Partial<Record<CheckKey, Mark>>;

export type CoachVisit = {
  id: string;
  visited_on: string;
  trainer_id: string | null;
  trainer_name: string | null;
  studio_id: string | null;
  class_title: string | null;
  marks: Marks;
  good: string | null;
  improve: string | null;
  created_by_name: string | null;
};

export type CoachMeeting = {
  id: string;
  held_on: string;
  topic: string;
  notes: string | null;
  agreements: string | null;
  created_by_name: string | null;
};

const labelOf = (key: CheckKey) => CHECKLIST.find((c) => c.key === key)!.label;

/** Что выполнено, а что нет: «7 из 9», замечания списком. */
export function visitScore(marks: Marks) {
  const rated = CHECKLIST.filter((c) => marks[c.key]);
  return {
    yes: rated.filter((c) => marks[c.key] === "yes").length,
    total: rated.length,
    issues: rated
      .filter((c) => marks[c.key] !== "yes")
      .map((c) => ({ key: c.key, label: c.label, mark: marks[c.key] as Mark })),
  };
}

/** Сколько последних посещений смотрим, когда ищем повторы. */
const REPEAT_WINDOW = 3;

/**
 * Повторяющиеся замечания тренера: пункт не выполнен полностью в двух и более
 * из трёх последних посещений.
 */
export function repeatedIssues(visits: CoachVisit[], trainerId: string): string[] {
  const last = visits
    .filter((v) => v.trainer_id === trainerId)
    .sort((a, b) => b.visited_on.localeCompare(a.visited_on))
    .slice(0, REPEAT_WINDOW);
  return CHECKLIST.filter(
    (c) => last.filter((v) => v.marks[c.key] === "no" || v.marks[c.key] === "partly").length >= 2,
  ).map((c) => labelOf(c.key));
}

/** Обязательный минимум месяца; null — не задан. */
export function minimumState(
  row: Pick<ManagerMonth, "month" | "min_visits" | "min_meetings">,
  visits: CoachVisit[],
  meetings: CoachMeeting[],
) {
  if (!row.min_visits && !row.min_meetings) return null;
  const done = {
    visits: visits.filter((v) => monthOf(v.visited_on) === row.month).length,
    meetings: meetings.filter((m) => monthOf(m.held_on) === row.month).length,
  };
  return {
    ...done,
    needVisits: row.min_visits ?? 0,
    needMeetings: row.min_meetings ?? 0,
    met: done.visits >= (row.min_visits ?? 0) && done.meetings >= (row.min_meetings ?? 0),
  };
}

export type TrainerRow = {
  id: string;
  name: string;
  photo: string | null;
  classes: number;
  avg: number | null;
  planned: number;
  cancelled: number;
  cancelledPct: number | null;
  /** Пробные, решение по которым известно в этом месяце: «4 из 11». */
  trials: string | null;
  trialPct: number | null;
  personal: number;
  /** Последнее посещение старшего тренера за всё время. */
  lastVisit: string | null;
};

/**
 * Тренеры за отрезок. `entries` — с запасом до начала (entriesFrom): пробные
 * прошлой недели решаются в этом месяце.
 */
export function trainerRows(
  entries: ClassEntry[],
  sales: SaleRecord[],
  visits: CoachVisit[],
  range: DayRange,
  now: number,
): TrainerRow[] {
  const own = new Map<string, { name: string; photo: string | null; entries: ClassEntry[] }>();
  for (const e of entries)
    for (const t of e.trainers) {
      const row = own.get(t.id) ?? { name: t.name, photo: t.photo ?? null, entries: [] };
      row.entries.push(e);
      own.set(t.id, row);
    }
  const rows: TrainerRow[] = [];
  for (const [id, t] of own) {
    const month = t.entries.filter((e) => e.date >= range.from && e.startsAt <= now);
    if (month.length === 0) continue;
    const group = month.filter((e) => e.kind === "group");
    const cancelled = group.filter((e) => e.cancelled).length;
    const tally = tallyAll(group, now);
    const trials = trialFact(sales, t.entries, range);
    rows.push({
      id,
      name: t.name,
      photo: t.photo,
      classes: tally.classes,
      avg: avgPerClass(tally),
      planned: group.length,
      cancelled,
      cancelledPct: group.length ? (cancelled / group.length) * 100 : null,
      trials: trials.value === null ? null : (trials.detail ?? null),
      trialPct: trials.value,
      personal: month.filter((e) => isPersonalHeld(e, now)).length,
      lastVisit: visits.reduce<string | null>(
        (last, v) => (v.trainer_id === id && (!last || v.visited_on > last) ? v.visited_on : last),
        null,
      ),
    });
  }
  return rows.sort((a, b) => b.classes - a.classes || a.name.localeCompare(b.name, "ru"));
}

// Кого позвать ----------------------------------------------------------------------------

/** Пропал — не был столько дней; дольше — уже работа администраторов. */
export const AWAY = { from: 14, to: 60 } as const;

export const awayWindow = (today: string) => {
  const day = (n: number) => format(addDays(parseISO(today), n), "yyyy-MM-dd");
  // Вперёд — чтобы не звать тех, кто уже записан.
  return { from: day(-AWAY.to), to: day(30) };
};

export type AwayClient = {
  clientId: string;
  lastDate: string;
  days: number;
  visits: number;
  /** К кому ходил чаще всего (при равенстве — к кому позже). */
  trainer: { id: string; name: string } | null;
};

/**
 * Клиенты, которые ходили на групповые и пропали: последнее посещение
 * 14–60 дней назад и впереди нет записи. Действующий ли абонемент — отбирает
 * страница по списку абонементов.
 */
export function awayClients(entries: ClassEntry[], today: string, now: number): AwayClient[] {
  type Seen = {
    last: string;
    visits: number;
    trainers: Map<string, { name: string; n: number; last: string }>;
  };
  const seen = new Map<string, Seen>();
  const booked = new Set<string>();
  for (const e of entries) {
    if (e.cancelled || e.kind !== "group") continue;
    for (const b of e.bookings) {
      if (!b.clientId) continue;
      if (e.startsAt > now) {
        if (b.status === "booked") booked.add(b.clientId);
        continue;
      }
      if (b.status !== "attended") continue;
      const s = seen.get(b.clientId) ?? { last: e.date, visits: 0, trainers: new Map() };
      s.visits++;
      if (e.date > s.last) s.last = e.date;
      for (const t of e.trainers) {
        const x = s.trainers.get(t.id) ?? { name: t.name, n: 0, last: e.date };
        x.n++;
        if (e.date > x.last) x.last = e.date;
        s.trainers.set(t.id, x);
      }
      seen.set(b.clientId, s);
    }
  }
  const out: AwayClient[] = [];
  for (const [clientId, s] of seen) {
    const days = Math.round((parseISO(today).getTime() - parseISO(s.last).getTime()) / 86_400_000);
    if (booked.has(clientId) || days < AWAY.from) continue;
    const [best] = [...s.trainers].sort(
      ([, a], [, b]) => b.n - a.n || b.last.localeCompare(a.last),
    );
    out.push({
      clientId,
      lastDate: s.last,
      days,
      visits: s.visits,
      trainer: best ? { id: best[0], name: best[1].name } : null,
    });
  }
  // Кто ходил чаще — первыми: их терять дороже.
  return out.sort((a, b) => b.visits - a.visits || a.days - b.days);
}

export const visitsText = (n: number) =>
  `${formatNumber(n)} ${plural(n, ["посещение", "посещения", "посещений"])}`;
export const daysText = (n: number) => `${formatNumber(n)} ${plural(n, ["день", "дня", "дней"])}`;
