import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusChip } from "@/components/ui/status-chip";
import { formatDate, formatMoney } from "@/lib/format";
import { invalidateManager, saveTask } from "@/lib/manager/data";
import {
  TASK_STATUS_LABEL,
  isTaskLate,
  ownersOf,
  type ManagerGoal,
  type ManagerTask,
  type TaskStatus,
} from "@/lib/manager/logic";
import { cn } from "@/lib/utils";

const ALL = "all";
type Filter = "all" | "open" | "done";

/** Задачи месяца: кто, срок, статус прямо в строке, результат. */
export function TaskList({
  tasks,
  goals,
  today,
  canEdit,
  canDelete,
  onAdd,
  onEdit,
  onDelete,
}: {
  tasks: ManagerTask[];
  goals: ManagerGoal[];
  today: string;
  canEdit: boolean;
  canDelete: (task: ManagerTask) => boolean;
  onAdd: () => void;
  onEdit: (task: ManagerTask) => void;
  onDelete: (task: ManagerTask) => void;
}) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [owner, setOwner] = useState(ALL);
  const [busy, setBusy] = useState<string | null>(null);

  const people = [...new Set(tasks.flatMap(ownersOf))].sort((a, b) => a.localeCompare(b, "ru"));
  const person = people.includes(owner) ? owner : ALL;
  const rows = tasks.filter(
    (t) =>
      (filter === "all" || (filter === "done") === (t.status === "done")) &&
      (person === ALL || ownersOf(t).includes(person)),
  );
  const done = tasks.filter((t) => t.status === "done").length;

  const setStatus = async (task: ManagerTask, status: TaskStatus) => {
    setBusy(task.id);
    try {
      await saveTask(task.id, task.month, { status });
      await invalidateManager(qc);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold">
          Задачи{" "}
          {tasks.length > 0 && (
            <span className="text-sm font-normal text-muted-foreground">
              выполнено {done} из {tasks.length}
            </span>
          )}
        </h2>
        {people.length > 1 && (
          <Select value={person} onValueChange={setOwner}>
            <SelectTrigger className="w-40" aria-label="Ответственный">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Все люди</SelectItem>
              {people.map((p) => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {tasks.length > 0 && (
          <SegmentedControl
            aria-label="Какие задачи показать"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "Все" },
              { value: "open", label: "Открытые" },
              { value: "done", label: "Готовые" },
            ]}
          />
        )}
        {canEdit && (
          <Button variant="outline" onClick={onAdd}>
            <Plus />
            Задача
          </Button>
        )}
      </div>
      <ul className="divide-y rounded-lg border bg-background">
        {rows.map((t) => {
          const goal = goals.find((g) => g.id === t.goal_id);
          return (
            <li key={t.id} className="flex flex-wrap items-start gap-x-3 gap-y-2 p-3">
              <div className="min-w-0 flex-1 basis-64">
                <p
                  className={cn(
                    "text-sm font-medium",
                    t.status === "done" && "text-muted-foreground line-through",
                  )}
                >
                  {t.title}
                </p>
                <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  {t.owners && <span>{t.owners}</span>}
                  {t.due_on && <span>до {formatDate(t.due_on)}</span>}
                  {goal && <span>Цель: {goal.title}</span>}
                  {isTaskLate(t, today) && (
                    <StatusChip tone="negative" size="sm">
                      Просрочена
                    </StatusChip>
                  )}
                  {t.bonus > 0 && (
                    <StatusChip tone={t.status === "done" ? "positive" : "neutral"} size="sm">
                      {t.status === "done" ? "Премия +" : "Можно получить "}
                      {formatMoney(t.bonus)}
                    </StatusChip>
                  )}
                </p>
                {t.details && (
                  <p className="mt-1 text-sm whitespace-pre-line text-muted-foreground">
                    {t.details}
                  </p>
                )}
                {t.result && (
                  <p className="mt-1 text-sm whitespace-pre-line">Результат: {t.result}</p>
                )}
              </div>
              {canEdit ? (
                <div className="flex items-center gap-1 max-sm:w-full">
                  <Select
                    value={t.status}
                    disabled={busy === t.id}
                    onValueChange={(v) => void setStatus(t, v as TaskStatus)}
                  >
                    <SelectTrigger className="w-36 max-sm:flex-1" aria-label={`Статус: ${t.title}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(TASK_STATUS_LABEL) as TaskStatus[]).map((s) => (
                        <SelectItem key={s} value={s}>
                          {TASK_STATUS_LABEL[s]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Изменить задачу «${t.title}»`}
                    title="Изменить"
                    onClick={() => onEdit(t)}
                  >
                    <Pencil />
                  </Button>
                  {canDelete(t) && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Удалить задачу «${t.title}»`}
                      title="Удалить"
                      onClick={() => onDelete(t)}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </div>
              ) : (
                <StatusChip tone={t.status === "done" ? "positive" : "neutral"}>
                  {TASK_STATUS_LABEL[t.status]}
                </StatusChip>
              )}
            </li>
          );
        })}
        {rows.length === 0 && (
          <li className="p-6 text-center text-sm text-muted-foreground">
            {tasks.length ? "Таких задач нет" : "Задач на месяц пока нет"}
          </li>
        )}
      </ul>
    </section>
  );
}
