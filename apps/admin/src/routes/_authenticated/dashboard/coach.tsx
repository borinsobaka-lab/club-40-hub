import { createFileRoute } from "@tanstack/react-router";

import { BoardPage, type BoardTab } from "@/components/manager/board";
import { CoachAway } from "@/components/manager/coach-away";
import { CoachMeetings } from "@/components/manager/coach-meetings";
import { CoachTrainers } from "@/components/manager/coach-trainers";
import { CoachVisits } from "@/components/manager/coach-visits";
import { DashboardCoachPageSkeleton } from "@/components/page-skeletons";

const TABS: BoardTab[] = [
  { key: "trainers", label: "Тренеры", Content: CoachTrainers },
  { key: "visits", label: "Посещения", Content: CoachVisits },
  { key: "away", label: "Кого позвать", Content: CoachAway },
  { key: "meetings", label: "Встречи", Content: CoachMeetings },
];

/**
 * «Лиза» — раздел старшего тренера (решение владельца 2026-12-29): цели и
 * премия, показатели тренеров, журнал посещений с чек-листом, кого позвать,
 * встречи. По праву coach.edit / coach.admin, остальной дашборд не нужен.
 */
export const Route = createFileRoute("/_authenticated/dashboard/coach")({
  head: () => ({ meta: [{ title: "Лиза — Дашборд — Base40 Admin" }] }),
  pendingComponent: DashboardCoachPageSkeleton,
  component: () => <BoardPage board="coach" tabs={TABS} />,
});
