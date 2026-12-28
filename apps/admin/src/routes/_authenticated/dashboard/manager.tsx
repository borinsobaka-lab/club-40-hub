import { createFileRoute } from "@tanstack/react-router";

import { BoardPage } from "@/components/manager/board";
import { DashboardManagerPageSkeleton } from "@/components/page-skeletons";

/** «Настя» — цели и премия руководителя клуба (components/manager/board.tsx). */
export const Route = createFileRoute("/_authenticated/dashboard/manager")({
  head: () => ({ meta: [{ title: "Настя — Дашборд — Base40 Admin" }] }),
  pendingComponent: DashboardManagerPageSkeleton,
  component: () => <BoardPage board="manager" />,
});
