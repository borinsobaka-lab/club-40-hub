import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  Pencil,
  Plus,
  Settings2,
  Tag,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { useConfirm } from "@/components/confirm-dialog";
import { FormattedTextarea } from "@/components/formatted-textarea";
import { EmployeePhoto } from "@/components/employee-photo";
import { StudioSelect } from "@/components/studio-label";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { FormField, InfoNote, SwitchRow } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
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
import { useStaffProfile } from "@/hooks/use-staff-profile";
import { supabase } from "@/integrations/supabase/client";
import { FormattedText } from "@/lib/formatted-text";
import { cn } from "@/lib/utils";
import {
  WorkdayTagChips,
  WorkdayTagsField,
  WorkdayTagsManager,
} from "@/components/workday/workday-tags";
import {
  WORKDAY_KEY,
  useWorkdayAccess,
  useWorkdayAdmins,
  useWorkdayGroups,
  useWorkdayTags,
} from "@/lib/workday/data";
import {
  formatCheckedAt,
  formatDueTime,
  formatTimeRange,
  moveId,
  timeInputValue,
  timeRangeProblem,
  workdayErrorText,
  type WorkdayData,
  type WorkdayGroup,
  type WorkdayRow,
  type WorkdaySection,
} from "@/lib/workday/logic";

const TIPS = {
  start: "С какого времени делать.",
  time: "До какого времени сделать. Осталось меньше 15 минут, а отметки нет, — пункт оранжевый; время вышло — красный, и кнопка «Рабочий день» тоже.",
  tags: "К чему относится пункт. По тегам в «Руководителю» видно, что администраторы упускают чаще.",
  result:
    "Пункт не отметить, пока сотрудник не впишет результат: сколько продаж, что ответили клиенту, что закончилось.",
  resultHint: "Подпись над полем, которую увидит администратор.",
  visible:
    "Выключено — «Рабочий день» видит только руководство. Включено — видят и отмечают все сотрудники клуба. Анализ в «Руководителю» считается с первого дня, когда раздел открыли.",
  details:
    "Подробная инструкция к пункту: жирный текст, курсив, заголовки, списки и ссылки на документы.",
  expanded:
    "Включено — описание видно у пункта сразу. Выключено — свёрнуто, сотрудник раскрывает его стрелкой.",
};

/** «Скоро истечёт срок» — оранжевый (решение владельца 2026-12-28). */
const SOON_CHIP = "bg-orange-100 text-orange-700";

type DialogState =
  | { kind: "item"; item: WorkdayRow | null; sectionId: string }
  | { kind: "section"; section: WorkdaySection | null }
  | { kind: "copy" }
  | { kind: "tags" }
  | null;

/**
 * Панель «Рабочий день» (окно по центру): блоки дня, пункты с ориентировочным
 * временем, тегами и отметками за сегодня; где нужен результат — его вписывают
 * при отметке. Отмечает любой, кому открыт раздел, отметку видят все; блоки,
 * пункты, теги и доступ сотрудников — по «Настроить» (useWorkdayAccess).
 */
export function WorkdayPanel({ studios, studio }: { studios: Studio[]; studio: Studio }) {
  const queryClient = useQueryClient();
  const { data: me } = useStaffProfile();
  const { query, now, groups, summary } = useWorkdayGroups(studio.id);
  const { data: admins = [] } = useWorkdayAdmins(studio.id, now.day);
  const { data: tags = [] } = useWorkdayTags();
  const access = useWorkdayAccess();
  const canEdit = access.canManage(studio);
  const [editing, setEditing] = useState(false);
  const [dialog, setDialog] = useState<DialogState>(null);
  // Раскрыл / свернул сам сотрудник; без отметки — как задано у пункта
  // («Показывать описание сразу»).
  const [expanded, setExpanded] = useState<Map<string, boolean>>(new Map());
  // Пункт, у которого сейчас вписывают или правят результат.
  const [resultFor, setResultFor] = useState<string | null>(null);
  const { confirm, confirmDialog } = useConfirm();
  const key = [WORKDAY_KEY, studio.id, now.day];
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: [WORKDAY_KEY, studio.id] }),
      queryClient.invalidateQueries({ queryKey: [WORKDAY_KEY, "team"] }),
    ]);

  const today = new Date().toLocaleDateString("ru-RU", {
    timeZone: "Asia/Tbilisi",
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  // Отметка — сразу на экране, до ответа базы; ошибка — назад и тост.
  // Дубль (коллега отметил тот же пункт секундой раньше) — не ошибка.
  const toggle = async (row: WorkdayRow, checked: boolean, result: string | null = null) => {
    const prev = queryClient.getQueryData<WorkdayData>(key);
    queryClient.setQueryData<WorkdayData>(key, (d) =>
      d
        ? {
            ...d,
            checks: [
              ...d.checks.filter((c) => c.item_id !== row.id),
              ...(checked
                ? [
                    {
                      item_id: row.id,
                      day: now.day,
                      checked_by: me?.id ?? null,
                      checked_by_name: me?.fullName ?? null,
                      checked_at: new Date().toISOString(),
                      result,
                    },
                  ]
                : []),
            ],
          }
        : d,
    );
    const { error } = checked
      ? await supabase.from("workday_checks").insert({ item_id: row.id, result })
      : await supabase.from("workday_checks").delete().eq("item_id", row.id).eq("day", now.day);
    if (error && !(checked && error.code === "23505")) {
      queryClient.setQueryData(key, prev);
      toast.error(`Не удалось сохранить отметку: ${workdayErrorText(error.message)}`);
    }
    void refresh();
  };

  const onCheck = async (row: WorkdayRow, checked: boolean) => {
    if (checked && row.requires_result) {
      setResultFor(row.id);
      return;
    }
    setResultFor(null);
    if (
      !checked &&
      row.check?.result &&
      !(await confirm({
        title: "Снять отметку?",
        description: "Вписанный результат удалится вместе с ней.",
        confirmLabel: "Снять",
      }))
    )
      return;
    await toggle(row, checked);
  };

  const saveResult = async (row: WorkdayRow, result: string) => {
    if (!row.check) {
      setResultFor(null);
      await toggle(row, true, result);
      return;
    }
    const { error } = await supabase
      .from("workday_checks")
      .update({ result })
      .eq("item_id", row.id)
      .eq("day", now.day);
    if (error) toast.error(`Не удалось сохранить результат: ${workdayErrorText(error.message)}`);
    else setResultFor(null);
    void refresh();
  };

  const setVisible = async (visible: boolean) => {
    const { error } = await supabase.rpc("workday_set_visible", {
      p_studio: studio.id,
      p_visible: visible,
    });
    if (error) toast.error(`Не удалось изменить доступ: ${workdayErrorText(error.message)}`);
    else
      toast.success(
        visible ? "Рабочий день открыт сотрудникам клуба" : "Рабочий день видит только руководство",
      );
    void queryClient.invalidateQueries({ queryKey: [WORKDAY_KEY] });
  };

  const reorder = async (kind: "section" | "item", ids: string[] | null) => {
    if (!ids) return;
    const { error } = await supabase.rpc("workday_reorder", { p_kind: kind, p_ids: ids });
    if (error) toast.error(`Не удалось переставить: ${workdayErrorText(error.message)}`);
    void refresh();
  };

  const removeItem = async (row: WorkdayRow) => {
    if (!(await confirm({ title: "Удалить пункт?", description: row.title }))) return;
    const { error } = await supabase.from("workday_items").delete().eq("id", row.id);
    if (error) toast.error(`Не удалось удалить: ${workdayErrorText(error.message)}`);
    void refresh();
  };

  const removeSection = async (g: WorkdayGroup) => {
    const ok = await confirm({
      title: "Удалить блок?",
      description: g.rows.length
        ? `«${g.section.title}» и его пункты (${g.rows.length}) удалятся вместе с отметками.`
        : `«${g.section.title}»`,
    });
    if (!ok) return;
    const { error } = await supabase.from("workday_sections").delete().eq("id", g.section.id);
    if (error) toast.error(`Не удалось удалить: ${workdayErrorText(error.message)}`);
    void refresh();
  };

  const sectionIds = groups.map((g) => g.section.id);
  const percent = summary.total ? Math.round((summary.done / summary.total) * 100) : 0;

  return (
    <>
      {/* Отступ под кнопки — только у заголовка: полоса идёт во всю ширину. */}
      <DialogHeader className="space-y-3 pr-4 sm:pr-6">
        <div className={cn("space-y-1", canEdit ? "pr-20" : "pr-8")}>
          {/* После заголовка — кто сегодня на смене по «Графику» клуба. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <DialogTitle>Рабочий день</DialogTitle>
            {admins.map((a) => (
              <span
                key={a.trainer_id}
                className="flex min-w-0 items-center gap-1.5 text-sm font-medium"
                title="Администратор на смене сегодня"
              >
                <EmployeePhoto
                  value={a.photo_url}
                  name={a.full_name}
                  className="size-6 shrink-0 text-[0.625rem]"
                />
                <span className="truncate">{a.full_name}</span>
              </span>
            ))}
          </div>
          {/* Клуб — тот, что выбран в шапке админки; меняют его там. */}
          <DialogDescription className="first-letter:uppercase">
            {today}, {studio.name}
          </DialogDescription>
        </div>
        {canEdit && (
          // Рядом с крестиком закрытия (он — right-3 top-3, size-8).
          <Button
            variant={editing ? "default" : "ghost"}
            size="icon-sm"
            className="absolute top-3 right-12"
            aria-pressed={editing}
            aria-label={editing ? "Готово" : "Настроить пункты"}
            title={editing ? "Готово" : "Настроить пункты"}
            onClick={() => setEditing((v) => !v)}
          >
            {editing ? <Check /> : <Settings2 />}
          </Button>
        )}
        {summary.total > 0 && !editing && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span>
                Выполнено{" "}
                <span className="font-semibold tabular-nums">
                  {summary.done} из {summary.total}
                </span>
              </span>
              <span className="flex flex-wrap justify-end gap-1">
                {summary.soon > 0 && (
                  <StatusChip className={SOON_CHIP}>Меньше 15 минут: {summary.soon}</StatusChip>
                )}
                {summary.overdue > 0 && (
                  <StatusChip tone="negative">Просрочено: {summary.overdue}</StatusChip>
                )}
              </span>
            </div>
            <div
              className="h-1.5 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label="Выполнено за день"
              aria-valuenow={percent}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="h-full rounded-full bg-emerald-500 transition-[width]"
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
        )}
      </DialogHeader>

      <DialogBody className="space-y-6">
        {editing && access.isSuper && (
          <SwitchRow
            title="Открыт сотрудникам клуба"
            hint={
              access.staffVisible(studio.id)
                ? `Видят и отмечают сотрудники клуба «${studio.name}»`
                : "Сейчас видит только руководство"
            }
            tip={TIPS.visible}
            checked={access.staffVisible(studio.id)}
            onCheckedChange={(v) => void setVisible(v)}
          />
        )}
        {query.isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : groups.length === 0 ? (
          <div className="space-y-3 py-6 text-center">
            <p className="text-sm text-muted-foreground">
              Порядок рабочего дня клуба «{studio.name}» ещё не заполнен.
            </p>
            {canEdit ? (
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={() => setDialog({ kind: "section", section: null })}>
                  <Plus />
                  Блок
                </Button>
                {studios.length > 1 && (
                  <Button variant="outline" onClick={() => setDialog({ kind: "copy" })}>
                    <Copy />
                    Скопировать из клуба
                  </Button>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Его заполняет руководство.</p>
            )}
          </div>
        ) : (
          groups.map((g) => (
            <section key={g.section.id} aria-label={g.section.title} className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="min-w-0 flex-1 text-sm font-semibold">{g.section.title}</h3>
                {editing ? (
                  <RowTools
                    label={`блок «${g.section.title}»`}
                    onUp={() => void reorder("section", moveId(sectionIds, g.section.id, -1))}
                    onDown={() => void reorder("section", moveId(sectionIds, g.section.id, 1))}
                    first={g.section.id === sectionIds[0]}
                    last={g.section.id === sectionIds[sectionIds.length - 1]}
                    onEdit={() => setDialog({ kind: "section", section: g.section })}
                    onDelete={() => void removeSection(g)}
                  />
                ) : (
                  <>
                    {g.overdue > 0 && (
                      <StatusChip tone="negative" size="sm">
                        ! {g.overdue}
                      </StatusChip>
                    )}
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {g.done} из {g.rows.length}
                    </span>
                  </>
                )}
              </div>
              <ul className="divide-y">
                {g.rows.map((row) => {
                  const ids = g.rows.map((r) => r.id);
                  const open = expanded.get(row.id) ?? row.details_expanded;
                  const range = formatTimeRange(row);
                  const checkboxId = `workday-${row.id}`;
                  return (
                    <li
                      key={row.id}
                      className={cn(
                        "py-2",
                        // Время вышло, а не отмечен — строка красная.
                        row.overdue &&
                          !editing &&
                          "-mx-2 rounded-md border-transparent bg-destructive/10 px-2",
                        // До конца промежутка меньше 15 минут — оранжевая.
                        row.soon &&
                          !editing &&
                          "-mx-2 rounded-md border-transparent bg-orange-500/10 px-2",
                      )}
                    >
                      <div className="flex items-start gap-3">
                        {!editing && (
                          <Checkbox
                            id={checkboxId}
                            className="mt-0.5 size-5"
                            checked={!!row.check}
                            onCheckedChange={(v) => void onCheck(row, v === true)}
                          />
                        )}
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-start gap-2">
                            <label
                              htmlFor={editing ? undefined : checkboxId}
                              className={cn(
                                "min-w-0 flex-1 text-sm leading-5",
                                !editing && "cursor-pointer",
                                row.check && !editing && "text-muted-foreground line-through",
                                row.overdue && !editing && "font-medium text-destructive",
                                row.soon && !editing && "font-medium text-orange-700",
                              )}
                            >
                              {row.title}
                            </label>
                            {range && (
                              <StatusChip
                                tone={row.overdue ? "negative" : "neutral"}
                                size="sm"
                                className={cn(
                                  "mt-0.5 shrink-0 tabular-nums",
                                  row.soon && SOON_CHIP,
                                )}
                                title={
                                  row.overdue
                                    ? `Просрочено: нужно было сделать до ${formatDueTime(row.due_time)}`
                                    : row.start_time
                                      ? `Сделать с ${formatDueTime(row.start_time)} до ${formatDueTime(row.due_time)}`
                                      : `Сделать до ${formatDueTime(row.due_time)}`
                                }
                              >
                                {row.overdue && <span className="font-bold">!</span>}
                                {range}
                              </StatusChip>
                            )}
                            {row.details && !editing && (
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                className="-my-1.5 -mr-2"
                                aria-expanded={open}
                                aria-label={open ? "Скрыть инструкцию" : "Подробнее"}
                                title={open ? "Скрыть инструкцию" : "Подробнее"}
                                onClick={() => setExpanded((s) => new Map(s).set(row.id, !open))}
                              >
                                <ChevronDown
                                  className={cn("transition-transform", open && "rotate-180")}
                                />
                              </Button>
                            )}
                            {editing && (
                              <RowTools
                                label={`пункт «${row.title}»`}
                                onUp={() => void reorder("item", moveId(ids, row.id, -1))}
                                onDown={() => void reorder("item", moveId(ids, row.id, 1))}
                                first={row.id === ids[0]}
                                last={row.id === ids[ids.length - 1]}
                                onEdit={() =>
                                  setDialog({ kind: "item", item: row, sectionId: row.section_id })
                                }
                                onDelete={() => void removeItem(row)}
                              />
                            )}
                          </div>
                          <WorkdayTagChips ids={row.tag_ids} tags={tags} />
                          {row.requires_result &&
                            (editing || (!row.check && resultFor !== row.id)) && (
                              <p className="text-xs text-muted-foreground">
                                Нужен результат: {row.result_hint}
                              </p>
                            )}
                          {resultFor === row.id && !editing && (
                            <ResultForm
                              hint={row.result_hint}
                              initial={row.check?.result ?? ""}
                              onSave={(text) => saveResult(row, text)}
                              onCancel={() => setResultFor(null)}
                            />
                          )}
                          {row.check?.result && resultFor !== row.id && !editing && (
                            <div className="flex items-start gap-1 rounded-md bg-muted/50 py-1.5 pr-1.5 pl-3 text-sm">
                              <p className="min-w-0 flex-1 break-words whitespace-pre-wrap">
                                {row.check.result}
                              </p>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                className="-my-1"
                                aria-label="Изменить результат"
                                title="Изменить результат"
                                onClick={() => setResultFor(row.id)}
                              >
                                <Pencil />
                              </Button>
                            </div>
                          )}
                          {row.check && !editing && (
                            <p className="text-xs text-muted-foreground">
                              {row.check.checked_by_name || "Сотрудник"},{" "}
                              {formatCheckedAt(row.check.checked_at)}
                            </p>
                          )}
                          {editing && row.details && (
                            <p className="line-clamp-1 text-xs text-muted-foreground">
                              {row.details_expanded
                                ? "Есть описание · показано сразу"
                                : "Есть описание · свёрнуто"}
                            </p>
                          )}
                          {open && row.details && !editing && (
                            <FormattedText
                              text={row.details}
                              className="mt-1.5 rounded-md bg-muted/50 p-3 text-sm"
                              linkClass="font-medium text-brand-on-light underline underline-offset-2"
                            />
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {editing && (
                <Button
                  variant="link"
                  size="inline"
                  onClick={() => setDialog({ kind: "item", item: null, sectionId: g.section.id })}
                >
                  <Plus />
                  Пункт
                </Button>
              )}
            </section>
          ))
        )}

        {editing && groups.length > 0 && (
          <div className="flex flex-wrap gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => setDialog({ kind: "section", section: null })}>
              <Plus />
              Блок
            </Button>
            <Button variant="outline" onClick={() => setDialog({ kind: "tags" })}>
              <Tag />
              Теги
            </Button>
            {studios.length > 1 && (
              <Button variant="outline" onClick={() => setDialog({ kind: "copy" })}>
                <Copy />
                Скопировать из клуба
              </Button>
            )}
          </div>
        )}
      </DialogBody>

      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-w-xl">
          {dialog?.kind === "item" && (
            <ItemForm
              key={dialog.item?.id ?? "new"}
              item={dialog.item}
              sectionId={dialog.sectionId}
              sections={groups.map((g) => g.section)}
              nextOrder={
                (groups.find((g) => g.section.id === dialog.sectionId)?.rows.at(-1)?.sort_order ??
                  0) + 1
              }
              onDone={() => {
                setDialog(null);
                void refresh();
              }}
            />
          )}
          {dialog?.kind === "section" && (
            <SectionForm
              key={dialog.section?.id ?? "new"}
              studioId={studio.id}
              section={dialog.section}
              nextOrder={(groups.at(-1)?.section.sort_order ?? 0) + 1}
              onDone={() => {
                setDialog(null);
                void refresh();
              }}
            />
          )}
          {dialog?.kind === "tags" && <WorkdayTagsManager onDone={() => setDialog(null)} />}
          {dialog?.kind === "copy" && (
            <CopyForm
              studio={studio}
              sources={studios.filter((s) => s.id !== studio.id)}
              replacing={summary.total > 0 || groups.length > 0}
              onDone={() => {
                setDialog(null);
                void refresh();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </>
  );
}

/** Результат пункта: без текста не сохранить; Ctrl/⌘+Enter — сохранить. */
function ResultForm({
  hint,
  initial,
  onSave,
  onCancel,
}: {
  hint: string | null;
  initial: string;
  onSave: (text: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!text.trim()) {
      toast.error("Впишите результат — без него не отметить");
      return;
    }
    setSaving(true);
    try {
      await onSave(text.trim());
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-2 py-1.5">
      <FormField label={hint || "Результат"} required>
        <Textarea
          autoFocus
          rows={3}
          maxLength={5000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void save();
          }}
        />
      </FormField>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={saving} onClick={() => void save()}>
          <Check />
          {initial ? "Сохранить" : "Отметить выполненным"}
        </Button>
        <Button size="sm" variant="ghost" disabled={saving} onClick={onCancel}>
          Отмена
        </Button>
      </div>
    </div>
  );
}

/** Действия строки в режиме настройки: выше, ниже, изменить, удалить. */
function RowTools({
  label,
  first,
  last,
  onUp,
  onDown,
  onEdit,
  onDelete,
}: {
  label: string;
  first: boolean;
  last: boolean;
  onUp: () => void;
  onDown: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="-my-1.5 flex shrink-0 items-center">
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={first}
        onClick={onUp}
        aria-label={`Выше: ${label}`}
      >
        <ArrowUp />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={last}
        onClick={onDown}
        aria-label={`Ниже: ${label}`}
      >
        <ArrowDown />
      </Button>
      <Button variant="ghost" size="icon-sm" onClick={onEdit} aria-label={`Изменить ${label}`}>
        <Pencil />
      </Button>
      <Button variant="ghost" size="icon-sm" onClick={onDelete} aria-label={`Удалить ${label}`}>
        <Trash2 />
      </Button>
    </div>
  );
}

function ItemForm({
  item,
  sectionId,
  sections,
  nextOrder,
  onDone,
}: {
  item: WorkdayRow | null;
  sectionId: string;
  sections: WorkdaySection[];
  nextOrder: number;
  onDone: () => void;
}) {
  const [title, setTitle] = useState(item?.title ?? "");
  const [section, setSection] = useState(item?.section_id ?? sectionId);
  const [start, setStart] = useState(timeInputValue(item?.start_time));
  const [time, setTime] = useState(timeInputValue(item?.due_time));
  const [details, setDetails] = useState(item?.details ?? "");
  const [detailsExpanded, setDetailsExpanded] = useState(item?.details_expanded ?? false);
  const [tagIds, setTagIds] = useState<string[]>(item?.tag_ids ?? []);
  const [needResult, setNeedResult] = useState(item?.requires_result ?? false);
  const [resultHint, setResultHint] = useState(item?.result_hint ?? "");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!title.trim()) {
      toast.error("Напишите, что сделать");
      return;
    }
    if (needResult && !resultHint.trim()) {
      toast.error("Напишите, что администратор должен вписать");
      return;
    }
    const timeProblem = timeRangeProblem(start, time);
    if (timeProblem) {
      toast.error(timeProblem);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        section_id: section,
        title: title.trim(),
        start_time: start || null,
        due_time: time || null,
        details: details.trim() || null,
        details_expanded: detailsExpanded,
        tag_ids: tagIds,
        requires_result: needResult,
        result_hint: resultHint.trim() || null,
      };
      // Перенос в другой блок — в его конец.
      const { error } = item
        ? await supabase
            .from("workday_items")
            .update(section === item.section_id ? payload : { ...payload, sort_order: 10_000 })
            .eq("id", item.id)
        : await supabase.from("workday_items").insert({ ...payload, sort_order: nextOrder });
      if (error) {
        toast.error(`Не удалось сохранить: ${workdayErrorText(error.message)}`);
        return;
      }
      toast.success(item ? "Пункт сохранён" : "Пункт добавлен");
      onDone();
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{item ? "Пункт рабочего дня" : "Новый пункт"}</DialogTitle>
        <DialogDescription>
          Его видят и отмечают все, кому открыт рабочий день клуба.
        </DialogDescription>
      </DialogHeader>
      <DialogForm onSubmit={handleSave}>
        <DialogBody>
          <div className="space-y-4">
            <FormField label="Что сделать" required>
              <Textarea
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Включить свет и кондиционеры"
                rows={2}
              />
            </FormField>
            <FormField label="Блок" required>
              <Select value={section} onValueChange={setSection}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sections.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="С" tip={TIPS.start} required>
                <Input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
              </FormField>
              <FormField label="До" tip={TIPS.time} required>
                <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
              </FormField>
            </div>
            <FormField label="Теги" tip={TIPS.tags} htmlFor={null} optional>
              <WorkdayTagsField value={tagIds} onChange={setTagIds} />
            </FormField>
            <SwitchRow
              title="Требуется результат"
              hint={
                needResult
                  ? "Без вписанного результата пункт не отметить"
                  : "Достаточно поставить галочку"
              }
              tip={TIPS.result}
              checked={needResult}
              onCheckedChange={setNeedResult}
            />
            {needResult && (
              <FormField label="Что вписать" tip={TIPS.resultHint} required>
                <Input
                  value={resultHint}
                  onChange={(e) => setResultHint(e.target.value)}
                  placeholder="Сколько продаж и на какую сумму"
                  maxLength={500}
                />
              </FormField>
            )}
            <FormField label="Описание" tip={TIPS.details} htmlFor={null} optional>
              <FormattedTextarea
                value={details}
                onChange={setDetails}
                placeholder="Как сделать, примеры, ссылки на документы"
                rows={6}
                previewLabel="Как увидят сотрудники"
              />
            </FormField>
            {details.trim() && (
              <SwitchRow
                title="Показывать описание сразу"
                hint={
                  detailsExpanded
                    ? "Сотрудники видят описание у пункта"
                    : "Описание свёрнуто, раскрывается стрелкой"
                }
                tip={TIPS.expanded}
                checked={detailsExpanded}
                onCheckedChange={setDetailsExpanded}
              />
            )}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onDone} disabled={saving}>
            Отмена
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Сохраняем…" : "Сохранить"}
          </Button>
        </DialogFooter>
      </DialogForm>
    </>
  );
}

function SectionForm({
  studioId,
  section,
  nextOrder,
  onDone,
}: {
  studioId: string;
  section: WorkdaySection | null;
  nextOrder: number;
  onDone: () => void;
}) {
  const [title, setTitle] = useState(section?.title ?? "");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!title.trim()) {
      toast.error("Укажите название блока");
      return;
    }
    setSaving(true);
    try {
      const { error } = section
        ? await supabase
            .from("workday_sections")
            .update({ title: title.trim() })
            .eq("id", section.id)
        : await supabase
            .from("workday_sections")
            .insert({ studio_id: studioId, title: title.trim(), sort_order: nextOrder });
      if (error) {
        toast.error(`Не удалось сохранить: ${workdayErrorText(error.message)}`);
        return;
      }
      onDone();
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{section ? "Название блока" : "Новый блок"}</DialogTitle>
        <DialogDescription>
          Часть дня: «Начало рабочего дня», «Конец рабочего дня»…
        </DialogDescription>
      </DialogHeader>
      <DialogForm onSubmit={handleSave}>
        <DialogBody>
          <FormField label="Название" required>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Начало рабочего дня"
              maxLength={120}
            />
          </FormField>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onDone} disabled={saving}>
            Отмена
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Сохраняем…" : "Сохранить"}
          </Button>
        </DialogFooter>
      </DialogForm>
    </>
  );
}

function CopyForm({
  studio,
  sources,
  replacing,
  onDone,
}: {
  studio: Studio;
  sources: Studio[];
  replacing: boolean;
  onDone: () => void;
}) {
  const [from, setFrom] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!from) {
      toast.error("Выберите клуб");
      return;
    }
    setSaving(true);
    try {
      const { data, error } = await supabase.rpc("workday_copy", { p_from: from, p_to: studio.id });
      if (error) {
        toast.error(`Не удалось скопировать: ${workdayErrorText(error.message)}`);
        return;
      }
      toast.success(`Скопировано пунктов: ${data ?? 0}`);
      onDone();
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Скопировать из клуба</DialogTitle>
        <DialogDescription>
          Блоки и пункты другого клуба — в «{studio.name}», дальше их можно поправить.
        </DialogDescription>
      </DialogHeader>
      <DialogForm onSubmit={handleSave}>
        <DialogBody>
          <div className="space-y-4">
            <FormField label="Откуда" htmlFor={null} required>
              <StudioSelect studios={sources} value={from} onChange={setFrom} />
            </FormField>
            {replacing && (
              <InfoNote variant="warning">
                Нынешние блоки и пункты клуба «{studio.name}» заменятся копией, сегодняшние отметки
                сбросятся.
              </InfoNote>
            )}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onDone} disabled={saving}>
            Отмена
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Копируем…" : "Скопировать"}
          </Button>
        </DialogFooter>
      </DialogForm>
    </>
  );
}
