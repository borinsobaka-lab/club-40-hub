import { addIsoDays, isoDaysBetween } from "@/lib/iso-date";

/**
 * «Пора продлить» (решение владельца 2026-12-29): на действующем пакете
 * тренировок осталось не больше 3 тренировок или 10 дней — зелёный кружок на
 * «Абонементах» в нижнем меню и плашка в самом разделе. Цены на продление у
 * всех разные, поэтому приложение их не называет — ведёт к администратору.
 * Продление уже куплено (ждёт в очереди) — молчим; пробное, разовое и пакеты
 * персональных не в счёт, замороженный абонемент — тоже.
 */
export const RENEWAL_VISITS_LEFT = 3;
export const RENEWAL_DAYS_LEFT = 10;

type Row = {
  status: string;
  ends_at: string | null;
  visits_left: number | null;
  balance_kind: "group" | "personal" | null;
  memberships: { kind: string | null } | null;
};

export type RenewalNotice<T> = {
  membership: T;
  /** Осталось тренировок — если их мало; иначе null. */
  visits: number | null;
  /** Осталось дней (0 — сегодня последний) — если их мало; иначе null. */
  days: number | null;
};

function isPackage(m: Row) {
  if (!m.memberships || m.balance_kind === "personal") return false;
  const kind = m.memberships.kind ?? "package";
  return kind === "package" || kind === "carryover";
}

/** today — дата по Тбилиси, YYYY-MM-DD (как ends_at в базе). */
export function renewalNotice<T extends Row>(rows: T[], today: string): RenewalNotice<T> | null {
  const packages = rows.filter(isPackage);
  if (packages.some((m) => m.status === "pending")) return null;
  const lastDay = addIsoDays(today, RENEWAL_DAYS_LEFT);
  for (const m of packages) {
    if (m.status !== "active" || (m.ends_at && m.ends_at < today)) continue;
    const visits =
      m.visits_left != null && m.visits_left <= RENEWAL_VISITS_LEFT
        ? Math.max(0, m.visits_left)
        : null;
    const days = m.ends_at && m.ends_at <= lastDay ? isoDaysBetween(today, m.ends_at) : null;
    if (visits != null || days != null) return { membership: m, visits, days };
  }
  return null;
}
