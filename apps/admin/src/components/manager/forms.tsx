import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogForm,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormField, SwitchRow } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StaffOption } from "@/components/employee-photo";
import { Textarea } from "@/components/ui/textarea";
import type { Studio } from "@/hooks/use-studios";
import {
  createMonth,
  invalidateManager,
  payeesQuery,
  portalPeopleQuery,
  saveBoardPerson,
  saveGoal,
  saveMonth,
  saveTask,
  useBoardPeople,
} from "@/lib/manager/data";
import { BOARDS } from "@/lib/manager/boards";
import {
  METRICS,
  METRIC_KEYS,
  TASK_STATUS_LABEL,
  metricOf,
  monthRange,
  monthTitle,
  sourceText,
  targetText,
  type BoardKey,
  type GoalDirection,
  type GoalUnit,
  type ManagerGoal,
  type ManagerMonth,
  type ManagerTask,
  type TaskStatus,
} from "@/lib/manager/logic";

/** Окна разделов «Настя» и «Лиза»: месяц, цель, факт цели, задача. */

const NONE = "none";

/** Число из поля; пусто — null, не число — undefined. */
export const parse = (raw: string): number | null | undefined => {
  const value = raw.replace(/\s/g, "").replace(",", ".");
  if (!value) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};
export const show = (n: number | null | undefined) =>
  n === null || n === undefined ? "" : String(n);
export const text = (raw: string) => raw.trim() || null;

export function useSave(onDone: () => void) {
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const run = async (action: () => Promise<unknown>) => {
    setSaving(true);
    try {
      await action();
      await invalidateManager(qc);
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return { saving, run };
}

export function FormDialog({
  title,
  description,
  saving,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  saving: boolean;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className={description ? undefined : "sr-only"}>
            {description ?? title}
          </DialogDescription>
        </DialogHeader>
        <DialogForm onSubmit={onSubmit}>
          <DialogBody>
            <div className="space-y-4">{children}</div>
          </DialogBody>
          <DialogFooter>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="animate-spin" />}
              Сохранить
            </Button>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
}

export function Choice<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Новый месяц или его настройки: оклад, кому премия, обязательный минимум,
 * пометки — и чей это раздел (один на все месяцы).
 */
export function MonthDialog({
  board,
  month,
  row,
  onClose,
}: {
  board: BoardKey;
  month: string;
  row: ManagerMonth | null;
  onClose: () => void;
}) {
  const { data: payees = [] } = useQuery(payeesQuery);
  const { data: people = [] } = useQuery(portalPeopleQuery);
  const current = useBoardPeople()[board]?.userId ?? NONE;
  // Пока не меняли — тот, кто выбран сейчас (данные могут прийти позже окна).
  const [picked, setPicked] = useState<string | null>(null);
  const person = picked ?? current;
  const [salary, setSalary] = useState(show(row?.base_salary || null));
  const [payee, setPayee] = useState(row?.payee_id ?? NONE);
  const [preliminary, setPreliminary] = useState(row?.preliminary ?? true);
  const [trial, setTrial] = useState(row?.trial ?? false);
  const [note, setNote] = useState(row?.note ?? "");
  const [visits, setVisits] = useState(show(row?.min_visits));
  const [meetings, setMeetings] = useState(show(row?.min_meetings));
  const { saving, run } = useSave(onClose);

  const submit = () => {
    const base = parse(salary);
    const minVisits = parse(visits);
    const minMeetings = parse(meetings);
    if (base === undefined || (base ?? 0) < 0) return void toast.error("Оклад — число");
    if ([minVisits, minMeetings].some((n) => n === undefined || (n !== null && n < 0)))
      return void toast.error("Минимум — число");
    void run(async () => {
      if (person !== current) await saveBoardPerson(board, person === NONE ? null : person);
      if (!row) await createMonth(board, month);
      await saveMonth(board, month, {
        base_salary: base ?? 0,
        payee_id: payee === NONE ? null : payee,
        preliminary,
        trial,
        note: text(note),
        min_visits: minVisits || null,
        min_meetings: minMeetings || null,
      });
    });
  };

  return (
    <FormDialog title={monthTitle(month)} saving={saving} onSubmit={submit} onClose={onClose}>
      <FormField
        label="Чей это раздел"
        tip="Пользователь портала. Его имя и аватарка стоят в боковом меню и в заголовке — сразу для всех месяцев."
      >
        <Select value={person} onValueChange={setPicked}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Не выбран — «{BOARDS[board].title}»</SelectItem>
            {people.map((p) => (
              <SelectItem key={p.user_id} value={p.user_id} textValue={p.full_name}>
                <StaffOption name={p.full_name} avatar={p.avatar_url} />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label="Кому начислить премию"
          tip="Сотрудник справочника: при закрытии месяца премия уйдёт надбавкой в его «Зарплаты»."
        >
          <Choice
            value={payee}
            onChange={setPayee}
            options={[
              { value: NONE, label: "Не выбран" },
<<<<<<< HEAD
              // Неактивного выбрать нельзя, но уже указанный остаётся подписан.
              ...people
                .filter((p) => !p.deactivated_at || p.id === row?.payee_id)
                .map((p) => ({ value: p.id, label: p.full_name })),
=======
              ...payees.map((p) => ({ value: p.id, label: p.full_name })),
>>>>>>> origin/main
            ]}
          />
        </FormField>
        <FormField
          label="Оклад, ₾"
          tip="Для итога на странице. Сам оклад платится как раньше: в «Зарплаты» отсюда уходит только премия."
        >
          <Input inputMode="decimal" value={salary} onChange={(e) => setSalary(e.target.value)} />
        </FormField>
      </div>
      {board === "coach" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label="Минимум посещений"
            tip="Обязательный минимум месяца — в оклад. Если он не сделан, премии за месяц нет. Считается по вкладке «Посещения»."
          >
            <Input inputMode="numeric" value={visits} onChange={(e) => setVisits(e.target.value)} />
          </FormField>
          <FormField label="Минимум встреч" tip="Встречи тренеров за месяц — вкладка «Встречи».">
            <Input
              inputMode="numeric"
              value={meetings}
              onChange={(e) => setMeetings(e.target.value)}
            />
          </FormField>
        </div>
      )}
      <SwitchRow
        title="Предварительный расчёт"
        hint="Планы ещё пересчитают: на странице будет пометка."
        checked={preliminary}
        onCheckedChange={setPreliminary}
      />
      <SwitchRow
        title="Пробный месяц"
        hint="Считаем как обычно, но премию в зарплату не отправляем."
        checked={trial}
        onCheckedChange={setTrial}
      />
      <FormField label="Пометка к месяцу">
        <Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </FormField>
    </FormDialog>
  );
}

const DIRECTIONS: { value: GoalDirection; label: string }[] = [
  { value: "gte", label: "Не меньше плана" },
  { value: "lte", label: "Не больше плана" },
];
const UNITS: { value: GoalUnit; label: string }[] = [
  { value: "num", label: "Число" },
  { value: "pct", label: "Проценты" },
  { value: "gel", label: "Лари" },
];

/** Цель: показатель, план, премия, условие. */
export function GoalDialog({
  board,
  month,
  goal,
  studios,
  nextOrder,
  onClose,
}: {
  board: BoardKey;
  month: string;
  goal: ManagerGoal | null;
  studios: Studio[];
  nextOrder: number;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(goal?.title ?? "");
  const [metric, setMetric] = useState(goal?.metric ?? NONE);
  const [studio, setStudio] = useState(goal?.studio_id ?? NONE);
  const [direction, setDirection] = useState<GoalDirection>(goal?.direction ?? "gte");
  const [unit, setUnit] = useState<GoalUnit>(goal?.unit ?? "num");
  const [target, setTarget] = useState(show(goal?.target));
  const [bonus, setBonus] = useState(show(goal?.bonus));
  const [owners, setOwners] = useState(goal?.owners ?? "");
  const [details, setDetails] = useState(goal?.details ?? "");
  const [instruction, setInstruction] = useState(goal?.instruction ?? "");
  const [condition, setCondition] = useState(goal?.condition ?? "");
  const [hidden, setHidden] = useState(goal?.hidden ?? false);
  const { saving, run } = useSave(onClose);
  const def = metricOf(metric);

  const pick = (key: string) => {
    const next = metricOf(key);
    if (next) {
      // Название, взятое у прежнего показателя, меняется вместе с ним.
      if (!title.trim() || title === def?.label) setTitle(next.label);
      setUnit(next.unit);
      setDirection(next.direction);
    }
    setMetric(key);
  };

  const submit = () => {
    const plan = parse(target);
    const sum = parse(bonus);
    if (!title.trim()) return void toast.error("Укажите название цели");
    if (plan === null || plan === undefined) return void toast.error("План — число");
    if (sum === undefined || (sum ?? 0) < 0) return void toast.error("Премия — число");
    void run(() =>
      saveGoal(
        goal?.id ?? null,
        { board, month },
        {
          title: title.trim(),
          metric: metric === NONE ? null : metric,
          studio_id: studio === NONE ? null : studio,
          direction,
          unit,
          target: plan,
          bonus: sum ?? 0,
          owners: text(owners),
          details: text(details),
          condition: text(condition),
          instruction: text(instruction),
          hidden,
          ...(goal ? {} : { sort_order: nextOrder }),
        },
      ),
    );
  };

  return (
    <FormDialog
      title={goal ? "Цель" : "Новая цель"}
      description={monthTitle(month)}
      saving={saving}
      onSubmit={submit}
      onClose={onClose}
    >
      <FormField
        label="Откуда берём факт"
        hint={def?.hint ?? "Факт вносится руками на карточке цели."}
      >
        <Choice
          value={metric}
          onChange={pick}
          options={[
            { value: NONE, label: "Вносим вручную" },
            ...(BOARDS[board].metrics ?? METRIC_KEYS).map((k) => ({
              value: k as string,
              label: METRICS[k].label,
            })),
          ]}
        />
      </FormField>
      <FormField label="Название" required>
        <Input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="План" required>
          <Input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
        </FormField>
        <FormField label="Премия, ₾" tip="Начисляется целиком, когда план выполнен.">
          <Input inputMode="decimal" value={bonus} onChange={(e) => setBonus(e.target.value)} />
        </FormField>
        <FormField label="Выполнено, если">
          <Choice value={direction} onChange={setDirection} options={DIRECTIONS} />
        </FormField>
        <FormField label="Считаем в">
          <Choice value={unit} onChange={setUnit} options={UNITS} />
        </FormField>
        <FormField label="Клуб">
          <Choice
            value={studio}
            onChange={setStudio}
            options={[
              { value: NONE, label: "Все клубы" },
              ...studios.map((s) => ({ value: s.id, label: s.name })),
            ]}
          />
        </FormField>
        <FormField label="Ответственные" tip="Имена через запятую.">
          <Input value={owners} maxLength={200} onChange={(e) => setOwners(e.target.value)} />
        </FormField>
      </div>
      <FormField
        label="Дополнительное условие"
        tip="Проверяется вручную: пока его не отметили на карточке, цель не выполнена."
      >
        <Input value={condition} maxLength={300} onChange={(e) => setCondition(e.target.value)} />
      </FormField>
      <FormField
        label="Инструкция"
        tip="Где и как смотреть показатель, что выгрузить и внести руками. Видна у цели по значку «i» рядом с «?»."
        hint={`Первой строкой само встанет: «${sourceText({ metric: def ? metric : null, condition: text(condition) })}»`}
      >
        <Textarea
          rows={4}
          maxLength={3000}
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
        />
      </FormField>
      <FormField label="Пояснение" tip="Короткая заметка: видна на карточке цели сразу.">
        <Textarea
          rows={3}
          maxLength={2000}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
        />
      </FormField>
      <SwitchRow
        title="Скрыть цель"
        hint="Не показывается в утверждённом месяце и не участвует в премии."
        checked={hidden}
        onCheckedChange={setHidden}
      />
    </FormDialog>
  );
}

/**
 * Факт цели: недостающее число, правка вручную, отметка условия — и прошлый
 * месяц, если у него нет такой же цели (иначе правят в нём).
 */
export function FactDialog({
  goal,
  future,
  prevTitle,
  onClose,
}: {
  goal: ManagerGoal;
  /** Месяц не начался: факта ещё нет, вносим только прошлый. */
  future: boolean;
  /** «Декабрь 2026»; null — прошлый месяц правят в нём самом. */
  prevTitle: string | null;
  onClose: () => void;
}) {
  const def = metricOf(goal.metric);
  const [input, setInput] = useState(show(goal.input_value));
  const [value, setValue] = useState(show(goal.manual_value));
  const [note, setNote] = useState(goal.manual_note ?? "");
  const [met, setMet] = useState(goal.condition_met);
  const [prevInput, setPrevInput] = useState(show(goal.prev_input));
  const [prevValue, setPrevValue] = useState(show(goal.prev_value));
  const { saving, run } = useSave(onClose);

  const submit = () => {
    const base = parse(input);
    const manual = parse(value);
    const prevBase = parse(prevInput);
    const prev = parse(prevValue);
    if (
      [base, manual, prevBase, prev].includes(undefined) ||
      (base ?? 0) < 0 ||
      (prevBase ?? 0) < 0
    )
      return void toast.error("Введите число");
    if (def && manual != null && !note.trim())
      return void toast.error("Напишите, почему факт отличается от портала");
    void run(() =>
      saveGoal(goal.id, goal, {
        input_value: base,
        manual_value: manual,
        manual_note: text(note),
        condition_met: met,
        prev_input: prevBase,
        prev_value: prev,
      }),
    );
  };

  return (
    <FormDialog
      title={goal.title}
      description={`План — ${targetText(goal)}`}
      saving={saving}
      onSubmit={submit}
      onClose={onClose}
    >
      {!future && def?.input && (
        <FormField label={def.input} hint="Этого числа нет в портале — возьмите его из CRM.">
          <Input inputMode="numeric" value={input} onChange={(e) => setInput(e.target.value)} />
        </FormField>
      )}
      {!future && (
        <>
          <FormField
            label={def ? "Поправить факт вручную" : "Факт"}
            hint={def ? "Пусто — берём расчёт портала." : undefined}
          >
            <Input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
          </FormField>
          <FormField label="Пояснение к факту">
            <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          </FormField>
        </>
      )}
      {prevTitle && def?.input && (
        <FormField label={`${prevTitle}: новых заявок`} hint="Долю посчитает портал.">
          <Input
            inputMode="numeric"
            value={prevInput}
            onChange={(e) => setPrevInput(e.target.value)}
          />
        </FormField>
      )}
      {prevTitle && (
        <FormField
          label={`${prevTitle}: значение вручную`}
          hint={def ? "Пусто — берём расчёт портала." : undefined}
        >
          <Input
            inputMode="decimal"
            value={prevValue}
            onChange={(e) => setPrevValue(e.target.value)}
          />
        </FormField>
      )}
      {!future && goal.condition && (
        <SwitchRow
          title="Условие выполнено"
          hint={goal.condition}
          checked={met}
          onCheckedChange={setMet}
        />
      )}
    </FormDialog>
  );
}

/** Задача месяца. */
export function TaskDialog({
  board,
  month,
  task,
  goals,
  canSetBonus,
  nextOrder,
  onClose,
}: {
  board: BoardKey;
  month: string;
  task: ManagerTask | null;
  goals: ManagerGoal[];
  canSetBonus: boolean;
  nextOrder: number;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [details, setDetails] = useState(task?.details ?? "");
  const [owners, setOwners] = useState(task?.owners ?? "");
  const [due, setDue] = useState(task ? (task.due_on ?? "") : monthRange(month).to);
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? "todo");
  const [result, setResult] = useState(task?.result ?? "");
  const [goalId, setGoalId] = useState(task?.goal_id ?? NONE);
  const [bonus, setBonus] = useState(show(task?.bonus || null));
  const { saving, run } = useSave(onClose);

  const submit = () => {
    const sum = parse(bonus);
    if (!title.trim()) return void toast.error("Укажите задачу");
    if (sum === undefined || (sum ?? 0) < 0) return void toast.error("Премия — число");
    void run(() =>
      saveTask(
        task?.id ?? null,
        { board, month },
        {
          title: title.trim(),
          details: text(details),
          owners: text(owners),
          due_on: due || null,
          status,
          result: text(result),
          goal_id: goalId === NONE ? null : goalId,
          bonus: sum ?? 0,
          ...(task ? {} : { sort_order: nextOrder }),
        },
      ),
    );
  };

  return (
    <FormDialog
      title={task ? "Задача" : "Новая задача"}
      description={monthTitle(month)}
      saving={saving}
      onSubmit={submit}
      onClose={onClose}
    >
      <FormField label="Задача" required>
        <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Ответственные" tip="Имена через запятую.">
          <Input value={owners} maxLength={200} onChange={(e) => setOwners(e.target.value)} />
        </FormField>
        <FormField label="Срок">
          <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </FormField>
        <FormField label="Статус">
          <Choice
            value={status}
            onChange={setStatus}
            options={(Object.keys(TASK_STATUS_LABEL) as TaskStatus[]).map((s) => ({
              value: s,
              label: TASK_STATUS_LABEL[s],
            }))}
          />
        </FormField>
        <FormField label="К какой цели">
          <Choice
            value={goalId}
            onChange={setGoalId}
            options={[
              { value: NONE, label: "Без цели" },
              ...goals.map((g) => ({ value: g.id, label: g.title })),
            ]}
          />
        </FormField>
      </div>
      <FormField label="Что сделать">
        <Textarea
          rows={3}
          maxLength={2000}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
        />
      </FormField>
      <FormField label="Результат">
        <Textarea
          rows={2}
          maxLength={2000}
          value={result}
          onChange={(e) => setResult(e.target.value)}
        />
      </FormField>
      {canSetBonus && (
        <FormField label="Премия за задачу, ₾" optional>
          <Input inputMode="decimal" value={bonus} onChange={(e) => setBonus(e.target.value)} />
        </FormField>
      )}
    </FormDialog>
  );
}
