import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "@/components/admin-shell";
import { useConfirm } from "@/components/confirm-dialog";
import { AudioMetricsPageSkeleton } from "@/components/page-skeletons";
import { CardSkeleton } from "@/components/skeletons";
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
import { FormField, InfoNote } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StatusChip } from "@/components/ui/status-chip";
import { Textarea } from "@/components/ui/textarea";
import { audioMetricsQuery, useAudioAction } from "@/lib/audio/data";
import { EXAMPLE_PROMPT, formatStamp, plural, type Metric } from "@/lib/audio/logic";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/audio/metrics")({
  head: () => ({ meta: [{ title: "Метрики — Аудиоаналитика — Base40 Admin" }] }),
  pendingComponent: AudioMetricsPageSkeleton,
  component: AudioMetricsPage,
});

function AudioMetricsPage() {
  const { data = [], isLoading } = useQuery(audioMetricsQuery);
  const [edit, setEdit] = useState<Metric | "new" | null>(null);
  return (
    <AdminShell
      title="Метрики"
      actions={
        <Button onClick={() => setEdit("new")}>
          <Plus />
          Добавить
        </Button>
      }
    >
      <div className="max-w-4xl space-y-3">
        <InfoNote>
          Главные оценки берутся из{" "}
          <Link to="/audio/script" className="text-link underline-offset-2 hover:underline">
            «Скрипта для ИИ»
          </Link>
          . Здесь видно, с какими из них спорят сотрудники, и можно добавить свою отдельную
          проверку. Чтобы применить правку к прошедшей смене, нажмите у неё «Пересчитать».
        </InfoNote>
        {isLoading ? (
          <CardSkeleton rows={4} />
        ) : data.length === 0 ? (
          <InfoNote variant="empty">Оценок пока нет — заполните «Скрипт для ИИ».</InfoNote>
        ) : (
          <>
            {!data.some((m) => m.active) && (
              <InfoNote variant="warning">
                Все метрики выключены — разговоры разбираются без оценок. Включите хотя бы одну.
              </InfoNote>
            )}
            {data.map((m) => (
              <MetricCard key={m.id} m={m} onEdit={() => setEdit(m)} />
            ))}
          </>
        )}
      </div>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="sm:max-w-3xl">
          {edit && (
            <MetricForm
              key={edit === "new" ? "new" : edit.id}
              m={edit === "new" ? null : edit}
              onClose={() => setEdit(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </AdminShell>
  );
}

function MetricCard({ m, onEdit }: { m: Metric; onEdit: () => void }) {
  const { run, busy } = useAudioAction();
  const { confirm, confirmDialog } = useConfirm();
  const [open, setOpen] = useState(false);
  const [votes, setVotes] = useState(false);
  const disagree = m.disagreements.length;
  const remove = async () => {
    const ok = await confirm({
      title: `Удалить метрику «${m.name}»?`,
      description: `${
        m.evaluations > 0
          ? `Вместе с ней исчезнут её оценки в прошлых разборах: ${m.evaluations}. `
          : ""
      }Чтобы просто не применять её дальше, выключите.`,
      confirmLabel: "Удалить",
    });
    if (ok) await run("audio_metric_delete", { p_id: m.id }, "Метрика удалена");
  };
  return (
    <section className="space-y-3 rounded-lg border bg-background p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">{m.name}</h2>
        <StatusChip tone={m.active ? "positive" : "neutral"}>
          {m.active ? "Включена" : "Выключена"}
        </StatusChip>
        {m.script_key && <StatusChip tone="info">Из скрипта</StatusChip>}
        <span className="text-xs text-muted-foreground">
          шкала до {m.scale_max} · оценок: {m.evaluations}
        </span>
        <div className="ml-auto flex items-center gap-1">
          {m.script_key ? (
            <Button asChild size="sm" variant="outline">
              <Link to="/audio/script">Открыть скрипт</Link>
            </Button>
          ) : (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void run("audio_metric_set_active", { p_id: m.id, p_active: !m.active })
                }
              >
                {m.active ? "Выключить" : "Включить"}
              </Button>
              <Button size="icon" variant="ghost" aria-label="Изменить" onClick={onEdit}>
                <Pencil />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Удалить"
                disabled={busy}
                onClick={() => void remove()}
              >
                <Trash2 className="text-destructive" />
              </Button>
            </>
          )}
        </div>
      </div>
      <p className={cn("whitespace-pre-line text-muted-foreground", !open && "line-clamp-4")}>
        {m.prompt}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Button size="inline" variant="link" onClick={() => setOpen(!open)}>
          {open ? "Свернуть" : "Показать целиком"}
        </Button>
        {disagree > 0 && (
          <Button size="inline" variant="link" onClick={() => setVotes(!votes)}>
            {disagree} {plural(disagree, "несогласие", "несогласия", "несогласий")}
          </Button>
        )}
        {m.agree > 0 && <span className="text-muted-foreground">согласий: {m.agree}</span>}
      </div>
      {votes && disagree > 0 && (
        <>
          <ul className="divide-y rounded-md border">
            {m.disagreements.map((d) => (
              <li key={d.id} className="space-y-0.5 p-3">
                <p className="text-xs text-muted-foreground">
                  <Link
                    to="/audio/shifts/$shiftId"
                    params={{ shiftId: d.recording_id }}
                    className="text-link underline-offset-2 hover:underline"
                  >
                    {formatDate(d.date)}
                    {d.start_s !== null && `, ${formatStamp(d.start_s)}`}
                  </Link>{" "}
                  · смена: {d.subject_name || "сотрудник не указан"}
                  {d.author_name && ` · возражение: ${d.author_name}`}
                </p>
                {d.comment && <p>{d.comment}</p>}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            Если с метрикой спорят разные люди на разных сменах, скорее всего, она сформулирована
            неточно — поправьте текст и пересчитайте смены.
          </p>
        </>
      )}
      {confirmDialog}
    </section>
  );
}

function MetricForm({ m, onClose }: { m: Metric | null; onClose: () => void }) {
  const { run, busy } = useAudioAction();
  const [name, setName] = useState(m?.name ?? "");
  const [prompt, setPrompt] = useState(m?.prompt ?? EXAMPLE_PROMPT);
  const [scale, setScale] = useState(String(m?.scale_max ?? 10));
  const save = async () => {
    if (!name.trim()) return toast.error("Укажите название");
    if (!prompt.trim()) return toast.error("Напишите, как оценивать разговор");
    const r = await run(
      "audio_metric_save",
      { p_id: m?.id ?? null, p_name: name, p_prompt: prompt, p_scale: Number(scale) },
      "Метрика сохранена",
    );
    if (r) onClose();
  };
  return (
    <DialogForm onSubmit={() => void save()}>
      <DialogHeader>
        <DialogTitle>{m ? "Метрика" : "Новая метрика"}</DialogTitle>
        <DialogDescription>
          Опишите, когда метрика применима, эталон и за что снижать оценку.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
          <FormField label="Название" required>
            <Input
              value={name}
              maxLength={200}
              placeholder="Качество продажи абонемента"
              onChange={(e) => setName(e.target.value)}
            />
          </FormField>
          <FormField label="Шкала" htmlFor={null}>
            <SegmentedControl
              aria-label="Шкала"
              value={scale}
              onChange={setScale}
              options={[
                { value: "5", label: "До 5" },
                { value: "10", label: "До 10" },
              ]}
            />
          </FormField>
        </div>
        <FormField label="Как оценивать" required>
          <Textarea rows={16} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        </FormField>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Отмена
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />}
          Сохранить
        </Button>
      </DialogFooter>
    </DialogForm>
  );
}
