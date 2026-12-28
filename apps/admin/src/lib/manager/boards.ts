import type { AccessRight } from "@/lib/access/logic";
import type { AdminAccess } from "@/lib/admin-access";
import { DASHBOARD_TITLES } from "@/lib/dashboard-stats";
import type { BoardKey, MetricKey } from "@/lib/manager/logic";

/**
 * Разделы сотрудников в «Дашборде»: «Настя» (руководитель клуба) и «Лиза»
 * (старший тренер, решение владельца 2026-12-29). Чей раздел — выбирают в
 * «Настроить месяц» (manager_boards): имя и аватарка этого пользователя
 * портала стоят в меню; пока не выбран — подпись отсюда.
 */
export type BoardDef = {
  title: string;
  url: string;
  edit: AccessRight;
  admin: AccessRight;
  /** Показатели, которые предлагаем цели; нет — все. */
  metrics?: MetricKey[];
};

export const BOARDS: Record<BoardKey, BoardDef> = {
  manager: {
    title: DASHBOARD_TITLES.manager,
    url: "/dashboard/manager",
    edit: "manager.edit",
    admin: "manager.admin",
  },
  coach: {
    title: DASHBOARD_TITLES.coach,
    url: "/dashboard/coach",
    edit: "coach.edit",
    admin: "coach.admin",
    metrics: [
      "regular",
      "trial_to_sale",
      "personal",
      "cancelled",
      "avg_per_class",
      "renewal",
      "returned",
    ],
  },
};

export const BOARD_KEYS = Object.keys(BOARDS) as BoardKey[];

export const boardOfUrl = (pathname: string): BoardKey | null =>
  BOARD_KEYS.find((k) => pathname === BOARDS[k].url || pathname.startsWith(`${BOARDS[k].url}/`)) ??
  null;

const hasBoardRight = (access: AdminAccess, key: BoardKey) =>
  access.rights.includes(BOARDS[key].edit) || access.rights.includes(BOARDS[key].admin);

const dashboardOpen = (access: AdminAccess, id: string) => {
  const s = access.studios[id];
  return (
    (access.rail === null || access.rail.includes("club")) &&
    (s.owner || s.sections === null || s.sections.includes("dashboard"))
  );
};

/**
 * Клубы, по которым считаются показатели раздела. «Настя» — где открыт
 * дашборд. «Лиза» — и без него: тогда все клубы сотрудника (старшему тренеру
 * остальной дашборд с выручкой закрыт).
 */
export function boardStudioIds(access: AdminAccess, key: BoardKey): string[] {
  const all = Object.keys(access.studios);
  const open = all.filter((id) => dashboardOpen(access, id));
  return key === "coach" && open.length === 0 ? all : open;
}

export const canOpenBoard = (access: AdminAccess, key: BoardKey) =>
  hasBoardRight(access, key) && boardStudioIds(access, key).length > 0;

/** «Петрова Анна» → «Анна»: в профиле сначала фамилия. */
export function firstNameOf(fullName: string | null | undefined): string | null {
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  return parts.length > 1 && !fullName!.includes("@")
    ? parts[parts.length - 1]
    : (parts[0] ?? null);
}
