import { useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, Loader2, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "@/components/admin-shell";
import { AppKeyCard } from "@/components/audio/app-key-card";
import { AudioCard } from "@/components/audio/parts";
import { useConfirm } from "@/components/confirm-dialog";
import { AudioAppPageSkeleton } from "@/components/page-skeletons";
import { CardSkeleton } from "@/components/skeletons";
import { Button } from "@/components/ui/button";
import { FormField, InfoNote } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StatusChip } from "@/components/ui/status-chip";
import {
  AUDIO_KEY,
  audioReleasesQuery,
  audioStatusQuery,
  uploadRelease,
  useAudioAction,
} from "@/lib/audio/data";
import { formatSize, PLATFORM, releaseFilesError, type Release } from "@/lib/audio/logic";
import { formatDateTime } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/audio/app")({
  head: () => ({ meta: [{ title: "Приложение — Аудиоаналитика — Base40 Admin" }] }),
  pendingComponent: AudioAppPageSkeleton,
  component: AudioAppPage,
});

function AudioAppPage() {
  return (
    <AdminShell title="Приложение записи">
      <div className="max-w-4xl space-y-4">
        <InfoNote>
          Приложение стоит на компьютере ресепшена и пишет смену. Выложенную здесь версию оно найдёт
          само в течение часа — появится кнопка «Обновить и перезапустить», обходить клубы не нужно.
        </InfoNote>
        <UploadCard />
        <Releases />
        <AppKeyCard />
      </div>
    </AdminShell>
  );
}

function FilePick({
  label,
  accept,
  file,
  disabled,
  onPick,
}: {
  label: string;
  accept: string;
  file: File | null;
  disabled: boolean;
  onPick: (f: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <FormField label={label} htmlFor={null}>
      <input
        ref={input}
        type="file"
        accept={accept}
        className="hidden"
        aria-label={label}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onPick(f);
        }}
      />
      <div className="flex min-w-0 items-center gap-2">
        <Button variant="outline" disabled={disabled} onClick={() => input.current?.click()}>
          <FileUp />
          Выбрать
        </Button>
        <span className="truncate text-sm text-muted-foreground" title={file?.name}>
          {file ? file.name : "не выбран"}
        </span>
      </div>
    </FormField>
  );
}

function UploadCard() {
  const qc = useQueryClient();
  const { data: status } = useQuery(audioStatusQuery);
  const [platform, setPlatform] = useState<Release["platform"]>("darwin");
  const [archive, setArchive] = useState<File | null>(null);
  const [signature, setSignature] = useState<File | null>(null);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const p = PLATFORM[platform];

  if (status && !status.service_url)
    return (
      <InfoNote variant="warning">
        Сервис обработки ещё не подключён — выложить сборку пока некуда. Состояние сервиса — в{" "}
        <Link to="/audio/settings" className="underline">
          «Настройках»
        </Link>
        .
      </InfoNote>
    );

  const submit = async () => {
    const error = releaseFilesError(platform, archive?.name ?? null, signature?.name ?? null);
    if (error || !archive || !signature || !status?.service_url)
      return toast.error(error ?? "Сервис не подключён");
    setBusy(true);
    try {
      const r = await uploadRelease(status.service_url, { platform, archive, signature, notes });
      toast.success(`Версия ${r.version} для ${p.label} выложена`);
      setArchive(null);
      setSignature(null);
      setNotes("");
      await qc.invalidateQueries({ queryKey: [AUDIO_KEY, "releases"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось выложить сборку");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AudioCard
      title="Выложить новую версию"
      aside={
        <SegmentedControl
          aria-label="Система"
          value={platform}
          onChange={(v) => {
            setPlatform(v);
            setArchive(null);
            setSignature(null);
          }}
          options={[
            { value: "darwin", label: "macOS" },
            { value: "windows", label: "Windows" },
          ]}
        />
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FilePick
          label={p.archive}
          accept={p.accept}
          file={archive}
          disabled={busy}
          onPick={setArchive}
        />
        <FilePick
          label="Подпись — тот же файл с .sig на конце"
          accept=".sig"
          file={signature}
          disabled={busy}
          onPick={setSignature}
        />
      </div>
      <FormField label="Что изменилось" hint="Увидят на ресепшене рядом с кнопкой обновления">
        <Input value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
      </FormField>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={busy || !archive || !signature} onClick={() => void submit()}>
          {busy ? <Loader2 className="animate-spin" /> : <Upload />}
          {busy ? "Загружается…" : "Выложить"}
        </Button>
        <span className="text-xs text-muted-foreground">
          Номер версии берётся из сборки и должен быть новым.
        </span>
      </div>
    </AudioCard>
  );
}

function Releases() {
  const { data = [], isLoading } = useQuery(audioReleasesQuery);
  const { run, busy } = useAudioAction();
  const { confirm, confirmDialog } = useConfirm();
  if (isLoading) return <CardSkeleton rows={2} />;
  if (!data.length) return <InfoNote variant="empty">Сборок пока нет</InfoNote>;
  const remove = async (r: Release) => {
    const ok = await confirm({
      title: `Удалить версию ${r.version} для ${PLATFORM[r.platform].label}?`,
      description:
        "Файл сборки сотрётся из хранилища. Установленные приложения продолжат работать.",
      confirmLabel: "Удалить",
    });
    if (ok) await run("audio_release_delete", { p_id: r.id }, "Сборка удалена");
  };
  return (
    <>
      <ul className="divide-y rounded-lg border bg-background">
        {data.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
            <div className="min-w-0 flex-1 basis-64 space-y-0.5">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-semibold tabular-nums">{r.version}</span>
                {PLATFORM[r.platform].label}
                <StatusChip tone={r.published ? "positive" : "neutral"}>
                  {r.published ? "Раздаётся" : "Снята"}
                </StatusChip>
              </p>
              {r.notes && <p>{r.notes}</p>}
              <p className="text-xs text-muted-foreground">
                {formatSize(r.size_bytes)} · {formatDateTime(r.created_at)}
                {r.created_by_name && ` · ${r.created_by_name}`}
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run("audio_release_publish", { p_id: r.id, p_published: !r.published })
              }
            >
              {r.published ? "Снять" : "Раздавать"}
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Удалить версию ${r.version}`}
              disabled={busy}
              onClick={() => void remove(r)}
            >
              <Trash2 className="text-destructive" />
            </Button>
          </li>
        ))}
      </ul>
      {confirmDialog}
    </>
  );
}
