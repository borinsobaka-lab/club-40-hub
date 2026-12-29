import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";

import { useAdminAccess } from "@/hooks/use-admin-access";
import { useConfirm } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusChip } from "@/components/ui/status-chip";
import { hasRight } from "@/lib/admin-access";
import { audioStatusQuery, useAudioAction } from "@/lib/audio/data";
import {
  AGREEMENT_STATUS,
  clockAt,
  DIALOG_TYPE,
  formatStamp,
  type Agreement,
  type Dialog,
} from "@/lib/audio/logic";
import { formatDate } from "@/lib/format";

/**
 * Договорённости по итогам разбора: одна конкретная вещь, которую сотрудник
 * сделает в следующую смену. Незакрытые сами всплывают в разборе его
 * следующей смены — помнить о проверке никому не нужно.
 */
export function AgreementList({
  items,
  shiftId,
  showPerson,
}: {
  items: Agreement[];
  /** Смена, на которой отмечают итог (открытый разбор). */
  shiftId?: string;
  showPerson?: boolean;
}) {
  const access = useAdminAccess();
  const { data: status } = useQuery(audioStatusQuery);
  const { run, busy } = useAudioAction();
  const { confirm, confirmDialog } = useConfirm();
  const mark = (a: Agreement, s: Agreement["status"]) =>
    run("audio_agreement_mark", { p_id: a.id, p_status: s, p_recording: shiftId ?? null });
  const remove = async (a: Agreement) => {
    if (await confirm({ title: "Удалить договорённость?", description: a.text }))
      await run("audio_agreement_delete", { p_id: a.id }, "Договорённость удалена");
  };
  return (
    <>
      <ul className="divide-y rounded-lg border bg-background">
        {items.map((a) => (
          <li key={a.id} className="flex flex-wrap items-start gap-3 p-4 text-sm">
            <div className="min-w-0 flex-1 basis-64 space-y-1">
              <p className="flex flex-wrap items-center gap-2">
                <StatusChip tone={AGREEMENT_STATUS[a.status].tone}>
                  {AGREEMENT_STATUS[a.status].label}
                </StatusChip>
                {showPerson && (
                  <span className="font-medium">{a.trainer_name || "Сотрудник не указан"}</span>
                )}
              </p>
              <p className="whitespace-pre-line">{a.text}</p>
              <p className="text-xs text-muted-foreground">
                {a.recording_id === shiftId ? (
                  "Эта смена"
                ) : !hasRight(access, "audio.shifts") ? (
                  `Смена ${formatDate(a.day_date)}`
                ) : (
                  <Link
                    to="/audio/shifts/$shiftId"
                    params={{ shiftId: a.recording_id }}
                    className="text-link underline-offset-2 hover:underline"
                  >
                    Смена {formatDate(a.day_date)}
                  </Link>
                )}
                {a.dialog_start_s !== null && ` · разговор ${formatStamp(a.dialog_start_s)}`}
                {a.created_by_name && ` · автор — ${a.created_by_name}`}
                {a.resolved_at &&
                  ` · итог ${formatDate(a.resolved_at)}${a.resolved_by_name && `, ${a.resolved_by_name}`}`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {status?.can_view_all && a.status === "open" && a.recording_id !== shiftId && (
                <>
                  <Button size="xs" disabled={busy} onClick={() => void mark(a, "done")}>
                    Выполнено
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void mark(a, "missed")}
                  >
                    Не выполнено
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    title="Договорённость потеряла смысл"
                    disabled={busy}
                    onClick={() => void mark(a, "cancelled")}
                  >
                    Снять
                  </Button>
                </>
              )}
              {status?.can_view_all && a.status !== "open" && (
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void mark(a, "open")}
                >
                  Вернуть
                </Button>
              )}
              {(status?.can_view_all || (a.mine && a.status === "open")) && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Удалить договорённость"
                  disabled={busy}
                  onClick={() => void remove(a)}
                >
                  <Trash2 className="text-destructive" />
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {confirmDialog}
    </>
  );
}

const NONE = "none";

export function AgreementForm({
  shiftId,
  startedAt,
  dialogs,
}: {
  shiftId: string;
  startedAt: string;
  dialogs: Dialog[];
}) {
  const { run, busy } = useAudioAction();
  const [text, setText] = useState("");
  const [dialog, setDialog] = useState(NONE);
  const add = async () => {
    const r = await run(
      "audio_agreement_add",
      { p_recording: shiftId, p_text: text, p_dialog: dialog === NONE ? null : dialog },
      "Договорённость записана",
    );
    if (!r) return;
    setText("");
    setDialog(NONE);
  };
  return (
    <form
      className="flex flex-wrap items-end gap-3 rounded-lg border bg-background p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <FormField label="О чём договорились" className="min-w-0 flex-1 basis-72">
        <Input
          value={text}
          maxLength={2000}
          placeholder="Например: в каждом разговоре спрашивать про цель занятий"
          onChange={(e) => setText(e.target.value)}
        />
      </FormField>
      {dialogs.length > 0 && (
        <FormField label="По разговору" className="w-full sm:w-60">
          <Select value={dialog} onValueChange={setDialog}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Не привязывать</SelectItem>
              {dialogs.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {clockAt(startedAt, d.start_s)} · {DIALOG_TYPE[d.type].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      )}
      <Button type="submit" disabled={busy || text.trim().length < 3}>
        Записать
      </Button>
    </form>
  );
}
