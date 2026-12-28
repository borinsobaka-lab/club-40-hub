import { checkRequired } from "@/lib/required-fields";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { FormattedTextarea } from "@/components/formatted-textarea";
import { Button } from "@/components/ui/button";
import { FormField, SwitchRow } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { WorkdayTagsField } from "@/components/workday/workday-tags";
import { supabase } from "@/integrations/supabase/client";
import {
  timeInputValue,
  timeRangeProblem,
  workdayErrorText,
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
  details:
    "Подробная инструкция к пункту: жирный текст, курсив, заголовки, списки и ссылки на документы.",
  expanded:
    "Включено — описание видно у пункта сразу. Выключено — свёрнуто, сотрудник раскрывает его стрелкой.",
};

/** Пункт рабочего дня — форма прямо в списке, под своей строкой. */
export function WorkdayItemForm({
  item,
  sectionId,
  sections,
  nextOrder,
  onDone,
  onDirty,
}: {
  item: WorkdayRow | null;
  sectionId: string;
  sections: WorkdaySection[];
  nextOrder: number;
  onDone: (saved: boolean) => void;
  /** Есть несохранённые правки — страница переспросит перед уходом. */
  onDirty: (dirty: boolean) => void;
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

  const initial = useRef<string | null>(null);
  const snapshot = JSON.stringify([
    title,
    section,
    start,
    time,
    details,
    detailsExpanded,
    tagIds,
    needResult,
    resultHint,
  ]);
  useEffect(() => {
    initial.current ??= snapshot;
    onDirty(snapshot !== initial.current);
  }, [snapshot, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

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
      onDone(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="space-y-4 rounded-md bg-muted/40 p-3 sm:p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (checkRequired(e.currentTarget)) void handleSave();
      }}
    >
      <FormField label="Что сделать" required>
        <Textarea
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          autoFocus={!item}
          placeholder="Включить свет и кондиционеры"
          rows={2}
        />
      </FormField>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_8rem_8rem]">
        <FormField label="Блок" required className="max-sm:col-span-2">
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
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving}>
          {saving ? "Сохраняем…" : "Сохранить"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => onDone(false)} disabled={saving}>
          Отмена
        </Button>
      </div>
    </form>
  );
}
