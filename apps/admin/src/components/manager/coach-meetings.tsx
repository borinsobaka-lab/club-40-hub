import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { useConfirm } from "@/components/confirm-dialog";
import type { BoardExtraProps } from "@/components/manager/board";
import { FormDialog, text, useSave } from "@/components/manager/forms";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { formatDate, todayISO } from "@/lib/format";
import type { CoachMeeting } from "@/lib/manager/coach";
import { coachMeetingsQuery, deleteRecord, saveMeeting } from "@/lib/manager/coach-data";
import { monthOf } from "@/lib/manager/logic";

/** Встречи тренеров: дата, тема, что обсудили и о чём договорились. */
export function CoachMeetings({ month, row }: BoardExtraProps) {
  const { data: meetings = [], isLoading } = useQuery(coachMeetingsQuery);
  const [dialog, setDialog] = useState<{ meeting: CoachMeeting | null } | null>(null);
  const { confirm, confirmDialog } = useConfirm();
  const { run } = useSave(() => {});
  const inMonth = meetings.filter((m) => monthOf(m.held_on) === month).length;

  const remove = async (m: CoachMeeting) => {
    const ok = await confirm({
      title: "Удалить встречу?",
      description: `${formatDate(m.held_on)}, ${m.topic}`,
    });
    if (ok) await run(() => deleteRecord("coach_meetings", m.id));
  };

  return (
    <section className="space-y-3">
      {confirmDialog}
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold">
          Встречи тренеров{" "}
          <span className="text-sm font-normal text-muted-foreground">
            за месяц {inMonth}
            {row?.min_meetings ? ` из ${row.min_meetings}` : ""}
          </span>
        </h2>
        <Button onClick={() => setDialog({ meeting: null })}>
          <Plus />
          Встреча
        </Button>
      </div>
      <ul className="divide-y rounded-lg border bg-background">
        {isLoading && (
          <li className="p-3">
            <Skeleton className="h-5 w-64" />
          </li>
        )}
        {meetings.map((m) => (
          <li key={m.id} className="flex items-start gap-3 p-3">
            <div className="min-w-0 flex-1 space-y-1 text-sm">
              <p>
                <span className="font-medium">{m.topic}</span>{" "}
                <span className="text-muted-foreground">{formatDate(m.held_on)}</span>
              </p>
              {m.notes && <p className="whitespace-pre-line">{m.notes}</p>}
              {m.agreements && (
                <p className="whitespace-pre-line">
                  <span className="text-muted-foreground">Договорились: </span>
                  {m.agreements}
                </p>
              )}
            </div>
            <div className="flex shrink-0">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Изменить встречу «${m.topic}»`}
                title="Изменить"
                onClick={() => setDialog({ meeting: m })}
              >
                <Pencil />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Удалить встречу «${m.topic}»`}
                title="Удалить"
                onClick={() => void remove(m)}
              >
                <Trash2 />
              </Button>
            </div>
          </li>
        ))}
        {!isLoading && meetings.length === 0 && (
          <li className="p-6 text-center text-sm text-muted-foreground">
            Встреч пока нет. После встречи запишите тему и о чём договорились.
          </li>
        )}
      </ul>
      {dialog && <MeetingDialog meeting={dialog.meeting} onClose={() => setDialog(null)} />}
    </section>
  );
}

function MeetingDialog({
  meeting,
  onClose,
}: {
  meeting: CoachMeeting | null;
  onClose: () => void;
}) {
  const [day, setDay] = useState(meeting?.held_on ?? todayISO());
  const [topic, setTopic] = useState(meeting?.topic ?? "");
  const [notes, setNotes] = useState(meeting?.notes ?? "");
  const [agreements, setAgreements] = useState(meeting?.agreements ?? "");
  const { saving, run } = useSave(onClose);

  const submit = () => {
    if (!topic.trim()) return void toast.error("Укажите тему");
    if (!day) return void toast.error("Укажите дату");
    void run(() =>
      saveMeeting(meeting?.id ?? null, {
        held_on: day,
        topic: topic.trim(),
        notes: text(notes),
        agreements: text(agreements),
      }),
    );
  };

  return (
    <FormDialog
      title={meeting ? "Встреча" : "Новая встреча"}
      saving={saving}
      onSubmit={submit}
      onClose={onClose}
    >
      <FormField label="Тема" required>
        <Input value={topic} maxLength={200} onChange={(e) => setTopic(e.target.value)} />
      </FormField>
      <FormField label="Дата" required>
        <Input type="date" value={day} max={todayISO()} onChange={(e) => setDay(e.target.value)} />
      </FormField>
      <FormField label="Что обсудили">
        <Textarea
          rows={3}
          maxLength={4000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </FormField>
      <FormField
        label="О чём договорились"
        tip="Что каждый тренер пробует до следующей встречи. Дела со сроком — в «Задачах» на вкладке «Цели»."
      >
        <Textarea
          rows={3}
          maxLength={4000}
          value={agreements}
          onChange={(e) => setAgreements(e.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}
