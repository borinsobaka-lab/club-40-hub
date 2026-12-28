import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import { useRememberedState } from "@/hooks/use-remembered-state";
import { AdminShell } from "@/components/admin-shell";
import { PersonFilter, ScoreBar, StudioFilter } from "@/components/audio/parts";
import { ShiftActions } from "@/components/audio/shift-actions";
import { DataPagination } from "@/components/data-pagination";
import { AudioShiftsPageSkeleton } from "@/components/page-skeletons";
import { CardSkeleton } from "@/components/skeletons";
import { TableToolbar, ToolbarReset } from "@/components/table-toolbar";
import { Button } from "@/components/ui/button";
import { InfoNote } from "@/components/ui/form-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusChip } from "@/components/ui/status-chip";
import { audioDaysQuery, audioStatusQuery } from "@/lib/audio/data";
import {
  clockAt,
  formatDuration,
  formatUsd,
  plural,
  recordingStatus,
  weekdayOf,
  type DayRow,
} from "@/lib/audio/logic";
import { formatDate, formatDateTime } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/audio/shifts/")({
  head: () => ({ meta: [{ title: "Смены — Аудиоаналитика — Base40 Admin" }] }),
  pendingComponent: AudioShiftsPageSkeleton,
  component: AudioShiftsPage,
});

const ALL = "all";
const STATUSES = [
  { value: ALL, label: "Все смены" },
  { value: "recording", label: "Идёт запись" },
  { value: "uploaded", label: "Ждут разбора" },
  { value: "work", label: "Разбираются" },
  { value: "to_review", label: "Не разобраны с сотрудником" },
  { value: "reviewed", label: "Разобраны с сотрудником" },
  { value: "error", label: "С ошибкой" },
];

function AudioShiftsPage() {
  const [studio, setStudio] = useRememberedState<string | null>("audio-shifts", "studio", null);
  const [trainer, setTrainer] = useRememberedState<string | null>("audio-shifts", "trainer", null);
  const [state, setState] = useRememberedState<string>("audio-shifts", "status", ALL);
  const filter = { studio, trainer, status: state };
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const { data: status } = useQuery(audioStatusQuery);
  const { data, isLoading } = useQuery(
    audioDaysQuery({
      ...filter,
      status: filter.status === ALL ? null : filter.status,
      page,
      pageSize,
    }),
  );
  const change = (patch: Partial<typeof filter>) => {
    if (patch.studio !== undefined) setStudio(patch.studio);
    if (patch.trainer !== undefined) setTrainer(patch.trainer);
    if (patch.status !== undefined) setState(patch.status);
    setPage(1);
  };
  const filtered = !!filter.studio || !!filter.trainer || filter.status !== ALL;
  const manage = !!status?.can_manage;
  return (
    <AdminShell title="Смены">
      <div className="space-y-3">
        <TableToolbar>
          <StudioFilter value={filter.studio} onChange={(studio) => change({ studio })} />
          <PersonFilter value={filter.trainer} onChange={(trainer) => change({ trainer })} />
          <Select value={filter.status} onValueChange={(s) => change({ status: s })}>
            <SelectTrigger className="w-60" aria-label="Состояние">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUSES.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <ToolbarReset
            active={filtered}
            onReset={() => change({ studio: null, trainer: null, status: ALL })}
          />
        </TableToolbar>
        {manage && status && !status.service_online && (
          <InfoNote variant="warning">
            Сервис обработки не на связи: смены копятся, но не разбираются. Подробнее — в
            «Настройках».
          </InfoNote>
        )}
        {manage && !!data?.waiting && (
          <InfoNote variant="info">
            {data.waiting} {plural(data.waiting, "смена ждёт", "смены ждут", "смен ждут")} разбора.
            Он не запускается сам: нажмите «Разобрать» у тех смен, которые нужны, — за остальные
            платить не придётся.
          </InfoNote>
        )}
        {isLoading ? (
          <CardSkeleton rows={6} />
        ) : !data?.rows.length ? (
          <InfoNote variant="empty">
            {filtered
              ? "Ничего не найдено"
              : status && !status.can_view_all && !status.trainer_id
                ? "Ваша учётная запись не связана с сотрудником — попросите администратора выбрать вас в «Настройках» раздела"
                : "Смен пока нет: они появляются, когда на ресепшене запускают запись"}
          </InfoNote>
        ) : (
          <div className="rounded-lg border bg-background">
            <ul className="divide-y">
              {data.rows.map((r) => (
                <ShiftRow key={r.id} r={r} manage={manage} />
              ))}
            </ul>
            <DataPagination
              page={page}
              pageCount={Math.max(1, Math.ceil(data.total / pageSize))}
              pageSize={pageSize}
              total={data.total}
              setPage={setPage}
              setPageSize={(n) => {
                setPageSize(n);
                setPage(1);
              }}
            />
          </div>
        )}
      </div>
    </AdminShell>
  );
}

function ShiftRow({ r, manage }: { r: DayRow; manage: boolean }) {
  const status = recordingStatus(r);
  const openable = r.status === "done" || r.dialogs_total > 0;
  return (
    <li className="flex flex-wrap items-start gap-x-6 gap-y-3 p-4 text-sm">
      <div className="w-32 shrink-0">
        <p className="font-semibold tabular-nums">{formatDate(r.date)}</p>
        <p className="text-xs text-muted-foreground">
          {weekdayOf(r.date)}, с {clockAt(r.created_at)}
        </p>
      </div>
      <div className="min-w-0 flex-1 basis-72 space-y-1.5">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{r.trainer_name || "Сотрудник не указан"}</span>
          <span className="text-muted-foreground">{r.studio_name}</span>
          <StatusChip tone={status.tone}>{status.label}</StatusChip>
          {r.reviewed_at && <StatusChip tone="positive">Разобрано</StatusChip>}
        </p>
        <p className="text-xs text-muted-foreground">
          {[
            r.total_duration_s !== null &&
              `запись ${formatDuration(r.total_duration_s)}` +
                (r.speech_duration_s !== null
                  ? `, речи ${formatDuration(r.speech_duration_s)}`
                  : ""),
            r.status === "done" &&
              `${r.dialogs_total} ${plural(r.dialogs_total, "разговор", "разговора", "разговоров")}, продаж — ${r.sales_count}`,
            r.cost_usd != null && `обработка ${formatUsd(r.cost_usd)}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {r.status !== "done" && r.status_detail && (
          <p className="text-xs break-words text-muted-foreground">{r.status_detail}</p>
        )}
        {r.stale && (
          <p className="text-xs text-rose-600">
            Без движения с {formatDateTime(r.status_changed_at)}
            {manage &&
              (r.status === "recording"
                ? " — завершите запись вручную, если смена закончилась."
                : " — запустите разбор заново.")}
          </p>
        )}
        {r.metrics.some((m) => m.avg_score !== null) && (
          <ul className="flex flex-wrap gap-x-6 gap-y-1 pt-1">
            {r.metrics.map(
              (m) =>
                m.avg_score !== null && (
                  <li key={m.metric_id} className="flex items-center gap-2 text-xs">
                    <ScoreBar score={m.avg_score} scale={m.scale_max} />
                    {m.name}
                    <span
                      className="text-muted-foreground"
                      title="Сколько разговоров оценено этой метрикой"
                    >
                      ×{m.triggered}
                    </span>
                  </li>
                ),
            )}
          </ul>
        )}
      </div>
      {openable || manage ? (
        manage ? (
          <ShiftActions shift={r}>{openable && <OpenButton id={r.id} />}</ShiftActions>
        ) : (
          <OpenButton id={r.id} />
        )
      ) : null}
    </li>
  );
}

function OpenButton({ id }: { id: string }) {
  return (
    <Button asChild size="sm">
      <Link to="/audio/shifts/$shiftId" params={{ shiftId: id }}>
        Открыть разбор
      </Link>
    </Button>
  );
}
