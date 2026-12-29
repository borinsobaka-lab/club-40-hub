import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";

import { useAdminAccess } from "@/hooks/use-admin-access";
import { useRememberedState } from "@/hooks/use-remembered-state";
import { AdminShell } from "@/components/admin-shell";
import { EmptyBlock, KpiGrid, TableCard } from "@/components/analytics/parts";
import { Diff, PersonFilter, ScoreBar, StudioFilter } from "@/components/audio/parts";
import { ChartArea, ChartPanel, TrendPlot } from "@/components/dashboard/chart-panel";
import { DateRangeFilter } from "@/components/date-range-filter";
import {
  AudioDashboardBodySkeleton,
  AudioDashboardPageSkeleton,
} from "@/components/page-skeletons";
import { TableToolbar } from "@/components/table-toolbar";
import { Button } from "@/components/ui/button";
import { FieldHint } from "@/components/ui/field-hint";
import { InfoNote } from "@/components/ui/form-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { hasRight } from "@/lib/admin-access";
import { audioStatusQuery, audioSummaryQuery } from "@/lib/audio/data";
import {
  diffOf,
  formatDuration,
  formatScore,
  formatShare,
  formatUsd,
  PERIOD_PRESETS,
  presetPeriod,
  type PeriodMetric,
  type PeriodPreset,
  type Summary,
} from "@/lib/audio/logic";
import { formatDate, formatNumber, todayISO } from "@/lib/format";
import { AUDIO_SHIFTS_URL } from "@/lib/nav-sections";

export const Route = createFileRoute("/_authenticated/audio/")({
  head: () => ({ meta: [{ title: "Аудиоаналитика — Base40 Admin" }] }),
  pendingComponent: AudioDashboardPageSkeleton,
  component: AudioDashboardPage,
});

const localDate = (iso: string) => new Date(`${iso}T00:00:00`);

/** Растёт менеджер или проседает: каждый показатель — рядом с прошлым периодом. */
function AudioDashboardPage() {
  const [preset, setPreset] = useState<PeriodPreset | "custom">("30");
  const [period, setPeriod] = useState(() => presetPeriod("30", todayISO()));
  const [studio, setStudio] = useRememberedState<string | null>("audio", "studio", null);
  const [trainer, setTrainer] = useRememberedState<string | null>("audio", "trainer", null);
  const { data, isLoading, isError } = useQuery(audioSummaryQuery({ ...period, studio, trainer }));
  return (
    <AdminShell title="Аудиоаналитика">
      <div className="space-y-3">
        <TableToolbar>
          <SegmentedControl
            aria-label="Период"
            value={preset as PeriodPreset}
            onChange={(p) => {
              setPreset(p);
              setPeriod(presetPeriod(p, todayISO()));
            }}
            options={PERIOD_PRESETS}
          />
          <DateRangeFilter
            placeholder="Период"
            showLabel={false}
            value={{ from: localDate(period.from), to: localDate(period.to) }}
            onChange={(r) => {
              if (!r?.from) {
                setPreset("30");
                return setPeriod(presetPeriod("30", todayISO()));
              }
              setPreset("custom");
              setPeriod({
                from: format(r.from, "yyyy-MM-dd"),
                to: format(r.to ?? r.from, "yyyy-MM-dd"),
              });
            }}
          />
          <StudioFilter value={studio} onChange={setStudio} />
          <PersonFilter value={trainer} onChange={setTrainer} />
        </TableToolbar>
        {isLoading ? (
          <AudioDashboardBodySkeleton />
        ) : isError || !data ? (
          <InfoNote variant="warning">Не удалось загрузить показатели. Обновите страницу.</InfoNote>
        ) : "unlinked" in data ? (
          <InfoNote variant="info" className="max-w-2xl text-sm">
            Ваша учётная запись не связана с сотрудником, поэтому показать ваши смены нельзя.
            Попросите администратора выбрать вас в «Аудиоаналитика» → «Настройки».
          </InfoNote>
        ) : (
          <Body s={data} />
        )}
      </div>
    </AdminShell>
  );
}

function Tile({
  label,
  tip,
  value,
  note,
  diff,
  goodWhenUp,
}: {
  label: string;
  tip?: string;
  value: string;
  note?: string;
  diff: ReturnType<typeof diffOf>;
  goodWhenUp?: boolean;
}) {
  return (
    <div className="min-w-0 rounded-lg border bg-background px-4 py-3">
      <p className="flex items-center gap-1 text-sm font-medium text-muted-foreground">
        <span className="truncate">{label}</span>
        {tip && <FieldHint>{tip}</FieldHint>}
      </p>
      <p className="mt-0.5 truncate text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
        <Diff value={diff} goodWhenUp={goodWhenUp} />
        {note}
      </p>
    </div>
  );
}

function Body({ s }: { s: Summary }) {
  const { data: status } = useQuery(audioStatusQuery);
  const access = useAdminAccess();
  const { totals: t, previous: p } = s;
  if (t.shifts === 0)
    return (
      <InfoNote variant="empty" className="space-y-2 text-sm">
        <p>За этот период разобранных смен нет.</p>
        {hasRight(access, "audio.shifts") && (
          <Button asChild size="sm" variant="outline">
            <Link to={AUDIO_SHIFTS_URL}>Открыть «Смены»</Link>
          </Button>
        )}
      </InfoNote>
    );
  return (
    <div className="space-y-3">
      <KpiGrid cols={4}>
        <Tile
          label="Конверсия"
          tip="Доля разговоров, которые закончились продажей. Сервисные и нерелевантные разговоры не считаются."
          value={formatShare(t.conversion)}
          diff={diffOf("share", t.conversion, p.conversion)}
        />
        <Tile
          label="Продаж"
          value={formatNumber(t.sales)}
          diff={diffOf("count", t.sales, p.sales)}
        />
        <Tile
          label="Разговоров"
          value={formatNumber(t.dialogs)}
          note={`речи ${formatDuration(t.speech_seconds)}`}
          diff={diffOf("count", t.dialogs, p.dialogs)}
        />
        <Tile
          label="Смен"
          value={formatNumber(t.shifts)}
          note={t.cost_usd != null ? `обработка ${formatUsd(t.cost_usd)}` : undefined}
          diff={diffOf("count", t.shifts, p.shifts)}
        />
      </KpiGrid>
      <p className="text-xs text-muted-foreground">
        Стрелки — к предыдущему периоду такой же длины: {formatDate(s.prev_from)} —{" "}
        {formatDate(s.prev_to)}.
      </p>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Trend
          title="Конверсия"
          tip="Доля продаж среди разговоров за день."
          max={100}
          format={(v) => `${Math.round(v)}%`}
          points={s.trend.map((d) => ({
            date: d.date,
            value: d.totals.conversion === null ? null : d.totals.conversion * 100,
          }))}
        />
        {s.metrics.map((m) => (
          <Trend
            key={m.metric_id}
            title={m.name}
            tip={`Средняя оценка за день по шкале до ${m.scale_max}.`}
            max={m.scale_max}
            format={(v) => `${formatScore(v)} из ${m.scale_max}`}
            points={s.trend.map((d) => ({ date: d.date, value: d.scores[m.metric_id] ?? null }))}
          />
        ))}
      </div>
      {status?.can_view_all && <People s={s} />}
      <TableCard title="Метрики за период">
        {s.metrics.length === 0 ? (
          <EmptyBlock>Метрики ни разу не сработали</EmptyBlock>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Метрика</TableHead>
                <TableHead className="text-right">Разговоров</TableHead>
                <TableHead>Средняя оценка</TableHead>
                <TableHead>К прошлому периоду</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {s.metrics.map((m) => (
                <TableRow key={m.metric_id}>
                  <TableCell className="font-medium">{m.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.triggered}</TableCell>
                  <TableCell>
                    <MetricScore m={m} />
                  </TableCell>
                  <TableCell>
                    <Diff value={diffOf("score", m.avg_score, m.prev_avg_score)} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </TableCard>
    </div>
  );
}

function MetricScore({ m }: { m: PeriodMetric }) {
  return m.avg_score === null ? (
    <span className="text-muted-foreground">не срабатывала</span>
  ) : (
    <ScoreBar score={m.avg_score} scale={m.scale_max} />
  );
}

function People({ s }: { s: Summary }) {
  return (
    <TableCard title="Сотрудники">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Сотрудник</TableHead>
            <TableHead className="text-right">Смен</TableHead>
            <TableHead className="text-right">Разговоров</TableHead>
            <TableHead className="text-right">Продаж</TableHead>
            <TableHead className="text-right">Конверсия</TableHead>
            <TableHead>Метрики</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {s.people.map((p) => (
            <TableRow key={p.trainer_id ?? p.name}>
              <TableCell className="font-medium">{p.name || "Не указан"}</TableCell>
              <TableCell className="text-right tabular-nums">{p.totals.shifts}</TableCell>
              <TableCell className="text-right tabular-nums">{p.totals.dialogs}</TableCell>
              <TableCell className="text-right tabular-nums">{p.totals.sales}</TableCell>
              <TableCell className="text-right tabular-nums">
                {formatShare(p.totals.conversion)}
              </TableCell>
              <TableCell>
                <ul className="space-y-1">
                  {p.metrics
                    .filter((m) => m.avg_score !== null)
                    .map((m) => (
                      <li key={m.metric_id} className="flex flex-wrap items-center gap-x-3">
                        <span className="w-48 truncate text-xs" title={m.name}>
                          {m.name}
                        </span>
                        <MetricScore m={m} />
                        {m.prev_avg_score !== null && (
                          <Diff value={diffOf("score", m.avg_score, m.prev_avg_score)} />
                        )}
                      </li>
                    ))}
                </ul>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableCard>
  );
}

function Trend({
  title,
  tip,
  max,
  format,
  points,
}: {
  title: string;
  tip: string;
  max: number;
  format: (v: number) => string;
  points: { date: string; value: number | null }[];
}) {
  const data = points.flatMap((p) => (p.value === null ? [] : [{ date: p.date, value: p.value }]));
  const last = data.at(-1);
  return (
    <ChartPanel title={title} tip={tip} summary={last && `последний день: ${format(last.value)}`}>
      <ChartArea height={160} loading={false} empty={data.length === 0}>
        <TrendPlot data={data} max={max} color="var(--brand)" format={format} />
      </ChartArea>
    </ChartPanel>
  );
}
