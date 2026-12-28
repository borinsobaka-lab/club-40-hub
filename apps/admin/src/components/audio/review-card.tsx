import { useState } from "react";

import { AudioCard } from "@/components/audio/parts";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { StatusChip } from "@/components/ui/status-chip";
import { Textarea } from "@/components/ui/textarea";
import { useAudioAction } from "@/lib/audio/data";
import type { Recording } from "@/lib/audio/logic";
import { formatDateTime } from "@/lib/format";

/** «Разобрано»: руководитель обсудил разбор смены с сотрудником. */
export function ReviewCard({ shift, canMark }: { shift: Recording; canMark: boolean }) {
  const { run, busy } = useAudioAction();
  const [note, setNote] = useState("");
  const done = !!shift.reviewed_at;
  if (!done && !canMark) return null;
  return (
    <AudioCard
      title="Разбор с сотрудником"
      aside={
        <StatusChip tone={done ? "positive" : "warning"}>
          {done ? "Разобрано" : "Ещё не разобрано"}
        </StatusChip>
      }
    >
      {done ? (
        <div className="space-y-2 text-sm">
          <p className="text-muted-foreground">
            {formatDateTime(shift.reviewed_at!)}
            {shift.reviewed_by_name && ` · ${shift.reviewed_by_name}`}
          </p>
          {shift.review_note && <p className="whitespace-pre-line">{shift.review_note}</p>}
          {canMark && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run("audio_review_set", { p_id: shift.id, p_reviewed: false }, "Отметка снята")
              }
            >
              Снять отметку
            </Button>
          )}
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(
              "audio_review_set",
              { p_id: shift.id, p_reviewed: true, p_note: note },
              "Смена отмечена разобранной",
            );
          }}
        >
          <FormField
            label="Комментарий"
            optional
            hint="Сотрудник увидит его в разборе своей смены. Что он сделает в следующий раз, запишите в «Договорённости»."
          >
            <Textarea
              note
              rows={2}
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </FormField>
          <Button type="submit" disabled={busy}>
            Разобрано
          </Button>
        </form>
      )}
    </AudioCard>
  );
}
