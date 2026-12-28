import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  MetricTable,
  type MetricColumn,
  type MetricRow,
} from "@/components/dashboard/metric-table";
import { EmployeePhoto } from "@/components/employee-photo";
import type { BoardExtraProps } from "@/components/manager/board";
import { StatusChip } from "@/components/ui/status-chip";
import { loadClassEntries, loadSalesHistory } from "@/lib/dashboard-data";
import { formatDate, formatNumber } from "@/lib/format";
import { trainerRows } from "@/lib/manager/coach";
import { coachVisitsQuery } from "@/lib/manager/coach-data";
import {
  TRIAL_DECISION_DAYS,
  entriesFrom,
  formatValue,
  monthOf,
  monthRange,
  monthTitle,
} from "@/lib/manager/logic";

const COLUMNS: MetricColumn[] = [
  { key: "classes", label: "Занятий", tip: "Проведённые групповые занятия." },
  { key: "avg", label: "Человек на занятии", tip: "Посещений на одно проведённое групповое." },
  {
    key: "cancelled",
    label: "Отменено",
    tip: "Сколько групповых клуб снял с расписания — от всех, что должны были пройти.",
  },
  {
    key: "trials",
    label: "Пробные → покупка",
    tip: `Кто пришёл к тренеру на пробное и купил абонемент в течение ${TRIAL_DECISION_DAYS} дней. Считаются пробные, у которых этот срок закончился в этом месяце.`,
  },
  { key: "personal", label: "Персональные", tip: "Проведённые персональные тренировки." },
  {
    key: "visit",
    label: "Было посещение",
    tip: "Когда старший тренер последний раз был на занятии — по вкладке «Посещения».",
  },
];

/** «Тренеры» старшего тренера: показатели месяца по каждому. */
export function CoachTrainers({ month, clubs, today }: BoardExtraProps) {
  const qc = useQueryClient();
  // Месяц не начался — показываем текущий: планировать удобнее по факту.
  const shown = month > today ? monthOf(today) : month;
  const range = monthRange(shown);
  const ids = clubs.map((c) => c.id);
  const visits = useQuery(coachVisitsQuery);
  const query = useQuery({
    queryKey: ["dashboard", ids.join(","), "coach-trainers", shown],
    queryFn: async () => {
      const [entries, history] = await Promise.all([
        loadClassEntries(ids, entriesFrom(shown), range.to),
        qc.fetchQuery({
          queryKey: ["dashboard", ids.join(","), "sales-history"],
          queryFn: () => loadSalesHistory(ids),
          staleTime: 60_000,
        }),
      ]);
      return { entries, sales: history.sales };
    },
    enabled: ids.length > 0,
    meta: { errorMessage: "Не удалось загрузить показатели тренеров" },
  });

  const rows = useMemo((): MetricRow[] => {
    if (!query.data) return [];
    return trainerRows(
      query.data.entries,
      query.data.sales,
      visits.data ?? [],
      { from: range.from, to: today < range.to ? today : range.to },
      query.dataUpdatedAt,
    ).map((r) => ({
      key: r.id,
      name: (
        <span className="inline-flex items-center gap-2.5">
          <EmployeePhoto value={r.photo} name={r.name} className="size-8 shrink-0 text-xs" />
          {r.name}
        </span>
      ),
      values: {
        name: r.name,
        classes: r.classes,
        avg: r.avg,
        cancelled: r.cancelledPct,
        trials: r.trialPct,
        personal: r.personal,
        visit: r.lastVisit,
      },
      cells: {
        classes: formatNumber(r.classes),
        avg: r.avg === null ? undefined : formatValue(r.avg, "num"),
        cancelled:
          r.cancelled > 0
            ? `${formatNumber(r.cancelled)} из ${formatNumber(r.planned)}`
            : formatNumber(0),
        trials: r.trials ?? undefined,
        personal: formatNumber(r.personal),
        visit: r.lastVisit ? (
          formatDate(r.lastVisit)
        ) : (
          <StatusChip tone="warning" size="sm">
            Не было
          </StatusChip>
        ),
      },
    }));
  }, [query.data, query.dataUpdatedAt, visits.data, range.from, range.to, today]);

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">
        Тренеры{" "}
        <span className="text-sm font-normal text-muted-foreground">
          {monthTitle(shown).toLowerCase()}
        </span>
      </h2>
      {/* Таблица без своего фона — на белой карточке, как в дашборде. */}
      <div className="overflow-hidden rounded-lg border bg-background p-2 sm:p-3">
        <MetricTable
          nameLabel="Тренер"
          columns={COLUMNS}
          rows={rows}
          loading={query.isLoading || visits.isLoading}
          error={query.isError}
          emptyText="Занятий в этом месяце ещё не было"
        />
      </div>
    </section>
  );
}
