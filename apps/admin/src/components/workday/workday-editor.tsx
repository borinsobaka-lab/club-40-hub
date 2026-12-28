import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ChevronDown, Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { useConfirm } from "@/components/confirm-dialog";
import { WorkdayEditorSkeleton } from "@/components/page-skeletons";
import { StudioSelect } from "@/components/studio-label";
import { Button } from "@/components/ui/button";
import { SwitchRow } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { StatusChip } from "@/components/ui/status-chip";
import { WorkdayItemForm } from "@/components/workday/workday-item-form";
import { WorkdayTagChips, WorkdayTagsEditor } from "@/components/workday/workday-tags";
import type { Studio } from "@/hooks/use-studios";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import {
  WORKDAY_KEY,
  useWorkdayAccess,
  useWorkdayGroups,
  useWorkdayTags,
} from "@/lib/workday/data";
import {
  DISCARD,
  formatTimeRange,
  moveId,
  workdayErrorText,
  type WorkdayGroup,
  type WorkdayRow,
  type WorkdaySection,
  type WorkdayTag,
} from "@/lib/workday/logic";

const TIPS = {
  visible:
    "Выключено — «Рабочий день» видит только руководство. Включено — видят и отмечают все сотрудники клуба. Анализ в «Руководителю» считается с первого дня, когда раздел открыли.",
};

/**
 * Настройка «Рабочего дня» одного клуба — всё на странице, без окон (решение
 * владельца 2026-12-28): блоки и пункты слева, доступ, копия из другого клуба
 * и теги справа. Блоки и пункты у каждого клуба свои, общие только теги.
 */
export function WorkdayEditor({
  studio,
  sources,
  dirty,
  onDirty,
}: {
  studio: Studio;
  /** Другие клубы, откуда можно скопировать пункты. */
  sources: Studio[];
  /** id форм с несохранёнными правками. */
  dirty: ReadonlySet<string>;
  onDirty: (id: string, dirty: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const { query, groups } = useWorkdayGroups(studio.id);
  const { data: tags = [] } = useWorkdayTags();
  const access = useWorkdayAccess();
  const { confirm, confirmDialog } = useConfirm();
  // Раскрытые формы пунктов; новый пункт — «new:<id блока>».
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: [WORKDAY_KEY, studio.id] }),
      queryClient.invalidateQueries({ queryKey: [WORKDAY_KEY, "team"] }),
    ]);
  const show = (id: string, visible: boolean) =>
    setOpen((s) => {
      const next = new Set(s);
      if (visible) next.add(id);
      else next.delete(id);
      return next;
    });

  // Нажатие на строку раскрывает форму, повторное — сворачивает; если в ней
  // есть несохранённые правки — переспрашиваем.
  const toggle = async (id: string) => {
    if (open.has(id) && dirty.has(id) && !(await confirm(DISCARD))) return;
    show(id, !open.has(id));
  };

  const reorder = async (kind: "section" | "item", ids: string[] | null) => {
    if (!ids) return;
    const { error } = await supabase.rpc("workday_reorder", { p_kind: kind, p_ids: ids });
    if (error) toast.error(`Не удалось переставить: ${workdayErrorText(error.message)}`);
    await refresh();
  };

  const removeItem = async (row: WorkdayRow) => {
    if (!(await confirm({ title: "Удалить пункт?", description: row.title }))) return;
    const { error } = await supabase.from("workday_items").delete().eq("id", row.id);
    if (error) toast.error(`Не удалось удалить: ${workdayErrorText(error.message)}`);
    await refresh();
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
    await refresh();
  };

  const saveSection = async (section: WorkdaySection | null, title: string) => {
    const { error } = section
      ? await supabase.from("workday_sections").update({ title }).eq("id", section.id)
      : await supabase.from("workday_sections").insert({
          studio_id: studio.id,
          title,
          sort_order: (groups.at(-1)?.section.sort_order ?? 0) + 1,
        });
    if (error) {
      toast.error(`Не удалось сохранить: ${workdayErrorText(error.message)}`);
      return false;
    }
    await refresh();
    return true;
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
    await queryClient.invalidateQueries({ queryKey: [WORKDAY_KEY] });
  };

  // Не загрузилось — тост уже показан; пустой клуб здесь рисовать нельзя.
  if (!query.data) return <WorkdayEditorSkeleton />;

  const sectionIds = groups.map((g) => g.section.id);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-4">
        {groups.length === 0 && (
          <div className="rounded-lg border border-dashed bg-background p-6 text-center text-sm text-muted-foreground">
            У клуба «{studio.name}» пунктов пока нет. Добавьте блок — например, «Начало рабочего
            дня»{sources.length > 0 && " — или скопируйте пункты другого клуба"}.
          </div>
        )}
        {groups.map((g) => {
          const { section, rows } = g;
          const ids = rows.map((r) => r.id);
          const newId = `new:${section.id}`;
          return (
            <section
              key={section.id}
              aria-label={section.title}
              className="rounded-lg border bg-background p-3 sm:p-4"
            >
              {renaming === section.id ? (
                <SectionTitleForm
                  initial={section.title}
                  onSave={(title) => saveSection(section, title)}
                  onDone={() => setRenaming(null)}
                />
              ) : (
                <div className="flex items-center gap-2 pl-2">
                  <h2 className="min-w-0 flex-1 text-sm font-semibold">
                    {section.title}{" "}
                    <span className="font-normal text-muted-foreground tabular-nums">
                      {rows.length}
                    </span>
                  </h2>
                  <RowTools
                    label={`блок «${section.title}»`}
                    first={section.id === sectionIds[0]}
                    last={section.id === sectionIds.at(-1)}
                    onUp={() => void reorder("section", moveId(sectionIds, section.id, -1))}
                    onDown={() => void reorder("section", moveId(sectionIds, section.id, 1))}
                    onEdit={() => setRenaming(section.id)}
                    onDelete={() => void removeSection(g)}
                  />
                </div>
              )}
              <ul className="mt-2 divide-y">
                {rows.map((row) => (
                  <li key={row.id} className="py-1">
                    <div className="flex items-start">
                      <ItemSummary
                        row={row}
                        tags={tags}
                        open={open.has(row.id)}
                        onToggle={() => void toggle(row.id)}
                      />
                      <RowTools
                        className="mt-1"
                        label={`пункт «${row.title}»`}
                        first={row.id === ids[0]}
                        last={row.id === ids.at(-1)}
                        onUp={() => void reorder("item", moveId(ids, row.id, -1))}
                        onDown={() => void reorder("item", moveId(ids, row.id, 1))}
                        onDelete={() => void removeItem(row)}
                      />
                    </div>
                    {open.has(row.id) && (
                      <ItemFormSlot
                        id={row.id}
                        item={row}
                        sectionId={section.id}
                        sections={groups.map((x) => x.section)}
                        nextOrder={0}
                        onDirty={onDirty}
                        onDone={(saved) => {
                          show(row.id, false);
                          if (saved) void refresh();
                        }}
                      />
                    )}
                  </li>
                ))}
              </ul>
              {open.has(newId) ? (
                <ItemFormSlot
                  id={newId}
                  item={null}
                  sectionId={section.id}
                  sections={groups.map((x) => x.section)}
                  nextOrder={(rows.at(-1)?.sort_order ?? 0) + 1}
                  onDirty={onDirty}
                  onDone={(saved) => {
                    show(newId, false);
                    if (saved) void refresh();
                  }}
                />
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-1"
                  onClick={() => show(newId, true)}
                >
                  <Plus />
                  Пункт
                </Button>
              )}
            </section>
          );
        })}
        {renaming === "new" ? (
          <div className="rounded-lg border bg-background p-3 sm:p-4">
            <SectionTitleForm
              initial=""
              onSave={(title) => saveSection(null, title)}
              onDone={() => setRenaming(null)}
            />
          </div>
        ) : (
          <Button variant="outline" onClick={() => setRenaming("new")}>
            <Plus />
            Блок
          </Button>
        )}
      </div>

      <aside className="min-w-0 space-y-4">
        {access.isSuper && (
          <SwitchRow
            className="rounded-lg bg-background p-4"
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
        {sources.length > 0 && (
          <CopyCard studio={studio} sources={sources} replacing={groups.length > 0} />
        )}
        <section className="space-y-3 rounded-lg border bg-background p-4">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold">Теги</h2>
            <p className="text-xs text-muted-foreground">
              К чему относятся пункты. Общие для всех клубов.
            </p>
          </div>
          <WorkdayTagsEditor />
        </section>
      </aside>
      {confirmDialog}
    </div>
  );
}

/** Форма пункта с устойчивым onDirty (id пункта — ключ несохранённых правок). */
function ItemFormSlot({
  id,
  onDirty,
  ...props
}: {
  id: string;
  item: WorkdayRow | null;
  sectionId: string;
  sections: WorkdaySection[];
  nextOrder: number;
  onDirty: (id: string, dirty: boolean) => void;
  onDone: (saved: boolean) => void;
}) {
  const report = useCallback((dirty: boolean) => onDirty(id, dirty), [id, onDirty]);
  return (
    <div className="mt-1 mb-2">
      <WorkdayItemForm {...props} onDirty={report} />
    </div>
  );
}

/** Строка пункта: что сделать, время, теги; нажатие раскрывает правку под ней. */
function ItemSummary({
  row,
  tags,
  open,
  onToggle,
}: {
  row: WorkdayRow;
  tags: WorkdayTag[];
  open: boolean;
  onToggle: () => void;
}) {
  const range = formatTimeRange(row);
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="flex min-w-0 flex-1 cursor-pointer flex-col gap-1.5 rounded-md px-2 py-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-start gap-2 text-sm leading-5">
        <ChevronDown
          className={cn(
            "mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform",
            !open && "-rotate-90",
          )}
        />
        <span className="min-w-0 break-words">{row.title}</span>
      </span>
      <span className="flex flex-wrap items-center gap-1 pl-6">
        <StatusChip
          tone={range ? "neutral" : "warning"}
          size="sm"
          className="shrink-0 tabular-nums"
        >
          {range || "Без времени"}
        </StatusChip>
        <WorkdayTagChips ids={row.tag_ids} tags={tags} />
      </span>
      {row.requires_result && (
        <span className="pl-6 text-xs text-muted-foreground">
          Нужен результат: {row.result_hint}
        </span>
      )}
      {row.details && (
        <span className="pl-6 text-xs text-muted-foreground">
          {row.details_expanded ? "Есть описание, показано сразу" : "Есть описание, свёрнуто"}
        </span>
      )}
    </button>
  );
}

/** Название блока — полем на месте заголовка; Enter сохраняет, Esc отменяет. */
function SectionTitleForm({
  initial,
  onSave,
  onDone,
}: {
  initial: string;
  onSave: (title: string) => Promise<boolean>;
  onDone: () => void;
}) {
  const [title, setTitle] = useState(initial);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!title.trim()) {
      toast.error("Укажите название блока");
      return;
    }
    setSaving(true);
    try {
      if (await onSave(title.trim())) onDone();
    } finally {
      setSaving(false);
    }
  };
  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Input
        autoFocus
        className="min-w-0 flex-1 basis-56"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onDone()}
        placeholder="Начало рабочего дня"
        aria-label="Название блока"
        maxLength={120}
      />
      <Button type="submit" disabled={saving}>
        Сохранить
      </Button>
      <Button type="button" variant="ghost" onClick={onDone} disabled={saving}>
        Отмена
      </Button>
    </form>
  );
}

/** Заменить пункты клуба копией другого — дальше их правят отдельно. */
function CopyCard({
  studio,
  sources,
  replacing,
}: {
  studio: Studio;
  sources: Studio[];
  replacing: boolean;
}) {
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();
  const [from, setFrom] = useState("");
  const [saving, setSaving] = useState(false);

  const copy = async () => {
    const source = sources.find((s) => s.id === from);
    if (!source) return;
    if (
      replacing &&
      !(await confirm({
        title: "Заменить пункты клуба?",
        description: `Блоки и пункты клуба «${studio.name}» заменятся копией из «${source.name}», сегодняшние отметки сбросятся.`,
        confirmLabel: "Заменить",
      }))
    )
      return;
    setSaving(true);
    try {
      const { data, error } = await supabase.rpc("workday_copy", { p_from: from, p_to: studio.id });
      if (error) {
        toast.error(`Не удалось скопировать: ${workdayErrorText(error.message)}`);
        return;
      }
      toast.success(`Скопировано пунктов: ${data ?? 0}`);
      setFrom("");
      await queryClient.invalidateQueries({ queryKey: [WORKDAY_KEY] });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-3 rounded-lg border bg-background p-4">
      <div className="space-y-0.5">
        <h2 className="text-sm font-semibold">Скопировать из клуба</h2>
        <p className="text-xs text-muted-foreground">
          Взять пункты другого клуба за основу. Дальше они правятся отдельно.
        </p>
      </div>
      <StudioSelect studios={sources} value={from} onChange={setFrom} />
      <Button variant="outline" disabled={!from || saving} onClick={() => void copy()}>
        <Copy />
        {saving ? "Копируем…" : "Скопировать"}
      </Button>
      {confirmDialog}
    </section>
  );
}

/** Действия строки: выше, ниже, переименовать (у блока), удалить. */
function RowTools({
  label,
  first,
  last,
  onUp,
  onDown,
  onEdit,
  onDelete,
  className,
}: {
  label: string;
  first: boolean;
  last: boolean;
  onUp: () => void;
  onDown: () => void;
  onEdit?: () => void;
  onDelete: () => void;
  className?: string;
}) {
  return (
    <div className={cn("flex shrink-0 items-center", className)}>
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
      {onEdit && (
        <Button variant="ghost" size="icon-sm" onClick={onEdit} aria-label={`Изменить ${label}`}>
          <Pencil />
        </Button>
      )}
      <Button variant="ghost" size="icon-sm" onClick={onDelete} aria-label={`Удалить ${label}`}>
        <Trash2 />
      </Button>
    </div>
  );
}
