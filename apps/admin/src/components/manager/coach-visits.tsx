import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { useConfirm } from "@/components/confirm-dialog";
import { StaffOption } from "@/components/employee-photo";
import type { BoardExtraProps } from "@/components/manager/board";
import { Choice, FormDialog, text, useSave } from "@/components/manager/forms";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusChip } from "@/components/ui/status-chip";
import { Textarea } from "@/components/ui/textarea";
import type { Studio } from "@/hooks/use-studios";
import { formatDate, todayISO } from "@/lib/format";
import {
  CHECKLIST,
  MARK_LABEL,
  repeatedIssues,
  visitScore,
  type CoachVisit,
  type Mark,
  type Marks,
} from "@/lib/manager/coach";
import {
  coachTrainersQuery,
  coachVisitsQuery,
  deleteRecord,
  saveVisit,
} from "@/lib/manager/coach-data";
import { monthOf } from "@/lib/manager/logic";

const NONE = "none";
const ALL = "all";
const MARKS: { value: Mark | typeof NONE; label: string }[] = [
  { value: "yes", label: MARK_LABEL.yes },
  { value: "partly", label: MARK_LABEL.partly },
  { value: "no", label: MARK_LABEL.no },
  { value: NONE, label: "—" },
];

/** Журнал посещений занятий: чек-лист, что хорошо, что исправить. */
export function CoachVisits({ month, row, clubs }: BoardExtraProps) {
  const { data: visits = [], isLoading } = useQuery(coachVisitsQuery);
  const [trainer, setTrainer] = useState(ALL);
  const [dialog, setDialog] = useState<{ visit: CoachVisit | null } | null>(null);
  const { confirm, confirmDialog } = useConfirm();
  const { run } = useSave(() => {});

  const people = new Map<string, string>();
  for (const v of visits) if (v.trainer_id) people.set(v.trainer_id, v.trainer_name ?? "—");
  const picked = people.has(trainer) ? trainer : ALL;
  const shown = visits.filter((v) => picked === ALL || v.trainer_id === picked);
  const inMonth = visits.filter((v) => monthOf(v.visited_on) === month).length;
  const repeated = picked === ALL ? [] : repeatedIssues(visits, picked);

  const remove = async (v: CoachVisit) => {
    const ok = await confirm({
      title: "Удалить посещение?",
      description: `${v.trainer_name ?? "Тренер"}, ${formatDate(v.visited_on)}`,
    });
    if (ok) await run(() => deleteRecord("coach_visits", v.id));
  };

  return (
    <section className="space-y-3">
      {confirmDialog}
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold">
          Посещения занятий{" "}
          <span className="text-sm font-normal text-muted-foreground">
            за месяц {inMonth}
            {row?.min_visits ? ` из ${row.min_visits}` : ""}
          </span>
        </h2>
        {people.size > 1 && (
          <Select value={picked} onValueChange={setTrainer}>
            <SelectTrigger className="w-52" aria-label="Тренер">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Все тренеры</SelectItem>
              {[...people]
                .sort(([, a], [, b]) => a.localeCompare(b, "ru"))
                .map(([id, name]) => (
                  <SelectItem key={id} value={id}>
                    {name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        )}
        <Button onClick={() => setDialog({ visit: null })}>
          <Plus />
          Посещение
        </Button>
      </div>
      {repeated.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5 text-sm">
          Повторяется:
          {repeated.map((r) => (
            <StatusChip key={r} tone="warning">
              {r}
            </StatusChip>
          ))}
        </p>
      )}
      <ul className="divide-y rounded-lg border bg-background">
        {isLoading && (
          <li className="space-y-2 p-3">
            <Skeleton className="h-5 w-52" />
            <Skeleton className="h-4 w-full" />
          </li>
        )}
        {shown.map((v) => (
          <VisitItem
            key={v.id}
            visit={v}
            club={clubs.find((c) => c.id === v.studio_id)?.name}
            onEdit={() => setDialog({ visit: v })}
            onDelete={() => void remove(v)}
          />
        ))}
        {!isLoading && shown.length === 0 && (
          <li className="p-6 text-center text-sm text-muted-foreground">
            Посещений пока нет. После занятия добавьте первое: чек-лист займёт пару минут.
          </li>
        )}
      </ul>
      {dialog && <VisitDialog visit={dialog.visit} clubs={clubs} onClose={() => setDialog(null)} />}
    </section>
  );
}

function VisitItem({
  visit,
  club,
  onEdit,
  onDelete,
}: {
  visit: CoachVisit;
  club?: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const score = visitScore(visit.marks);
  const name = visit.trainer_name ?? "Тренер удалён";
  return (
    <li className="flex items-start gap-3 p-3">
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="font-medium">{name}</span>
          <span className="text-muted-foreground">
            {[formatDate(visit.visited_on), visit.class_title, club].filter(Boolean).join(" · ")}
          </span>
          {score.total > 0 && (
            <StatusChip tone={score.issues.length ? "neutral" : "positive"} size="sm">
              {score.yes} из {score.total}
            </StatusChip>
          )}
        </p>
        {score.issues.length > 0 && (
          <p className="flex flex-wrap gap-1.5">
            {score.issues.map((i) => (
              <StatusChip key={i.key} tone={i.mark === "no" ? "negative" : "warning"} size="sm">
                {i.label}
                {i.mark === "partly" && " — частично"}
              </StatusChip>
            ))}
          </p>
        )}
        {visit.good && (
          <p className="text-sm whitespace-pre-line">
            <span className="text-muted-foreground">Хорошо: </span>
            {visit.good}
          </p>
        )}
        {visit.improve && (
          <p className="text-sm whitespace-pre-line">
            <span className="text-muted-foreground">Исправить: </span>
            {visit.improve}
          </p>
        )}
      </div>
      <div className="flex shrink-0">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Изменить посещение: ${name}, ${formatDate(visit.visited_on)}`}
          title="Изменить"
          onClick={onEdit}
        >
          <Pencil />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Удалить посещение: ${name}, ${formatDate(visit.visited_on)}`}
          title="Удалить"
          onClick={onDelete}
        >
          <Trash2 />
        </Button>
      </div>
    </li>
  );
}

function VisitDialog({
  visit,
  clubs,
  onClose,
}: {
  visit: CoachVisit | null;
  clubs: Studio[];
  onClose: () => void;
}) {
  const { data: allTrainers = [] } = useQuery(coachTrainersQuery);
  // Неактивного выбрать нельзя, но в прежней записи он остаётся подписан.
  const trainers = allTrainers.filter((t) => !t.deactivated_at || t.id === visit?.trainer_id);
  const [day, setDay] = useState(visit?.visited_on ?? todayISO());
  const [trainer, setTrainer] = useState(visit?.trainer_id ?? "");
  const [studio, setStudio] = useState(visit?.studio_id ?? NONE);
  const [title, setTitle] = useState(visit?.class_title ?? "");
  const [marks, setMarks] = useState<Marks>(visit?.marks ?? {});
  const [good, setGood] = useState(visit?.good ?? "");
  const [improve, setImprove] = useState(visit?.improve ?? "");
  const { saving, run } = useSave(onClose);

  const submit = () => {
    if (!trainer) return void toast.error("Выберите тренера");
    if (!day) return void toast.error("Укажите дату");
    void run(() =>
      saveVisit(visit?.id ?? null, {
        visited_on: day,
        trainer_id: trainer,
        studio_id: studio === NONE ? null : studio,
        class_title: text(title),
        marks,
        good: text(good),
        improve: text(improve),
      }),
    );
  };

  return (
    <FormDialog
      title={visit ? "Посещение" : "Новое посещение"}
      saving={saving}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Тренер" required>
          <Select value={trainer} onValueChange={setTrainer}>
            <SelectTrigger>
              <SelectValue placeholder="Выберите" />
            </SelectTrigger>
            <SelectContent>
              {trainers.map((t) => (
                <SelectItem key={t.id} value={t.id} textValue={t.full_name}>
                  <StaffOption name={t.full_name} photo={t.photo_url} />
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Дата" required>
          <Input
            type="date"
            value={day}
            max={todayISO()}
            onChange={(e) => setDay(e.target.value)}
          />
        </FormField>
        <FormField label="Занятие">
          <Input
            value={title}
            maxLength={200}
            placeholder="Stretching, 19:00"
            onChange={(e) => setTitle(e.target.value)}
          />
        </FormField>
        <FormField label="Клуб">
          <Choice
            value={studio}
            onChange={setStudio}
            options={[
              { value: NONE, label: "Не указан" },
              ...clubs.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
        </FormField>
      </div>
      <div className="space-y-2">
        {CHECKLIST.map((c) => (
          <div key={c.key} className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm">{c.label}</span>
            <SegmentedControl
              aria-label={c.label}
              value={marks[c.key] ?? NONE}
              onChange={(v) =>
                setMarks((cur) => {
                  const next = { ...cur };
                  if (v === NONE) delete next[c.key];
                  else next[c.key] = v as Mark;
                  return next;
                })
              }
              options={MARKS}
            />
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          «—» — не было: например, на занятии не было новеньких.
        </p>
      </div>
      <FormField label="Что хорошо">
        <Textarea
          rows={3}
          maxLength={4000}
          value={good}
          onChange={(e) => setGood(e.target.value)}
        />
      </FormField>
      <FormField label="Что исправить" tip="Одно-два задания, которые проверите в следующий раз.">
        <Textarea
          rows={3}
          maxLength={4000}
          value={improve}
          onChange={(e) => setImprove(e.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}
