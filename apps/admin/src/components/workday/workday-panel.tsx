import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Check, ChevronDown, Pencil, Settings2 } from "lucide-react";
import { toast } from "sonner";

import { playSound } from "@/lib/sounds";
import { useConfirm } from "@/components/confirm-dialog";

import { EmployeePhoto } from "@/components/employee-photo";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogBody, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";

import { Skeleton } from "@/components/ui/skeleton";
import { StatusChip } from "@/components/ui/status-chip";
import { Textarea } from "@/components/ui/textarea";
import type { Studio } from "@/hooks/use-studios";
import { useStaffProfile } from "@/hooks/use-staff-profile";
import { supabase } from "@/integrations/supabase/client";
import { FormattedText } from "@/lib/formatted-text";
import { WORKDAY_SETTINGS_URL } from "@/lib/nav-sections";
import { cn } from "@/lib/utils";
import { WorkdayTagChips } from "@/components/workday/workday-tags";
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
  workdayErrorText,
  type WorkdayData,
  type WorkdayRow,
} from "@/lib/workday/logic";

/** «Скоро истечёт срок» — оранжевый (решение владельца 2026-12-28). */
const SOON_CHIP = "bg-orange-100 text-orange-700";

/**
 * Панель «Рабочий день» (окно по центру): блоки дня, пункты с ориентировочным
 * временем, тегами и отметками за сегодня; где нужен результат — его вписывают
 * при отметке. Отмечает любой, кому открыт раздел, отметку видят все. Пункты,
 * теги и доступ — на странице «Управление» → «Рабочий день» (шестерёнка).
 */
export function WorkdayPanel({ studio, onClose }: { studio: Studio; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { data: me } = useStaffProfile();
  const { query, now, groups, summary } = useWorkdayGroups(studio.id);
  const { data: admins = [] } = useWorkdayAdmins(studio.id, now.day);
  const { data: tags = [] } = useWorkdayTags();
  const access = useWorkdayAccess();
  const canEdit = access.canManage(studio);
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
    if (checked) void playSound("tick");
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
            asChild
            variant="ghost"
            size="icon-sm"
            className="absolute top-3 right-12"
            title="Настроить пункты"
          >
            <Link to={WORKDAY_SETTINGS_URL} onClick={onClose} aria-label="Настроить пункты">
              <Settings2 />
            </Link>
          </Button>
        )}
        {summary.total > 0 && (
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
              <Button asChild>
                <Link to={WORKDAY_SETTINGS_URL} onClick={onClose}>
                  <Settings2 />
                  Заполнить
                </Link>
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">Его заполняет руководство.</p>
            )}
          </div>
        ) : (
          groups.map((g) => (
            <section key={g.section.id} aria-label={g.section.title} className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="min-w-0 flex-1 text-sm font-semibold">{g.section.title}</h3>
                {g.overdue > 0 && (
                  <StatusChip tone="negative" size="sm">
                    ! {g.overdue}
                  </StatusChip>
                )}
                <span className="text-xs text-muted-foreground tabular-nums">
                  {g.done} из {g.rows.length}
                </span>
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
                        row.overdue && "-mx-2 rounded-md border-transparent bg-destructive/10 px-2",
                        // До конца промежутка меньше 15 минут — оранжевая.
                        row.soon && "-mx-2 rounded-md border-transparent bg-orange-500/10 px-2",
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <Checkbox
                          id={checkboxId}
                          className="mt-0.5 size-5"
                          checked={!!row.check}
                          onCheckedChange={(v) => void onCheck(row, v === true)}
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-start gap-2">
                            <label
                              htmlFor={checkboxId}
                              className={cn(
                                "min-w-0 flex-1 text-sm leading-5",
                                "cursor-pointer",
                                row.check && "text-muted-foreground line-through",
                                row.overdue && "font-medium text-destructive",
                                row.soon && "font-medium text-orange-700",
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
                            {row.details && (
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
                          </div>
                          <WorkdayTagChips ids={row.tag_ids} tags={tags} />
                          {row.requires_result && !row.check && resultFor !== row.id && (
                            <p className="text-xs text-muted-foreground">
                              Нужен результат: {row.result_hint}
                            </p>
                          )}
                          {resultFor === row.id && (
                            <ResultForm
                              hint={row.result_hint}
                              initial={row.check?.result ?? ""}
                              onSave={(text) => saveResult(row, text)}
                              onCancel={() => setResultFor(null)}
                            />
                          )}
                          {row.check?.result && resultFor !== row.id && (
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
                          {row.check && (
                            <p className="text-xs text-muted-foreground">
                              {row.check.checked_by_name || "Сотрудник"},{" "}
                              {formatCheckedAt(row.check.checked_at)}
                            </p>
                          )}
                          {open && row.details && (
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
            </section>
          ))
        )}
      </DialogBody>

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
