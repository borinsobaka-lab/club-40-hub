import { addIsoDays, isoDaysBetween, tbilisiDate } from "@/lib/iso-date";

/**
 * «Цель на месяц» в статистике главной (решение владельца 2026-12-29):
 * сколько тренировок пройти за календарный месяц (по Тбилиси). Считается из
 * двух вещей:
 *
 * - желание — «Сколько раз в неделю хотите ходить?» из анкеты: раз × недель в
 *   месяце;
 * - темп абонемента — сколько нужно ходить, чтобы не сгорели тренировки:
 *   количество ÷ срок × дней месяца. Клиентка отстала (осталось много
 *   тренировок и мало дней) — темп по остатку, но не выше двух раз в неделю
 *   (или желания, если оно больше): цель должна быть посильной.
 *
 * Желание больше темпа — цель посередине между ними; меньше — темп, иначе
 * оплаченное сгорит. Нет одного из двух — считаем по другому, нет обоих —
 * цели нет.
 *
 * Абонемент куплен в середине месяца — цель только на оставшуюся часть. В
 * течение месяца цель не «убегает»: остаток берётся на начало месяца
 * (нынешний + уже потраченное).
 */

export type GoalMembership = {
  status: string;
  created_at: string;
  started_at: string | null;
  ends_at: string | null;
  visits_left: number | null;
  balance_kind: "group" | "personal" | null;
  memberships: {
    kind: string | null;
    visits_count: number | null;
    personal_count: number | null;
    duration_days: number | null;
  } | null;
};

export type MonthGoal = {
  goal: number;
  done: number;
  /** Дней до конца месяца вместе с сегодняшним. */
  daysLeft: number;
};

/** Не чаще этого подгоняем отставшую клиентку, раз в неделю. */
const CATCH_UP_PER_WEEK = 2;

export function monthGoal({
  now = new Date(),
  frequency,
  memberships,
  visits,
}: {
  now?: Date;
  /** Раз в неделю из анкеты (4 — «4+»). */
  frequency: number | null;
  memberships: GoalMembership[];
  /** Время начала посещённых тренировок. */
  visits: string[];
}): MonthGoal | null {
  const today = tbilisiDate(now);
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthEnd = addIsoDays(`${addIsoDays(monthStart, 31).slice(0, 7)}-01`, -1);
  const monthVisits = visits
    .map((v) => tbilisiDate(v))
    .filter((d) => d >= monthStart && d <= today)
    .sort();

  const thisMonth = memberships.filter(
    (m) =>
      ["active", "frozen", "expired", "replaced"].includes(m.status) &&
      (m.ends_at == null || m.ends_at >= monthStart || m.status === "frozen"),
  );
  const packs = thisMonth.filter(
    (m) => m.memberships && !["trial", "single"].includes(m.memberships.kind ?? "package"),
  );
  let current = packs.filter((m) => m.status === "active" && (!m.ends_at || m.ends_at >= today));
  if (current.length === 0) {
    // Заморожен — не подгоняем.
    if (packs.some((m) => m.status === "frozen")) return null;
    // Отходила абонемент в этом месяце — цель остаётся по нему.
    if (monthVisits.length > 0) {
      current = [...packs].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 1);
    }
  }

  // С какого дня месяца клиентка с нами: покупка или первое посещение.
  const since = [
    ...(current.length > 0 ? thisMonth.map((m) => tbilisiDate(m.created_at)) : []),
    ...(current.length > 0 ? monthVisits.slice(0, 1) : []),
  ].sort()[0];
  const start = since && since > monthStart ? since : monthStart;
  const days = isoDaysBetween(start, monthEnd) + 1;

  const wish = frequency && frequency > 0 ? (frequency / 7) * days : 0;
  let pace = 0;
  for (const m of current) {
    const nom = m.memberships!;
    const count = m.balance_kind === "personal" ? nom.personal_count : nom.visits_count;
    const nominal = count && nom.duration_days ? (count / nom.duration_days) * days : 0;
    let catchUp = 0;
    if (m.balance_kind !== "personal" && m.status === "active" && m.visits_left != null) {
      const from = [monthStart, tbilisiDate(m.created_at)].sort()[1];
      const used = monthVisits.filter((d) => d >= (m.started_at ?? from)).length;
      const left = Math.max(0, m.visits_left) + used;
      if (m.ends_at) {
        catchUp = Math.min(left, (left / (isoDaysBetween(from, m.ends_at) + 1)) * days);
      }
    }
    const cap = Math.max(wish, nominal, (CATCH_UP_PER_WEEK / 7) * days);
    pace += Math.max(nominal, Math.min(catchUp, cap));
  }

  if (wish === 0 && pace === 0) return null;
  const goal = wish > pace && pace > 0 ? (wish + pace) / 2 : Math.max(wish, pace);
  return {
    goal: Math.max(1, Math.round(goal)),
    done: monthVisits.length,
    daysLeft: isoDaysBetween(today, monthEnd) + 1,
  };
}
