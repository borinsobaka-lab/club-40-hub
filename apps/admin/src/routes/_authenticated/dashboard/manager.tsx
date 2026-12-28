import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronDown,
  Copy,
  LayoutTemplate,
  List,
  Lock,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "@/components/admin-shell";
import { useConfirm } from "@/components/confirm-dialog";
import { FactDialog, GoalDialog, MonthDialog, TaskDialog } from "@/components/manager/forms";
import { GoalCards, GoalTable, PlanTable } from "@/components/manager/goals";
import { TaskList } from "@/components/manager/tasks";
import {
  DashboardManagerPageSkeleton,
  DashboardManagerSkeleton,
} from "@/components/page-skeletons";
import { PeriodStepper } from "@/components/period-stepper";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StatTile } from "@/components/ui/stat-tile";
import { StatusChip } from "@/components/ui/status-chip";
import { useAdminAccess } from "@/hooks/use-admin-access";
import { useStudios } from "@/hooks/use-studios";
import { dashboardStudioIds, hasRight } from "@/lib/admin-access";
import { DASHBOARD_TITLES } from "@/lib/dashboard-stats";
import { formatMoney, todayISO } from "@/lib/format";
import {
  closeMonth,
  copyMonth,
  deleteGoal,
  deleteMonth,
  deleteTask,
  invalidateManager,
  managerGoalsQuery,
  managerLogQuery,
  managerMonthsQuery,
  managerTasksQuery,
  orderGoals,
  reopenMonth,
  saveMonth,
  useGoalFacts,
} from "@/lib/manager/data";
import {
  MONTH_STATUS_LABEL,
  bonusSummary,
  formatValue,
  goalState,
  logText,
  monthOf,
  monthProgress,
  monthTitle,
  moveId,
  planTable,
  prevGoalOf,
  prevState,
  shiftMonth,
  type ManagerGoal,
  type ManagerMonth,
  type ManagerTask,
} from "@/lib/manager/logic";
import { plural } from "@/lib/payroll";

export const Route = createFileRoute("/_authenticated/dashboard/manager")({
  head: () => ({ meta: [{ title: "Настя — Дашборд — Base40 Admin" }] }),
  pendingComponent: DashboardManagerPageSkeleton,
  component: ManagerPage,
});

/** Сколько месяцев в таблице «План по месяцам». */
const PLAN_MONTHS = 4;
const VIEW_KEY = "manager-goals-view";
type GoalsView = "cards" | "table";

const savedView = (): GoalsView => {
  try {
    return localStorage.getItem(VIEW_KEY) === "table" ? "table" : "cards";
  } catch {
    return "cards";
  }
};

const MONTH_TONE = { draft: "neutral", approved: "info", closed: "positive" } as const;

type DialogState =
  | { kind: "month" }
  | { kind: "goal"; goal: ManagerGoal | null }
  | { kind: "fact"; goal: ManagerGoal }
  | { kind: "task"; task: ManagerTask | null };

/**
 * «Настя» — прежде «Руководитель клуба» (решение владельца 2026-12-28): цели
 * руководителя на месяц с фактом и значением прошлого месяца
 * из портала, премия за каждую, задачи и план на четыре месяца вперёд. Видят
 * владелец (manager.admin — утверждает, закрывает, меняет суммы) и
 * руководитель (manager.edit — ведёт). Цели — по всем клубам, где открыт
 * дашборд; прибыль и расходы сети здесь не показываем.
 */
function ManagerPage() {
  return (
    <AdminShell title={DASHBOARD_TITLES.manager}>
      <ManagerBody />
    </AdminShell>
  );
}

function ManagerBody() {
  const access = useAdminAccess();
  const { data: studios } = useStudios();
  const months = useQuery(managerMonthsQuery);
  if (!access || !studios || months.isLoading) return <DashboardManagerSkeleton />;
  const allowed = new Set(dashboardStudioIds(access));
  return (
    <ManagerView
      clubs={studios.filter((s) => allowed.has(s.id))}
      months={months.data ?? []}
      boss={hasRight(access, "manager.admin")}
    />
  );
}

function ManagerView({
  clubs,
  months,
  boss,
}: {
  clubs: NonNullable<ReturnType<typeof useStudios>["data"]>;
  months: ManagerMonth[];
  boss: boolean;
}) {
  const qc = useQueryClient();
  const today = todayISO();
  const current = monthOf(today);
  const [picked, setPicked] = useState<string | null>(null);
  // Текущий месяц; его целей нет — ближайший следующий (план заводят заранее).
  const home = months.some((m) => m.month === current)
    ? current
    : (months.find((m) => m.month > current)?.month ?? current);
  const month = picked ?? home;
  const row = months.find((m) => m.month === month) ?? null;
  const closed = row?.status === "closed";
  const progress = monthProgress(month, today);
  const future = progress.state === "future";

  const [view, setView] = useState<GoalsView>(savedView);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [busy, setBusy] = useState(false);
  const { confirm, confirmDialog } = useConfirm();

  // С прошлого месяца: его факт стоит у каждой цели для сравнения.
  const prevMonth = shiftMonth(month, -1);
  const planQuery = useQuery(managerGoalsQuery(prevMonth, PLAN_MONTHS + 1));
  const tasksQuery = useQuery(managerTasksQuery(month));
  const allGoals = useMemo(() => planQuery.data ?? [], [planQuery.data]);
  const canPlan = !!row && !closed && (boss || row.status === "draft");
  const goals = useMemo(
    () => allGoals.filter((g) => g.month === month && (canPlan || !g.hidden)),
    [allGoals, month, canPlan],
  );
  const tasks = tasksQuery.data ?? [];
  const clubIds = clubs.map((c) => c.id);
  const facts = useGoalFacts(month, goals, clubIds, today, !!row && !closed);
  const states = new Map(goals.map((g) => [g.id, goalState(g, facts.facts.get(g.id), closed)]));

  const prevGoals = allGoals.filter((g) => g.month === prevMonth && !g.hidden);
  const prevOf = new Map(goals.map((g) => [g.id, prevGoalOf(g, prevGoals)]));
  const prevFacts = useGoalFacts(
    prevMonth,
    goals.map((g) => {
      const p = prevOf.get(g.id);
      return p ? { ...p, id: g.id } : { ...g, input_value: g.prev_input };
    }),
    clubIds,
    today,
    !!row && planQuery.isSuccess,
  );
  const prev = {
    month: prevMonth,
    today,
    loading: prevFacts.isLoading,
    running: progress.state === "current",
    states: new Map(
      goals.map((g) => [
        g.id,
        prevState(g, prevOf.get(g.id) ?? null, prevFacts.facts.get(g.id), month, today),
      ]),
    ),
  };
  const sum = bonusSummary(goals, states, tasks);
  const earned = closed ? (row.closed_bonus ?? 0) : sum.earned;

  const act = async (action: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await action();
      await invalidateManager(qc);
      if (done) toast.success(done);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const setMode = (v: GoalsView) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      // Хранилище закрыто — вид просто не запомнится.
    }
  };

  const close = async () => {
    if (facts.isLoading || facts.isError || planQuery.isError || tasksQuery.isError)
      return void toast.error("Показатели ещё не посчитаны — подождите или обновите страницу");
    const ok = await confirm({
      title: `Закрыть ${monthTitle(month).toLowerCase()}?`,
      description:
        `Выполнено ${sum.goalsDone} из ${sum.goalsTotal} целей, премия ${formatMoney(sum.earned)}. ` +
        (row?.trial
          ? "Месяц пробный: в зарплату премия не уйдёт."
          : sum.earned > 0
            ? "Она появится надбавкой в «Зарплатах»."
            : ""),
      confirmLabel: "Закрыть месяц",
      destructive: false,
    });
    if (!ok) return;
    const values: Record<string, number> = {};
    for (const g of goals) {
      const v = states.get(g.id)?.value;
      if (v !== null && v !== undefined) values[g.id] = v;
    }
    await act(() => closeMonth(month, values), "Месяц закрыт");
  };

  const removeMonth = async () => {
    const ok = await confirm({
      title: `Удалить ${monthTitle(month).toLowerCase()}?`,
      description: "Цели и задачи этого месяца удалятся насовсем.",
    });
    if (ok) await act(() => deleteMonth(month), "Месяц удалён");
  };

  const removeGoal = async (g: ManagerGoal) => {
    const ok = await confirm({ title: "Удалить цель?", description: g.title });
    if (ok) await act(() => deleteGoal(g.id));
  };
  const removeTask = async (t: ManagerTask) => {
    const ok = await confirm({ title: "Удалить задачу?", description: t.title });
    if (ok) await act(() => deleteTask(t.id));
  };

  const source = [...months].reverse().find((m) => m.month < month) ?? months[0];
  const planMonths = Array.from({ length: PLAN_MONTHS }, (_, i) => shiftMonth(month, i));
  const planRows = planTable(planMonths, allGoals);
  const metaOf = (m: string) => months.find((x) => x.month === m);
  const viewProps = {
    goals,
    states,
    loading: facts.isLoading,
    closed,
    future,
    prev,
    onEdit: canPlan ? (goal: ManagerGoal) => setDialog({ kind: "goal", goal }) : undefined,
    onDelete: canPlan ? removeGoal : undefined,
    onFact: closed ? undefined : (goal: ManagerGoal) => setDialog({ kind: "fact", goal }),
    onMove: canPlan
      ? (a: string, b: string, after: boolean) =>
          void act(() =>
            orderGoals(
              moveId(
                goals.map((g) => g.id),
                a,
                b,
                after,
              ),
            ),
          )
      : undefined,
  };

  return (
    <div className="space-y-5">
      {confirmDialog}
      <div className="table-toolbar flex flex-wrap items-center gap-2 rounded-lg border bg-background p-2 sm:px-3">
        <PeriodStepper
          unit="month"
          label={monthTitle(month)}
          isCurrent={month === current}
          onPrev={() => setPicked(shiftMonth(month, -1))}
          onNext={() => setPicked(shiftMonth(month, 1))}
          onCurrent={() => setPicked(current)}
        />
        {row && (
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusChip tone={MONTH_TONE[row.status]}>{MONTH_STATUS_LABEL[row.status]}</StatusChip>
            {row.preliminary && <StatusChip tone="warning">Предварительный расчёт</StatusChip>}
            {row.trial && <StatusChip tone="warning">Пробный месяц</StatusChip>}
          </div>
        )}
        {boss && row && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {!closed && (
              <Button variant="outline" onClick={() => setDialog({ kind: "month" })}>
                <Settings2 />
                Настроить месяц
              </Button>
            )}
            {row.status === "draft" && (
              <>
                <Button variant="outline" disabled={busy} onClick={() => void removeMonth()}>
                  <Trash2 />
                  Удалить
                </Button>
                <Button
                  disabled={busy}
                  onClick={() =>
                    void act(() => saveMonth(month, { status: "approved" }), "Месяц утверждён")
                  }
                >
                  <Check />
                  Утвердить
                </Button>
              </>
            )}
            {row.status === "approved" && progress.state === "past" && (
              <Button disabled={busy} onClick={() => void close()}>
                <Lock />
                Закрыть месяц
              </Button>
            )}
            {closed && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void act(() => reopenMonth(month), "Месяц снова открыт")}
              >
                <RotateCcw />
                Открыть снова
              </Button>
            )}
          </div>
        )}
      </div>

      {!row ? (
        <div className="space-y-4 rounded-lg border bg-background p-8 text-center text-sm text-muted-foreground">
          <p>На {monthTitle(month).toLowerCase()} целей пока нет.</p>
          <div className="flex flex-wrap justify-center gap-2">
            {source && (
              <Button
                disabled={busy}
                onClick={() => void act(() => copyMonth(source.month, month))}
              >
                <Copy />
                Скопировать {monthTitle(source.month).toLowerCase()}
              </Button>
            )}
            {boss && (
              <Button variant="outline" onClick={() => setDialog({ kind: "month" })}>
                <Plus />
                Начать с пустого
              </Button>
            )}
          </div>
        </div>
      ) : (
        <>
          {row.note && <p className="text-sm whitespace-pre-line">{row.note}</p>}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Оклад" value={formatMoney(row.base_salary)} />
            {/* Месяц не начался — показываем, сколько можно получить, а не ноль. */}
            <StatTile
              label={future ? "Премия" : `Премия из ${formatMoney(sum.possible)}`}
              loading={facts.isLoading}
              value={future ? `до ${formatMoney(sum.possible)}` : formatMoney(earned)}
            />
            <StatTile
              label={closed || future ? "Итого" : "Итого сейчас"}
              loading={facts.isLoading}
              value={
                future
                  ? `до ${formatMoney(row.base_salary + sum.possible)}`
                  : formatMoney(row.base_salary + earned)
              }
            />
            <StatTile
              label={
                progress.state === "current"
                  ? "До конца месяца"
                  : future
                    ? "Целей на месяц"
                    : "Выполнено целей"
              }
              value={
                progress.state === "current"
                  ? `${progress.daysLeft} ${plural(progress.daysLeft, ["день", "дня", "дней"])}`
                  : future
                    ? sum.goalsTotal
                    : `${sum.goalsDone} из ${sum.goalsTotal}`
              }
            />
          </div>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-auto text-lg font-semibold">
                Цели{" "}
                {!future && sum.goalsTotal > 0 && !facts.isLoading && (
                  <span className="text-sm font-normal text-muted-foreground">
                    выполнено {sum.goalsDone} из {sum.goalsTotal}
                  </span>
                )}
              </h2>
              <SegmentedControl
                aria-label="Вид целей"
                iconOnly
                value={view}
                onChange={setMode}
                options={[
                  { value: "cards", label: "Карточки", icon: LayoutTemplate },
                  { value: "table", label: "Таблица", icon: List },
                ]}
              />
              {canPlan && (
                <Button variant="outline" onClick={() => setDialog({ kind: "goal", goal: null })}>
                  <Plus />
                  Цель
                </Button>
              )}
            </div>
            {goals.length === 0 ? (
              <p className="rounded-lg border bg-background p-6 text-center text-sm text-muted-foreground">
                {planQuery.isLoading ? "Загружаем цели…" : "Целей на месяц пока нет"}
              </p>
            ) : view === "table" ? (
              <GoalTable {...viewProps} />
            ) : (
              <GoalCards {...viewProps} />
            )}
          </section>

          <TaskList
            key={month}
            tasks={tasks}
            goals={goals}
            today={today}
            canEdit={!closed}
            canDelete={(t) => canPlan || t.bonus === 0}
            onAdd={() => setDialog({ kind: "task", task: null })}
            onEdit={(task) => setDialog({ kind: "task", task })}
            onDelete={(t) => void removeTask(t)}
          />
        </>
      )}

      {planRows.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">План по месяцам</h2>
          <PlanTable
            months={planMonths}
            rows={planRows}
            prev={prev}
            factText={(g) => {
              const value = g.month === month && !future ? states.get(g.id)?.value : g.closed_value;
              return value === null || value === undefined ? null : formatValue(value, g.unit);
            }}
            marks={planMonths.map((m) => {
              const meta = metaOf(m);
              return !meta ? "не заведён" : meta.preliminary ? "предварительно" : null;
            })}
            salaries={planMonths.map((m) => metaOf(m)?.base_salary ?? null)}
            onOpen={setPicked}
            canEdit={(m) => {
              const s = metaOf(m)?.status;
              return s === "draft" || (boss && s === "approved");
            }}
            onEdit={(goal) => setDialog({ kind: "goal", goal })}
          />
        </section>
      )}

      {row && <History key={`log-${month}`} month={month} />}

      {dialog?.kind === "month" && (
        <MonthDialog month={month} row={row} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "goal" && (
        <GoalDialog
          month={dialog.goal?.month ?? month}
          goal={dialog.goal}
          studios={clubs}
          nextOrder={Math.max(0, ...goals.map((g) => g.sort_order)) + 1}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "fact" && (
        <FactDialog
          goal={dialog.goal}
          future={future}
          prevTitle={prevOf.get(dialog.goal.id) ? null : monthTitle(prevMonth)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "task" && (
        <TaskDialog
          month={month}
          task={dialog.task}
          goals={goals}
          canSetBonus={canPlan}
          nextOrder={Math.max(0, ...tasks.map((t) => t.sort_order)) + 1}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

/** «История»: кто и что менял в месяце; грузится, когда раскрыли. */
function History({ month }: { month: string }) {
  const [open, setOpen] = useState(false);
  const { data, isLoading } = useQuery({ ...managerLogQuery(month), enabled: open });
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <Button variant="ghost" size="sm">
          <ChevronDown className={open ? "rotate-180" : undefined} />
          История изменений
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="mt-2 divide-y rounded-lg border bg-background text-sm">
          {(data ?? []).map((r) => (
            <li key={r.id} className="px-3 py-2">
              <span className="block text-xs text-muted-foreground">
                {new Date(r.at).toLocaleString("ru-RU", {
                  day: "2-digit",
                  month: "2-digit",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                {r.by_name ? ` · ${r.by_name}` : ""}
              </span>
              {logText(r)}
            </li>
          ))}
          {!data?.length && (
            <li className="px-3 py-4 text-center text-muted-foreground">
              {isLoading ? "Загружаем…" : "Изменений пока нет"}
            </li>
          )}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
