import { useState } from "react";
import { createFileRoute, useBlocker } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

import { AdminShell } from "@/components/admin-shell";
import { AudioCard } from "@/components/audio/parts";
import { useConfirm } from "@/components/confirm-dialog";
import { AudioScriptPageSkeleton } from "@/components/page-skeletons";
import { CardSkeleton } from "@/components/skeletons";
import { Button } from "@/components/ui/button";
import { FormField, InfoNote } from "@/components/ui/form-field";
import { StatusChip } from "@/components/ui/status-chip";
import { Textarea } from "@/components/ui/textarea";
import { audioScriptQuery, useAudioAction } from "@/lib/audio/data";
import type { ScriptData } from "@/lib/audio/logic";
import {
  fullFields,
  isChanged,
  scenariosFilled,
  SCRIPT_GROUPS,
  SCRIPT_MAX,
  type ScriptField,
} from "@/lib/audio/script";
import { formatDateTime, formatNumber } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/audio/script")({
  head: () => ({ meta: [{ title: "Скрипт для ИИ — Аудиоаналитика — Base40 Admin" }] }),
  pendingComponent: AudioScriptPageSkeleton,
  component: AudioScriptPage,
});

function AudioScriptPage() {
  const { data, isError } = useQuery(audioScriptQuery);
  if (data) return <ScriptForm data={data} />;
  return (
    <AdminShell title="Скрипт для ИИ">
      {isError ? (
        <InfoNote variant="warning">Не удалось загрузить скрипт. Обновите страницу.</InfoNote>
      ) : (
        <CardSkeleton rows={8} />
      )}
    </AdminShell>
  );
}

function ScriptForm({ data }: { data: ScriptData }) {
  const { run, busy } = useAudioAction();
  const { confirm, confirmDialog } = useConfirm();
  const [fields, setFields] = useState(() => fullFields(data.fields));
  const changed = isChanged(fields, fullFields(data.fields));
  useBlocker({
    shouldBlockFn: async () =>
      changed &&
      !(await confirm({
        title: "Уйти без сохранения?",
        description: "Изменения в скрипте пропадут.",
        confirmLabel: "Уйти",
      })),
    enableBeforeUnload: () => changed,
  });
  const save = () => void run("audio_script_save", { p_fields: fields }, "Скрипт сохранён");
  const saveButton = (
    <Button disabled={busy || !changed} onClick={save}>
      {busy && <Loader2 className="animate-spin" />}
      Сохранить
    </Button>
  );
  return (
    <AdminShell title="Скрипт для ИИ" actions={saveButton}>
      <div className="max-w-4xl space-y-4">
        <InfoNote>
          По этому скрипту ИИ оценивает разговоры на ресепшене. Вставляйте обычный текст: шаги по
          порядку и живые фразы. Правка действует на следующие разборы, а прошедшую смену можно
          пересчитать кнопкой «Пересчитать».
          {data.updated_at &&
            ` Последняя правка: ${formatDateTime(data.updated_at)}${data.updated_by_name && `, ${data.updated_by_name}`}.`}
        </InfoNote>
        {scenariosFilled(fields) === 0 && (
          <InfoNote variant="warning">
            Не заполнен ни один сценарий продаж — разговоры разберутся, но баллов не получат.
          </InfoNote>
        )}
        {SCRIPT_GROUPS.map((g) => (
          <AudioCard key={g.title} title={g.title}>
            <p className="text-sm text-muted-foreground">{g.text}</p>
            <div className="space-y-6 pt-1">
              {g.fields.map((f) => (
                <Field
                  key={f.key}
                  field={f}
                  scored={g.scored}
                  value={fields[f.key]}
                  onChange={(v) => setFields((old) => ({ ...old, [f.key]: v }))}
                />
              ))}
            </div>
          </AudioCard>
        ))}
      </div>
      {confirmDialog}
    </AdminShell>
  );
}

function Field({
  field,
  scored,
  value,
  onChange,
}: {
  field: ScriptField;
  scored: boolean;
  value: string;
  onChange: (v: string) => void;
}) {
  const filled = !!value.trim();
  return (
    <FormField
      label={
        <span className="inline-flex flex-wrap items-center gap-2">
          {field.title}
          <StatusChip tone={filled ? "positive" : "neutral"}>
            {filled ? (scored ? "Оценивается" : "Заполнено") : scored ? "Не оценивается" : "Пусто"}
          </StatusChip>
        </span>
      }
      error={
        value.trim().length > SCRIPT_MAX
          ? `Слишком длинно: ${formatNumber(value.trim().length)} знаков, помещается ${formatNumber(SCRIPT_MAX)}. Сократите текст.`
          : undefined
      }
    >
      <p className="text-sm text-muted-foreground">
        <b className="font-medium text-foreground">Что вставить:</b> {field.what}
      </p>
      <Textarea
        rows={field.rows}
        value={value}
        placeholder={`Например:\n${field.example}`}
        onChange={(e) => onChange(e.target.value)}
      />
    </FormField>
  );
}
