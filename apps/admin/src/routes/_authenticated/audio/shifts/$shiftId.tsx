import { useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";

import { AdminShell } from "@/components/admin-shell";
import { KpiGrid } from "@/components/analytics/parts";
import { AgreementForm, AgreementList } from "@/components/audio/agreements";
import { Deck, type DeckHandle } from "@/components/audio/deck";
import { DialogCard } from "@/components/audio/dialog-card";
import { ReviewCard } from "@/components/audio/review-card";
import { AudioCard, ScoreBar } from "@/components/audio/parts";
import { ShiftActions } from "@/components/audio/shift-actions";
import { AudioShiftPageSkeleton } from "@/components/page-skeletons";
import { CardSkeleton } from "@/components/skeletons";
import { Button } from "@/components/ui/button";
import { InfoNote } from "@/components/ui/form-field";
import { StatTile } from "@/components/ui/stat-tile";
import { StatusChip } from "@/components/ui/status-chip";
import { audioFileUrl, audioReportQuery, audioStatusQuery } from "@/lib/audio/data";
import {
  canPlayRecording,
  clockAt,
  formatDuration,
  formatShare,
  formatUsd,
  inFlight,
  recordingStatus,
  weekdayOf,
  type Report,
  type ShiftSummary,
} from "@/lib/audio/logic";
import { formatDate, formatNumber } from "@/lib/format";
import { AUDIO_SHIFTS_URL } from "@/lib/nav-sections";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/audio/shifts/$shiftId")({
  head: () => ({ meta: [{ title: "Разбор смены — Аудиоаналитика — Base40 Admin" }] }),
  pendingComponent: AudioShiftPageSkeleton,
  component: AudioShiftPage,
});

function AudioShiftPage() {
  const { shiftId } = Route.useParams();
  const { data, isLoading } = useQuery(audioReportQuery(shiftId));
  return (
    <AdminShell title="Разбор смены">
      {data ? (
        <ShiftReport key={shiftId} report={data} />
      ) : isLoading ? (
        <CardSkeleton rows={7} />
      ) : (
        <InfoNote variant="empty" className="space-y-2">
          <p>Смена не найдена или закрыта для вас.</p>
          <Button asChild size="sm" variant="outline">
            <Link to={AUDIO_SHIFTS_URL}>Все смены</Link>
          </Button>
        </InfoNote>
      )}
    </AdminShell>
  );
}

function ShiftReport({ report }: { report: Report }) {
  const { recording: r, summary } = report;
  const { data: status } = useQuery(audioStatusQuery);
  const navigate = useNavigate();
  const deck = useRef<DeckHandle>(null);
  const [playable, setPlayable] = useState(true);
  useEffect(() => setPlayable(canPlayRecording()), []);

  const serviceUrl = status?.service_url;
  const loadUrl = useCallback(async () => {
    if (!serviceUrl) throw new Error("Сервис обработки ещё не подключён — звук недоступен");
    return audioFileUrl(serviceUrl, r.id);
  }, [serviceUrl, r.id]);
  const onPlay = r.has_audio ? (s: number) => deck.current?.play(s) : undefined;

  const shown = report.dialogs.filter((d) => d.type !== "irrelevant");
  const chip = recordingStatus(r);
  const conversion = report.dialogs_total ? report.sales_count / report.dialogs_total : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Link
            to={AUDIO_SHIFTS_URL}
            className="inline-flex items-center gap-1 text-sm text-link underline-offset-2 hover:underline"
          >
            <ArrowLeft className="size-4" />
            Все смены
          </Link>
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
            {formatDate(r.date)}, {weekdayOf(r.date)}
            <StatusChip tone={chip.tone}>{chip.label}</StatusChip>
            {r.reviewed_at && <StatusChip tone="positive">Разобрано</StatusChip>}
          </h2>
          <p className="text-sm text-muted-foreground">
            {r.trainer_name || "Сотрудник не указан"} · {r.studio_name} · с {clockAt(r.created_at)}
            {r.total_duration_s !== null && ` · запись ${formatDuration(r.total_duration_s)}`}
          </p>
        </div>
        {status?.can_manage && (
          <ShiftActions
            shift={r}
            full
            onDeleted={() => void navigate({ to: AUDIO_SHIFTS_URL, replace: true })}
          />
        )}
      </div>

      {inFlight(r) && r.status !== "recording" && (
        <InfoNote variant="info">
          Смена разбирается{r.status_detail && `: ${r.status_detail}`}. Страница обновится сама
          {report.dialogs.length > 0 && ", пока показан прежний разбор"}.
        </InfoNote>
      )}
      {r.status === "error" && <InfoNote variant="warning">{r.status_detail}</InfoNote>}
      {summary?.error && <InfoNote variant="warning">{summary.error}</InfoNote>}
      {r.has_audio && !playable && (
        <InfoNote variant="warning">
          Этот браузер не воспроизводит формат записи (Ogg Opus). Откройте разбор в Chrome, Edge или
          Firefox.
        </InfoNote>
      )}

      {report.carried.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">С прошлой смены — проверьте перед разбором</h3>
          <AgreementList items={report.carried} shiftId={r.id} />
        </section>
      )}

      {(r.status === "done" || report.dialogs.length > 0) && (
        <>
          <KpiGrid cols={4}>
            <StatTile label="Конверсия" value={formatShare(conversion)} />
            <StatTile label="Продаж" value={report.sales_count} />
            <StatTile label="Разговоров с клиентами" value={report.dialogs_total} />
            <StatTile label="Чистой речи" value={formatDuration(r.speech_duration_s)} />
          </KpiGrid>
          {r.cost_usd != null && (
            <p className="text-xs text-muted-foreground">
              Обработка — {formatUsd(r.cost_usd)}: распознано {formatDuration(r.asr_seconds)} речи,
              обращений к модели — {formatNumber(r.llm_calls ?? 0)} (
              {formatNumber(r.llm_input_tokens ?? 0)} вх. / {formatNumber(r.llm_output_tokens ?? 0)}{" "}
              исх. токенов).
            </p>
          )}
          {r.status === "done" && r.status_detail && status?.can_manage && (
            <p className="text-xs text-muted-foreground">Как прошёл разбор: {r.status_detail}.</p>
          )}
          {report.metrics.length > 0 && (
            <AudioCard title="Оценки за смену">
              <ul className="grid gap-x-8 gap-y-2 md:grid-cols-2">
                {report.metrics.map((m) => (
                  <li key={m.metric_id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate" title={m.name}>
                      {m.name} <span className="text-muted-foreground">×{m.triggered}</span>
                    </span>
                    {m.avg_score === null ? (
                      <span className="text-muted-foreground">не сработала</span>
                    ) : (
                      <ScoreBar score={m.avg_score} scale={m.scale_max} />
                    )}
                  </li>
                ))}
              </ul>
            </AudioCard>
          )}
          {summary && <SummaryBlocks s={summary} />}
        </>
      )}

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Договорённости</h3>
        <p className="text-xs text-muted-foreground">
          Одна конкретная вещь, которую сотрудник сделает в следующую смену, — она сама появится
          вверху её разбора.
        </p>
        {report.agreements.length > 0 && <AgreementList items={report.agreements} shiftId={r.id} />}
        <AgreementForm shiftId={r.id} startedAt={r.created_at} dialogs={shown} />
      </section>

      {r.status !== "recording" && r.status !== "uploaded" && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">
            Разговоры{shown.length > 0 && ` · ${shown.length}`}
          </h3>
          {shown.length === 0 ? (
            <InfoNote variant="empty">
              {report.dialogs.length > 0
                ? `Найдено разговоров: ${report.dialogs.length}, но все они личные или служебные — метрики к таким не применяются.`
                : r.status === "done"
                  ? "Разговоров в записи не нашлось."
                  : "Разговоры появятся после разбора."}
            </InfoNote>
          ) : (
            <ul className="divide-y rounded-lg border bg-background">
              {shown.map((d) => (
                <DialogCard
                  key={d.id}
                  dialog={d}
                  startedAt={r.created_at}
                  votes={report.feedback.filter((v) => v.dialog_id === d.id)}
                  onPlay={onPlay}
                />
              ))}
            </ul>
          )}
        </section>
      )}

      {r.status === "done" && (
        <ReviewCard key={r.reviewed_at ?? "none"} shift={r} canMark={!!status?.can_view_all} />
      )}

      {r.has_audio && (
        <Deck
          ref={deck}
          dialogs={report.dialogs}
          totalDuration={r.total_duration_s}
          loadUrl={loadUrl}
        />
      )}
    </div>
  );
}

const BLOCKS: { key: keyof ShiftSummary; title: string; className: string }[] = [
  { key: "top_deviations", title: "Главные отклонения", className: "border-rose-200 bg-rose-50" },
  { key: "highlights", title: "Удачные моменты", className: "border-emerald-200 bg-emerald-50" },
  {
    key: "recommendations",
    title: "Рекомендации менеджеру",
    className: "border-blue-200 bg-blue-50",
  },
  { key: "script_suggestions", title: "Предложения по скрипту", className: "bg-background" },
];

function SummaryBlocks({ s }: { s: ShiftSummary }) {
  const blocks = BLOCKS.flatMap((b) => {
    const items = s[b.key];
    return Array.isArray(items) && items.length > 0 ? [{ ...b, items }] : [];
  });
  if (!blocks.length) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">Итоги смены</h3>
      <div className="grid items-start gap-3 md:grid-cols-2">
        {blocks.map((b) => (
          <div key={b.key} className={cn("rounded-lg border p-4 text-sm", b.className)}>
            <h4 className="font-semibold">{b.title}</h4>
            <ul className="mt-2 list-disc space-y-1 pl-4">
              {b.items.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
