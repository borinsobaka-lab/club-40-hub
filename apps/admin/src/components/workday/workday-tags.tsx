import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { useConfirm } from "@/components/confirm-dialog";
import { KbTagColorPicker } from "@/components/kb/tags";
import { Button } from "@/components/ui/button";
import {
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { statusChipBase, statusChipSize } from "@/components/ui/status-chip-styles";
import { supabase } from "@/integrations/supabase/client";
import { KB_TAG_MAX_LENGTH, kbTagColor, normalizeTagName, type KbTagColor } from "@/lib/kb/tags";
import { cn } from "@/lib/utils";
import { WORKDAY_KEY, useWorkdayTags } from "@/lib/workday/data";
import { workdayErrorText, type WorkdayTag } from "@/lib/workday/logic";

/**
 * Теги пунктов «Рабочего дня» — к чему относится пункт: «Уборка», «Продажи»…
 * (решение владельца 2026-12-28). Общие для всех клубов; цвета — набор тегов
 * базы знаний (KB_TAG_COLORS).
 */

/** Теги пункта пилюлями — в порядке списка тегов. */
export function WorkdayTagChips({ ids, tags }: { ids: string[]; tags: WorkdayTag[] }) {
  const own = tags.filter((t) => ids.includes(t.id));
  if (own.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {own.map((t) => (
        <span
          key={t.id}
          className={cn(statusChipBase, statusChipSize.sm, kbTagColor(t.color).chip)}
        >
          {t.name}
        </span>
      ))}
    </span>
  );
}

async function createTag(name: string, color: KbTagColor | null) {
  const { data, error } = await supabase
    .from("workday_tags")
    .insert({ name, color })
    .select("id")
    .single();
  if (error) {
    toast.error(`Не удалось создать тег: ${workdayErrorText(error.message)}`);
    return null;
  }
  return (data as { id: string }).id;
}

/** Поле «Теги» пункта: нажатие включает и выключает тег, новый — прямо здесь. */
export function WorkdayTagsField({
  value,
  onChange,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const queryClient = useQueryClient();
  const { data: tags = [] } = useWorkdayTags();
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const add = async () => {
    const clean = normalizeTagName(name);
    if (!clean || saving) return;
    const same = tags.find((t) => t.name.toLowerCase() === clean.toLowerCase());
    if (same) {
      if (!value.includes(same.id)) onChange([...value, same.id]);
      setName("");
      return;
    }
    setSaving(true);
    try {
      const id = await createTag(clean, null);
      if (!id) return;
      await queryClient.invalidateQueries({ queryKey: [WORKDAY_KEY, "tags"] });
      onChange([...value, id]);
      setName("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {tags.map((t) => {
          const on = value.includes(t.id);
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((id) => id !== t.id) : [...value, t.id])}
              className={cn(
                statusChipBase,
                "min-h-8 cursor-pointer px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
                on
                  ? kbTagColor(t.color).chip
                  : "bg-muted text-muted-foreground hover:text-foreground",
              )}
            >
              {on && <Check />}
              {t.name}
            </button>
          );
        })}
      </div>
      <div className="flex gap-2">
        <Input
          value={name}
          maxLength={KB_TAG_MAX_LENGTH}
          placeholder="Новый тег"
          aria-label="Новый тег"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            // Enter добавляет тег, а не сохраняет весь пункт.
            if (e.key !== "Enter") return;
            e.preventDefault();
            void add();
          }}
        />
        <Button variant="outline" disabled={!name.trim() || saving} onClick={() => void add()}>
          <Plus />
          Тег
        </Button>
      </div>
    </div>
  );
}

/** Окно «Теги»: название, цвет, удаление. */
export function WorkdayTagsManager({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const { data: tags = [] } = useWorkdayTags();
  const [name, setName] = useState("");
  const { confirm, confirmDialog } = useConfirm();
  const refresh = () => queryClient.invalidateQueries({ queryKey: [WORKDAY_KEY] });

  const save = async (tag: WorkdayTag, patch: Partial<WorkdayTag>) => {
    const { error } = await supabase.from("workday_tags").update(patch).eq("id", tag.id);
    if (error) toast.error(`Не удалось сохранить: ${workdayErrorText(error.message)}`);
    await refresh();
  };
  const add = async () => {
    const clean = normalizeTagName(name);
    if (!clean) return;
    if (await createTag(clean, null)) setName("");
    await refresh();
  };
  const remove = async (tag: WorkdayTag) => {
    const ok = await confirm({
      title: `Удалить тег «${tag.name}»?`,
      description: "Он уйдёт из всех пунктов во всех клубах. Сами пункты останутся.",
    });
    if (!ok) return;
    const { error } = await supabase.from("workday_tags").delete().eq("id", tag.id);
    if (error) toast.error(`Не удалось удалить: ${workdayErrorText(error.message)}`);
    await refresh();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Теги</DialogTitle>
        <DialogDescription>К чему относятся пункты. Общие для всех клубов.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <ul className="divide-y">
          {tags.map((t) => (
            <li key={t.id} className="space-y-2 py-3 first:pt-0">
              <div className="flex items-center gap-2">
                <Input
                  key={t.name}
                  defaultValue={t.name}
                  maxLength={KB_TAG_MAX_LENGTH}
                  aria-label={`Название тега «${t.name}»`}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  onBlur={(e) => {
                    const clean = normalizeTagName(e.target.value);
                    if (!clean) e.target.value = t.name;
                    else if (clean !== t.name) void save(t, { name: clean });
                  }}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Удалить тег «${t.name}»`}
                  onClick={() => void remove(t)}
                >
                  <Trash2 />
                </Button>
              </div>
              <KbTagColorPicker value={t.color} onChange={(color) => void save(t, { color })} />
            </li>
          ))}
        </ul>
        <div className="mt-3 flex gap-2">
          <Input
            value={name}
            maxLength={KB_TAG_MAX_LENGTH}
            placeholder="Новый тег"
            aria-label="Новый тег"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void add()}
          />
          <Button variant="outline" disabled={!name.trim()} onClick={() => void add()}>
            <Plus />
            Тег
          </Button>
        </div>
      </DialogBody>
      <DialogFooter>
        <Button onClick={onDone}>Готово</Button>
      </DialogFooter>
      {confirmDialog}
    </>
  );
}
