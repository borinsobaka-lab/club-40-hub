import { GripVertical, Pencil, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { FieldHint } from "@/components/ui/field-hint";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusChip } from "@/components/ui/status-chip";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useDragRow } from "@/hooks/use-drag-row";
import { formatMoney } from "@/lib/format";
import {
  formatValue,
  metricOf,
  monthTitle,
  targetText,
  type GoalState,
  type ManagerGoal,
  type PlanRow,
} from "@/lib/manager/logic";
import { cn } from "@/lib/utils";

/** Цели месяца «Руководителя клуба»: карточки, таблица и план по месяцам. */

export type GoalActions = {
  /** Правка плана и премии; нет — только факт. */
  onEdit?: (goal: ManagerGoal) => void;
  onDelete?: (goal: ManagerGoal) => void;
  /** Внести число или поправить факт; нет — месяц закрыт. */
  onFact?: (goal: ManagerGoal) => void;
  onMove?: (source: string, target: string, after: boolean) => void;
};

type ViewProps = GoalActions & {
  goals: ManagerGoal[];
  states: Map<string, GoalState>;
  loading: boolean;
  /** Месяц закрыт: «Не выполнено» вместо «Можно получить». */
  closed: boolean;
  /** Месяц ещё не начался. */
  future: boolean;
};

/** Премия одной строкой: получена, можно получить, не получена. */
function BonusChip({
  goal,
  state,
  closed,
}: {
  goal: ManagerGoal;
  state?: GoalState;
  closed: boolean;
}) {
  const sum = formatMoney(goal.bonus);
  if (state?.done)
    return (
      <StatusChip tone="positive">{goal.bonus > 0 ? `Премия +${sum}` : "Выполнено"}</StatusChip>
    );
  if (closed) return <StatusChip tone="negative">Не выполнено</StatusChip>;
  return (
    <StatusChip tone="neutral">
      {goal.bonus > 0 ? `Можно получить ${sum}` : "Пока не выполнено"}
    </StatusChip>
  );
}

function RowActions({
  goal,
  onEdit,
  onDelete,
}: { goal: ManagerGoal } & Pick<GoalActions, "onEdit" | "onDelete">) {
  if (!onEdit && !onDelete) return null;
  return (
    <div className="flex shrink-0 items-center">
      {onEdit && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Изменить цель «${goal.title}»`}
          title="Изменить"
          onClick={() => onEdit(goal)}
        >
          <Pencil />
        </Button>
      )}
      {onDelete && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Удалить цель «${goal.title}»`}
          title="Удалить"
          onClick={() => onDelete(goal)}
        >
          <Trash2 />
        </Button>
      )}
    </div>
  );
}

function FactButton({ goal, onFact }: { goal: ManagerGoal } & Pick<GoalActions, "onFact">) {
  if (!onFact) return null;
  const def = metricOf(goal.metric);
  const label =
    def?.input && !goal.input_value
      ? "Внести заявки"
      : !def && goal.manual_value === null
        ? "Внести факт"
        : "Уточнить факт";
  return (
    <Button variant="outline" size="xs" onClick={() => onFact(goal)}>
      {label}
    </Button>
  );
}

function Value({
  goal,
  state,
  loading,
  className,
}: {
  goal: ManagerGoal;
  state?: GoalState;
  loading: boolean;
  className?: string;
}) {
  if (loading && goal.metric && goal.manual_value === null)
    return <Skeleton className="h-7 w-20" />;
  const value = state?.value ?? null;
  return (
    <span className={cn("tabular-nums", className)}>
      {value === null ? "—" : formatValue(value, goal.unit)}
    </span>
  );
}

/** Сколько осталось до плана и из чего сложился факт. */
function noteOf(state: GoalState | undefined, future: boolean, loading: boolean) {
  if (future) return "Начнём считать 1-го числа";
  if (loading) return "Считаем…";
  if (!state || state.value === null) return state?.detail ?? "Факта пока нет";
  return [state.left, state.detail].filter(Boolean).join(" · ");
}

export function GoalCards({ goals, states, loading, closed, future, ...actions }: ViewProps) {
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {goals.map((goal) => {
        const state = states.get(goal.id);
        const hint = metricOf(goal.metric)?.hint;
        return (
          <article
            key={goal.id}
            className={cn(
              "flex min-w-0 flex-col gap-3 rounded-lg border bg-background p-4",
              goal.hidden && "opacity-60",
            )}
          >
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <h3 className="flex items-center gap-1 text-sm font-semibold">
                  <span className="min-w-0">{goal.title}</span>
                  {hint && <FieldHint>{hint}</FieldHint>}
                </h3>
                {(goal.owners || goal.hidden) && (
                  <p className="text-xs text-muted-foreground">
                    {[goal.hidden && "Скрыта", goal.owners].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
              <RowActions goal={goal} onEdit={actions.onEdit} onDelete={actions.onDelete} />
            </div>
            <div className="space-y-2">
              {/* До начала месяца факта нет — крупно показываем план. */}
              {future ? (
                <p className="text-2xl font-semibold tabular-nums">{targetText(goal)}</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <Value
                      goal={goal}
                      state={state}
                      loading={loading}
                      className="text-2xl font-semibold"
                    />
                    <span className="text-sm text-muted-foreground">план — {targetText(goal)}</span>
                  </div>
                  <div
                    className="h-1.5 overflow-hidden rounded-full bg-muted"
                    role="progressbar"
                    aria-label={goal.title}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(state?.progress ?? 0)}
                  >
                    <div
                      className={cn(
                        "h-full rounded-full",
                        state?.reached ? "bg-emerald-600" : "bg-primary",
                      )}
                      style={{ width: `${state?.progress ?? 0}%` }}
                    />
                  </div>
                </>
              )}
              <p className="text-xs text-muted-foreground">{noteOf(state, future, loading)}</p>
              {state?.corrected && (
                <p className="text-xs text-muted-foreground">
                  Факт поправлен вручную: {goal.manual_note}
                </p>
              )}
              {goal.condition && (
                <p className="text-xs text-muted-foreground">
                  Условие: {goal.condition}
                  {!future && (goal.condition_met ? " (отмечено)" : " (не отмечено)")}
                </p>
              )}
              {goal.details && (
                <p className="text-xs whitespace-pre-line text-muted-foreground">{goal.details}</p>
              )}
            </div>
            <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
              <BonusChip goal={goal} state={state} closed={closed} />
              {!future && <FactButton goal={goal} onFact={actions.onFact} />}
            </div>
          </article>
        );
      })}
    </div>
  );
}

function GoalRow({
  goal,
  state,
  loading,
  closed,
  future,
  onEdit,
  onDelete,
  onFact,
  onMove,
}: Omit<ViewProps, "goals" | "states"> & { goal: ManagerGoal; state?: GoalState }) {
  const { ref, handleRef, dragging, instruction } = useDragRow<
    HTMLTableRowElement,
    HTMLButtonElement
  >({
    id: goal.id,
    type: "manager-goal",
    disabled: !onMove,
    onDrop: (source, op) => onMove?.(source, goal.id, op === "reorder-after"),
  });
  return (
    <TableRow
      ref={ref}
      className={cn(
        (dragging || goal.hidden) && "opacity-60",
        instruction?.operation === "reorder-before" && "shadow-[inset_0_2px_0_0_var(--primary)]",
        instruction?.operation === "reorder-after" && "shadow-[inset_0_-2px_0_0_var(--primary)]",
      )}
    >
      <TableCell>
        <div className="flex items-start gap-1.5">
          {onMove && (
            <button
              ref={handleRef}
              type="button"
              aria-label="Перетащить цель"
              title="Перетащить"
              className="mt-0.5 cursor-grab text-muted-foreground max-sm:hidden"
            >
              <GripVertical className="size-4" />
            </button>
          )}
          <div>
            <div className="font-medium">{goal.title}</div>
            {goal.owners && <div className="text-xs text-muted-foreground">{goal.owners}</div>}
          </div>
        </div>
      </TableCell>
      <TableCell>{targetText(goal)}</TableCell>
      <TableCell>
        <Value goal={goal} state={state} loading={loading} className="font-semibold" />
      </TableCell>
      <TableCell className="text-muted-foreground">
        {noteOf(state, future, loading) || "—"}
      </TableCell>
      <TableCell>
        <BonusChip goal={goal} state={state} closed={closed} />
      </TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-1">
          {!future && <FactButton goal={goal} onFact={onFact} />}
          <RowActions goal={goal} onEdit={onEdit} onDelete={onDelete} />
        </div>
      </TableCell>
    </TableRow>
  );
}

export function GoalTable({ goals, states, ...rest }: ViewProps) {
  return (
    <div className="overflow-hidden rounded-lg border bg-background">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Цель</TableHead>
            <TableHead>План</TableHead>
            <TableHead>Факт</TableHead>
            <TableHead>Осталось</TableHead>
            <TableHead>Премия</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {goals.map((g) => (
            <GoalRow key={g.id} goal={g} state={states.get(g.id)} {...rest} />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

const linkButton =
  "rounded focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/** План по месяцам: цель × месяц; нажатие на план открывает цель. */
export function PlanTable({
  months,
  rows,
  marks,
  salaries,
  onOpen,
  canEdit,
  onEdit,
}: {
  months: string[];
  rows: PlanRow[];
  /** «предварительно» под названием месяца. */
  marks: (string | null)[];
  /** Оклад месяца; null — месяца нет. */
  salaries: (number | null)[];
  onOpen: (month: string) => void;
  canEdit: (month: string) => boolean;
  onEdit: (goal: ManagerGoal) => void;
}) {
  const bonus = months.map((_, i) => rows.reduce((s, r) => s + (r.cells[i]?.bonus ?? 0), 0));
  return (
    <div className="overflow-x-auto rounded-lg border bg-background">
      <Table mobileCards={false}>
        <TableHeader>
          <TableRow>
            <TableHead className="min-w-44">Цель</TableHead>
            {months.map((m, i) => (
              <TableHead key={m} className="min-w-32 py-2 text-right">
                <button
                  type="button"
                  className={cn(linkButton, "text-link hover:text-link-hover")}
                  onClick={() => onOpen(m)}
                >
                  {monthTitle(m)}
                </button>
                {marks[i] && (
                  <span className="block text-xs font-normal text-muted-foreground">
                    {marks[i]}
                  </span>
                )}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.title}>
              <TableCell className="font-medium">
                {r.title}
                {r.owners && (
                  <span className="block text-xs font-normal text-muted-foreground">
                    {r.owners}
                  </span>
                )}
              </TableCell>
              {r.cells.map((g, i) => (
                <TableCell key={months[i]} className="text-right tabular-nums">
                  {!g ? (
                    "—"
                  ) : canEdit(g.month) ? (
                    <button
                      type="button"
                      title="Изменить план"
                      className={cn(linkButton, "underline decoration-dotted underline-offset-4")}
                      onClick={() => onEdit(g)}
                    >
                      {targetText(g)}
                    </button>
                  ) : (
                    targetText(g)
                  )}
                </TableCell>
              ))}
            </TableRow>
          ))}
          <TableRow>
            <TableCell className="font-medium">Премия за все цели</TableCell>
            {bonus.map((b, i) => (
              <TableCell key={months[i]} className="text-right tabular-nums">
                {salaries[i] === null ? "—" : `до ${formatMoney(b)}`}
              </TableCell>
            ))}
          </TableRow>
          <TableRow>
            <TableCell className="font-medium">Оклад и премия</TableCell>
            {bonus.map((b, i) => {
              const salary = salaries[i];
              return (
                <TableCell key={months[i]} className="text-right font-semibold tabular-nums">
                  {salary === null ? "—" : `до ${formatMoney(b + salary)}`}
                </TableCell>
              );
            })}
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
}
