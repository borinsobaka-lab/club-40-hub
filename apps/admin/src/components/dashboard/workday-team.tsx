import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { ChartPanel } from "@/components/dashboard/chart-panel";
import { MetricTable } from "@/components/dashboard/metric-table";
import { EmployeePhoto } from "@/components/employee-photo";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldHint } from "@/components/ui/field-hint";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusChip } from "@/components/ui/status-chip";
import type { StatusTone } from "@/components/ui/status-chip-styles";
import { WorkdayTagChips } from "@/components/workday/workday-tags";
import type { Studio } from "@/hooks/use-studios";
import { formatDate, formatNumber } from "@/lib/format";
import { paletteHex } from "@/lib/palette";
import { plural } from "@/lib/payroll";
import { cn } from "@/lib/utils";
import {
  useTbilisiClock,
  useWorkdayAccess,
  useWorkdayReport,
  useWorkdayTags,
  useWorkdayTeamDay,
} from "@/lib/workday/data";
import { formatCheckedAt, formatTimeRange, isSoon, type WorkdayTag } from "@/lib/workday/logic";
import {
  adminStats,
  clubDaySummary,
  onTimeRate,
  shiftDay,
  type ShiftAdmin,
  type WorkdayClubDay,
  type WorkdayDayItem,
  type WorkdayStatus,
} from "@/lib/workday/team";

/**
 * «Администраторы» — первый блок «Руководителю» (решение владельца
 * 2026-12-28): по клубам — кто на смене и как идёт рабочий день, дни
 * листаются; ниже за 7 / 30 / 90 дней — кто делает вовремя, что упускают по
 * тегам и по пунктам. Виден тем, кто правит «Рабочий день» клуба
 * (useWorkdayAccess): пока раздел закрыт для сотрудников — только
 * суперадминистратору. Расчёты — lib/workday/team.ts.
 */
export function WorkdayTeam({ clubs }: { clubs: Studio[] }) {
  const { canManage } = useWorkdayAccess();
  const own = clubs.filter(canManage);
  if (own.length === 0) return null;
  return <Team clubs={own} />;
}

const STATUS: Record<WorkdayStatus, { label: string; tone: StatusTone }> = {
  done: { label: "Сделано", tone: "positive" },
  late: { label: "С опозданием", tone: "warning" },
  missed: { label: "Не сделано", tone: "negative" },
  overdue: { label: "Просрочено", tone: "negative" },
  pending: { label: "Время ещё есть", tone: "neutral" },
};

const PERIODS = [
  { value: "7", label: "7 дней" },
  { value: "30", label: "30 дней" },
  { value: "90", label: "90 дней" },
];
type PeriodDays = "7" | "30" | "90";

const POINTS: [string, string, string] = ["пункт", "пункта", "пунктов"];

const longDay = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

function Team({ clubs }: { clubs: Studio[] }) {
  const now = useTbilisiClock();
  // null — «сегодня»: после полуночи блок сам переходит на новый день.
  const [picked, setPicked] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const day = picked && picked < now.day ? picked : now.day;
  const isToday = day === now.day;
  const ids = clubs.map((c) => c.id);
  const query = useWorkdayTeamDay(ids, day, now.day);
  const { data: tags = [] } = useWorkdayTags();
  const byClub = new Map((query.data ?? []).map((d) => [d.studio_id, d]));
  const go = (d: string) => setPicked(d >= now.day ? null : d);
  const openedClub = clubs.find((c) => c.id === opened);
  const openedDay = opened ? byClub.get(opened) : undefined;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2 px-0.5">
          <h2 className="flex items-center gap-1 text-sm font-semibold">
            Администраторы
            <FieldHint>
              «Рабочий день» клубов: кто на смене по «Графику» и какие пункты сделаны. Нажмите на
              клуб — все пункты, кто и когда отметил, вписанные результаты.
            </FieldHint>
          </h2>
          <span className="text-xs text-muted-foreground">
            {isToday ? "сегодня, " : ""}
            {longDay(day)}
          </span>
        </div>
        <div className="flex items-center gap-2 max-sm:w-full">
          <Button
            variant="outline"
            size="icon"
            aria-label="Предыдущий день"
            onClick={() => go(shiftDay(day, -1))}
          >
            <ChevronLeft />
          </Button>
          <Input
            type="date"
            className="w-40 max-sm:flex-1"
            aria-label="День"
            value={day}
            max={now.day}
            onChange={(e) => e.target.value && go(e.target.value)}
          />
          <Button
            variant="outline"
            size="icon"
            aria-label="Следующий день"
            disabled={isToday}
            onClick={() => go(shiftDay(day, 1))}
          >
            <ChevronRight />
          </Button>
          <Button variant="outline" disabled={isToday} onClick={() => setPicked(null)}>
            Сегодня
          </Button>
        </div>
      </div>

      {query.isLoading ? (
        <CardsSkeleton count={clubs.length} />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
          {clubs.map((c) => (
            <ClubCard
              key={c.id}
              name={c.name}
              data={byClub.get(c.id)}
              failed={query.isError}
              day={day}
              nowMinutes={isToday ? now.minutes : null}
              onOpen={() => setOpened(c.id)}
            />
          ))}
        </div>
      )}

      <Report clubs={clubs} today={now.day} tags={tags} />

      <Dialog open={!!openedClub && !!openedDay} onOpenChange={(o) => !o && setOpened(null)}>
        <DialogContent className="sm:max-w-2xl">
          {openedClub && openedDay && (
            <DayDetails
              name={openedClub.name}
              day={day}
              data={openedDay}
              tags={tags}
              nowMinutes={isToday ? now.minutes : null}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function CardsSkeleton({ count }: { count: number }) {
  return (
    <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="h-44 rounded-lg" />
      ))}
    </div>
  );
}

function Admins({ admins, isToday }: { admins: ShiftAdmin[]; isToday: boolean }) {
  if (admins.length === 0)
    return (
      <span className="text-sm text-muted-foreground">
        {isToday ? "Сегодня никого нет в графике" : "В графике никого не было"}
      </span>
    );
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      {admins.map((a) => (
        <span key={a.id} className="flex min-w-0 items-center gap-2 text-sm font-medium">
          <EmployeePhoto value={a.photo} name={a.name} className="size-8 shrink-0 text-xs" />
          <span className="truncate">{a.name}</span>
        </span>
      ))}
    </span>
  );
}

/** Полоса дня: вовремя, с опозданием, просрочено или не сделано; остаток — серый. */
function DayBar({ parts, total }: { parts: [number, string][]; total: number }) {
  return (
    <span className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden>
      {parts
        .filter(([n]) => n > 0)
        .map(([n, color]) => (
          <span key={color} className={color} style={{ width: `${(n / total) * 100}%` }} />
        ))}
    </span>
  );
}

function ClubCard({
  name,
  data,
  failed,
  day,
  nowMinutes,
  onOpen,
}: {
  name: string;
  data: WorkdayClubDay | undefined;
  failed: boolean;
  day: string;
  /** null — прошедший день. */
  nowMinutes: number | null;
  onOpen: () => void;
}) {
  const isToday = nowMinutes !== null;
  const card = "min-w-0 rounded-lg border bg-background p-3 text-left sm:p-4";
  if (!data)
    return (
      <div className={card}>
        <h3 className="truncate text-sm font-semibold">{name}</h3>
        <p className="mt-2 text-sm text-muted-foreground">
          {failed ? "Не удалось загрузить данные" : "Нет данных"}
        </p>
      </div>
    );
  const s = clubDaySummary(data.items, nowMinutes);
  const bad = s.overdue + s.missed;
  const problems = data.items.filter((i) => i.status === "overdue" || i.status === "missed");
  const body = (
    <>
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-semibold" title={name}>
          {name}
        </span>
        {!data.staff_visible && (
          <StatusChip title="«Рабочий день» этого клуба видит только руководство: откройте его сотрудникам в настройке пунктов">
            Закрыт для сотрудников
          </StatusChip>
        )}
      </span>
      <span className="mt-2 block">
        <Admins admins={data.admins} isToday={isToday} />
      </span>
      {s.total === 0 ? (
        <span className="mt-3 block text-sm text-muted-foreground">
          {data.tracked_from && day < data.tracked_from
            ? `Учёт ведётся с ${formatDate(data.tracked_from)}`
            : "Пунктов в этот день нет"}
        </span>
      ) : (
        <>
          <span className="mt-3 mb-1.5 flex items-baseline justify-between gap-2 text-sm">
            <span>
              Сделано{" "}
              <span className="font-semibold tabular-nums">
                {s.done + s.late} из {s.total}
              </span>
            </span>
            {isToday && s.pending > 0 && (
              <span className="text-xs text-muted-foreground tabular-nums">
                впереди {s.pending}
              </span>
            )}
          </span>
          <DayBar
            total={s.total}
            parts={[
              [s.done, "bg-emerald-500"],
              [s.late, "bg-amber-400"],
              [bad, "bg-rose-500"],
            ]}
          />
          <span className="mt-2.5 flex flex-wrap gap-1">
            {bad > 0 && (
              <StatusChip tone="negative">
                {isToday ? "Просрочено" : "Не сделано"}: {bad}
              </StatusChip>
            )}
            {s.soon > 0 && (
              <StatusChip className="bg-orange-100 text-orange-700">
                Меньше 15 минут: {s.soon}
              </StatusChip>
            )}
            {s.late > 0 && <StatusChip tone="warning">С опозданием: {s.late}</StatusChip>}
            {bad + s.late + s.soon === 0 && (
              <StatusChip tone="positive">
                {s.pending ? "Без просрочек" : "Всё сделано вовремя"}
              </StatusChip>
            )}
          </span>
          {problems.length > 0 && (
            <span className="mt-2.5 block space-y-1 text-xs text-muted-foreground">
              {problems.slice(0, 3).map((i) => (
                <span key={i.id} className="flex gap-2">
                  <span className="min-w-0 flex-1 truncate">{i.title}</span>
                  <span className="shrink-0 tabular-nums">{formatTimeRange(i)}</span>
                </span>
              ))}
              {problems.length > 3 && (
                <span className="block">
                  и ещё {problems.length - 3} {plural(problems.length - 3, POINTS)}
                </span>
              )}
            </span>
          )}
        </>
      )}
    </>
  );
  if (s.total === 0) return <div className={card}>{body}</div>;
  return (
    <button
      type="button"
      aria-label={`${name}: все пункты дня`}
      onClick={onOpen}
      className={cn(
        card,
        "flex cursor-pointer flex-col items-stretch justify-start transition-colors outline-none hover:border-foreground/20 focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      {body}
    </button>
  );
}

/** Все пункты дня клуба: состояние, кто и когда отметил, результат. */
function DayDetails({
  name,
  day,
  data,
  tags,
  nowMinutes,
}: {
  name: string;
  day: string;
  data: WorkdayClubDay;
  tags: WorkdayTag[];
  nowMinutes: number | null;
}) {
  // Пункты приходят по порядку блоков.
  const sections: { title: string; items: WorkdayDayItem[] }[] = [];
  for (const i of data.items) {
    const last = sections.at(-1);
    if (last?.title === i.section) last.items.push(i);
    else sections.push({ title: i.section, items: [i] });
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>{name}</DialogTitle>
        <DialogDescription className="first-letter:uppercase">{longDay(day)}</DialogDescription>
        <Admins admins={data.admins} isToday={nowMinutes !== null} />
      </DialogHeader>
      <DialogBody className="space-y-5">
        {sections.map((s, n) => (
          <section key={n} className="space-y-1">
            <h3 className="text-sm font-semibold">{s.title}</h3>
            <ul className="divide-y">
              {s.items.map((i) => {
                const soon =
                  nowMinutes !== null && i.status === "pending" && isSoon(i, false, nowMinutes);
                return (
                  <li key={i.id} className="space-y-1 py-2">
                    <div className="flex items-start gap-2 text-sm">
                      <span className="min-w-0 flex-1">{i.title}</span>
                      <StatusChip
                        tone={STATUS[i.status].tone}
                        className={soon ? "bg-orange-100 text-orange-700" : undefined}
                      >
                        {soon ? "Меньше 15 минут" : STATUS[i.status].label}
                      </StatusChip>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      {formatTimeRange(i) && (
                        <span className="tabular-nums">{formatTimeRange(i)}</span>
                      )}
                      {i.checked_at && (
                        <span>
                          отметка: {i.checked_by_name || "Сотрудник"},{" "}
                          {formatCheckedAt(i.checked_at)}
                        </span>
                      )}
                      <WorkdayTagChips ids={i.tag_ids} tags={tags} />
                    </div>
                    {i.result && (
                      <p className="rounded-md bg-muted/50 px-3 py-1.5 text-sm break-words whitespace-pre-wrap">
                        {i.result}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </DialogBody>
    </>
  );
}

const rateText = (rate: number | null) => (rate === null ? "—" : `${rate.toFixed(0)} %`);
const rateColor = (rate: number | null) =>
  rate === null ? "" : rate >= 90 ? "text-emerald-700" : rate < 70 ? "text-rose-600" : "";

const COLUMNS = [
  { key: "shifts", label: "Смен", tip: "Смены по «Графику», в которые были пункты рабочего дня." },
  {
    key: "rate",
    label: "Вовремя",
    tip: "Доля пунктов, отмеченных до конца их времени. От 90 % — хорошо, ниже 70 % — плохо.",
  },
  { key: "late", label: "С опозданием", tip: "Отмечены, но позже своего времени." },
  {
    key: "missed",
    label: "Не сделано",
    tip: "Так и не отмечены за день; сегодня — те, у которых время уже вышло.",
  },
  {
    key: "perShift",
    label: "Просрочек за смену",
    tip: "Опоздания и несделанные пункты в среднем за одну смену.",
  },
];

function Report({ clubs, today, tags }: { clubs: Studio[]; today: string; tags: WorkdayTag[] }) {
  const [period, setPeriod] = useState<PeriodDays>("7");
  const from = shiftDay(today, 1 - Number(period));
  const query = useWorkdayReport(
    clubs.map((c) => c.id),
    from,
    today,
  );
  const report = query.data;
  const admins = report ? adminStats(report.days) : [];
  const clubName = new Map(clubs.map((c) => [c.id, c.name]));
  const byTag = (report?.tags ?? [])
    .map((t) => ({ ...t, tag: tags.find((x) => x.id === t.tag_id), rate: onTimeRate(t) }))
    .filter((t) => t.tag)
    .sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101));
  const list = (children: ReactNode, empty: boolean) =>
    query.isLoading ? (
      <div className="space-y-3">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-5" />
        ))}
      </div>
    ) : query.isError || empty ? (
      <div className="flex min-h-24 items-center justify-center rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
        {query.isError ? "Не удалось загрузить данные" : "За эти дни данных ещё нет"}
      </div>
    ) : (
      children
    );

  return (
    <>
      <ChartPanel
        title="Кто делает вовремя"
        tip="За день отвечают администраторы, которые стояли на смене в «Графике» (двое на смене — день засчитан обоим). Дни без смены не считаются. Первыми — у кого доля «вовремя» ниже."
        summary={
          <SegmentedControl
            aria-label="Период анализа"
            value={period}
            onChange={setPeriod}
            options={PERIODS as { value: PeriodDays; label: string }[]}
          />
        }
      >
        <MetricTable
          nameLabel="Администратор"
          columns={COLUMNS}
          loading={query.isLoading}
          error={query.isError}
          emptyText="За эти дни смен с пунктами рабочего дня ещё не было"
          rows={admins.map((a) => ({
            key: a.id,
            name: (
              <span className="flex min-w-0 items-center gap-2">
                <EmployeePhoto value={a.photo} name={a.name} className="size-7 shrink-0 text-xs" />
                <span className="truncate">{a.name}</span>
              </span>
            ),
            cells: {
              shifts: formatNumber(a.shifts),
              rate: (
                <span className={cn("font-semibold", rateColor(a.rate))}>{rateText(a.rate)}</span>
              ),
              late: formatNumber(a.late),
              missed: <span className={a.missed ? "text-rose-600" : undefined}>{a.missed}</span>,
              perShift: a.perShift.toLocaleString("ru-RU", { maximumFractionDigits: 1 }),
            },
            values: {
              name: a.name,
              shifts: a.shifts,
              rate: a.rate,
              late: a.late,
              missed: a.missed,
              perShift: a.perShift,
            },
          }))}
        />
      </ChartPanel>
      <div className="grid items-start gap-3 lg:grid-cols-2">
        <ChartPanel
          title="По тегам"
          tip="Доля пунктов с тегом, сделанных вовремя, за тот же период. Первыми — где хуже."
        >
          {list(
            <ul className="space-y-3">
              {byTag.map((t) => (
                <li key={t.tag_id} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: paletteHex(t.tag?.color) ?? paletteHex("gray")! }}
                      />
                      <span className="truncate">{t.tag?.name}</span>
                    </span>
                    <span className="shrink-0 tabular-nums">
                      <span className="mr-2 text-xs text-muted-foreground">
                        не сделано {formatNumber(t.missed)}, поздно {formatNumber(t.late)}
                      </span>
                      <span className={cn("font-semibold", rateColor(t.rate))}>
                        {rateText(t.rate)}
                      </span>
                    </span>
                  </div>
                  <DayBar
                    total={t.done + t.late + t.missed}
                    parts={[
                      [t.done, "bg-emerald-500"],
                      [t.late, "bg-amber-400"],
                      [t.missed, "bg-rose-500"],
                    ]}
                  />
                </li>
              ))}
            </ul>,
            byTag.length === 0,
          )}
        </ChartPanel>
        <ChartPanel
          title="Чаще всего упускают"
          tip="Пункты, которые за период чаще не делали или делали с опозданием."
        >
          {list(
            <ul className="divide-y">
              {report?.items.slice(0, 7).map((i) => (
                <li key={`${i.studio_id}:${i.item_id}`} className="flex items-start gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm">{i.title}</p>
                    {clubs.length > 1 && (
                      <p className="truncate text-xs text-muted-foreground">
                        {clubName.get(i.studio_id)}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                    <p className={i.missed ? "text-sm font-semibold text-rose-600" : undefined}>
                      не сделано {i.missed} из {i.total}
                    </p>
                    {i.late > 0 && <p>поздно {i.late}</p>}
                  </div>
                </li>
              ))}
            </ul>,
            !report?.items.length,
          )}
        </ChartPanel>
      </div>
    </>
  );
}
