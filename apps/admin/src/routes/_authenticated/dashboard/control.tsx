import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Phone } from "lucide-react";
import { toast } from "sonner";

import { ClientNameLink } from "@/components/client-name-link";
import { CommentsButton } from "@/components/client-comments";
import { ChartPanel } from "@/components/dashboard/chart-panel";
import { DashboardShell, type DashboardView } from "@/components/dashboard/dashboard-shell";
import { PulseDelta, PulseSection, PulseTile } from "@/components/dashboard/pulse-tiles";
import { useSalesHistory } from "@/components/dashboard/queries";
import {
  DashboardControlPageSkeleton,
  DashboardControlRowsSkeleton,
  DashboardControlSkeleton,
} from "@/components/page-skeletons";
import { Button } from "@/components/ui/button";
import { StatusChip } from "@/components/ui/status-chip";
import { supabase } from "@/integrations/supabase/client";
import { useCommentStats, type CommentStats } from "@/lib/client-comments";
import { formatPhoneDisplay } from "@/lib/contacts";
import {
  CONTROL_BALANCE,
  CONTROL_LIVE_STATES,
  CONTROL_NEXT_STATES,
  CONTROL_RULES,
  CONTROL_RULE_ORDER,
  commentLag,
  controlClientName,
  controlCopyText,
  controlFact,
  controlItems,
  endingWindow,
  hasFreshComment,
  isRenewed,
  overdueDebt,
  renewedClients,
  type ControlItem,
  type ControlRuleKey,
  type ControlSale,
  type QueuedRenewal,
} from "@/lib/dashboard-control";
import { loadSnapshotMetrics, reportErrors } from "@/lib/dashboard-data";
import {
  PULSE_GROUPS,
  RENEWAL_TONE,
  TRIAL_TONE,
  cashIn,
  changePct,
  changeTone,
  countTone,
  monthForecast,
  monthToDate,
  oldestDays,
  rateTone,
  renewalWindow,
  soldMemberships,
  trialWindow,
  workdayByClub,
  workdayTotal,
  type DayRange,
  type PulseKey,
  type PulseTone,
} from "@/lib/dashboard-pulse";
import { DASHBOARD_TITLES } from "@/lib/dashboard-stats";
import { formatDate, formatMoney, formatNumber, todayISO } from "@/lib/format";
import { REQUESTS_URL } from "@/lib/nav-sections";
import { tbilisiNow, type WorkdayData } from "@/lib/workday/logic";
import { plural } from "@/lib/payroll";
import { copyText } from "@/lib/scripts/logic";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard/control")({
  head: () => ({ meta: [{ title: "Руководителю — Дашборд — Base40 Admin" }] }),
  pendingComponent: DashboardControlPageSkeleton,
  component: ControlPage,
});

/**
 * «Руководителю» (решение владельца 2026-11-10; первая страница дашборда и
 * все клубы по умолчанию — 2026-12-16). Сверху — сводка за секунду
 * (lib/dashboard-pulse.ts): «Бизнес» с начала месяца и «Работа
 * администраторов» сейчас. Ниже — абонементы, по клиентам которых давно не
 * писали комментарий, — просрочен платёж, заканчивается срок, мало
 * тренировок. Правила и подписи — lib/dashboard-control.ts. Данные — вью
 * client_packages_list (как «Абонементы»: продажи выбранных клубов) и
 * сводка комментариев client_comment_stats. Период дашборда не нужен —
 * всё «на сейчас» и «с начала месяца».
 */
function ControlPage() {
  return (
    <DashboardShell
      title={DASHBOARD_TITLES.control}
      skeleton={<DashboardControlSkeleton />}
      withPeriod={false}
      allClubsByDefault
    >
      {(view) => <ControlBody {...view} />}
    </DashboardShell>
  );
}

const COLUMNS =
  "id, client_id, studio_name, clients, memberships, membership_state, ends_at, balance_left, payments";

type PageResult = { data: unknown; error: { message: string } | null };

/** Лимит PostgREST на ответ — 1000 строк: длинный список догружаем страницами. */
const PAGE_SIZE = 1000;

async function loadAll<T>(page: (lo: number, hi: number) => PromiseLike<PageResult>) {
  const rows: T[] = [];
  for (let lo = 0; ; lo += PAGE_SIZE) {
    const { data, error } = await page(lo, lo + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const chunk = (data ?? []) as T[];
    rows.push(...chunk);
    if (chunk.length < PAGE_SIZE) return rows;
  }
}

/** Список id кусками: длинный `in.(…)` не влезает в адрес запроса. */
function chunks<T>(items: T[], size = 100) {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

type ControlData = {
  rules: Record<ControlRuleKey, ControlSale[]>;
  /** Ссылки amoCRM клиентов: строкам не нужно запрашивать каждой свою. */
  crm: Map<string, string | null>;
};

async function loadControl(clubIds: string[]): Promise<ControlData> {
  const today = todayISO();
  const ending = endingWindow(today);
  const base = () => supabase.from("client_packages_list").select(COLUMNS).in("studio_id", clubIds);
  const [overdue, endingRows, balance] = await Promise.all([
    loadAll<ControlSale>((lo, hi) =>
      base().eq("payment_state", "overdue").order("id").range(lo, hi),
    ),
    loadAll<ControlSale>((lo, hi) =>
      base()
        .in("membership_state", [...CONTROL_LIVE_STATES])
        .gte("ends_at", ending.from)
        .lte("ends_at", ending.to)
        .order("id")
        .range(lo, hi),
    ),
    loadAll<ControlSale>((lo, hi) =>
      base()
        .in("membership_state", [...CONTROL_LIVE_STATES])
        .gte("balance_left", CONTROL_BALANCE.min)
        .lte("balance_left", CONTROL_BALANCE.max)
        .order("id")
        .range(lo, hi),
    ),
  ]);

  // Следующий абонемент уже куплен и не начат (в очереди или ждёт первого
  // посещения) — в любом клубе сети: такому клиенту про окончание и
  // остаток писать нечего.
  const candidates = [...new Set([...endingRows, ...balance].map((r) => r.client_id))];
  const all = [...new Set([...overdue, ...endingRows, ...balance].map((r) => r.client_id))];
  const [queued, crmRows] = await Promise.all([
    Promise.all(
      chunks(candidates).map((part) =>
        loadAll<QueuedRenewal>((lo, hi) =>
          supabase
            .from("client_packages_list")
            .select("id, client_id, memberships")
            .in("client_id", part)
            .in("membership_state", [...CONTROL_NEXT_STATES])
            .order("id")
            .range(lo, hi),
        ),
      ),
    ),
    Promise.all(
      chunks(all).map(async (part) => {
        const { data, error } = await supabase
          .from("clients")
          .select("id, crm_link")
          .in("id", part);
        if (error) throw new Error(error.message);
        return (data ?? []) as { id: string; crm_link: string | null }[];
      }),
    ),
  ]);
  const renewed = renewedClients(queued.flat());
  const crm = new Map(crmRows.flat().map((c) => [c.id, c.crm_link ?? null]));
  return {
    rules: {
      overdue,
      ending: endingRows.filter((r) => !isRenewed(r, renewed)),
      balance: balance.filter((r) => !isRenewed(r, renewed)),
    },
    crm,
  };
}

function ControlBody(view: DashboardView) {
  const query = useQuery({
    queryKey: ["dashboard", view.scope, "control"],
    queryFn: () => loadControl(view.clubIds),
    meta: { errorMessage: `${view.name}: не удалось загрузить абонементы для проверки` },
  });

  const rules = query.data?.rules;
  const clientIds = useMemo(
    () => (rules ? CONTROL_RULE_ORDER.flatMap((k) => rules[k].map((r) => r.client_id)) : []),
    [rules],
  );
  const comments = useCommentStats(clientIds);
  const statsReady = !!rules && (clientIds.length === 0 || !comments.isLoading);

  // Абонементы, которые уже были в списках: написали комментарий — строка
  // остаётся с «Готово» (иначе пропала бы вместе с открытым окном ленты).
  // Состояние подстраивается во время рендера — без лишнего прохода эффекта.
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  if (statsReady && rules) {
    const now = new Date();
    const stale = CONTROL_RULE_ORDER.flatMap((k) => rules[k])
      .filter((s) => !hasFreshComment(comments.byClient.get(s.client_id), now))
      .map((s) => s.id);
    if (stale.some((id) => !seen.has(id))) setSeen(new Set([...seen, ...stale]));
  }

  const today = todayISO();
  const multiClub = view.clubIds.length > 1;

  // Для сводки: клиенты без свежего комментария по спискам и просроченный долг.
  const summary = useMemo((): ControlSummary | undefined => {
    if (!rules || !statsReady || comments.isError) return undefined;
    const now = new Date();
    const open = (key: ControlRuleKey) =>
      rules[key].filter((s) => !hasFreshComment(comments.byClient.get(s.client_id), now));
    const byRule = Object.fromEntries(
      CONTROL_RULE_ORDER.map((k) => [k, new Set(open(k).map((s) => s.client_id)).size]),
    ) as Record<ControlRuleKey, number>;
    const clients = new Set(CONTROL_RULE_ORDER.flatMap((k) => open(k).map((s) => s.client_id)));
    return {
      byRule,
      clients: clients.size,
      overdueAmount: rules.overdue.reduce(
        (sum, s) => sum + overdueDebt(s.payments, today).amount,
        0,
      ),
      overdueSales: rules.overdue.length,
    };
  }, [rules, statsReady, comments.isError, comments.byClient, today]);

  return (
    <>
      <Pulse view={view} control={summary} controlFailed={query.isError || comments.isError} />
      <div id="control-lists" className="grid scroll-mt-4 items-start gap-3 xl:grid-cols-3">
        {CONTROL_RULE_ORDER.map((key) => (
          <RulePanel
            key={key}
            rule={key}
            sales={rules?.[key]}
            stats={comments.byClient}
            seen={seen}
            loading={query.isLoading || (!!rules && !statsReady)}
            error={query.isError || comments.isError}
            today={today}
            crm={query.data?.crm}
            showClub={multiClub}
          />
        ))}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Сводка «за секунду» (lib/dashboard-pulse.ts)

type ControlSummary = {
  /** Клиентов без свежего комментария — по каждому списку и всего. */
  byRule: Record<ControlRuleKey, number>;
  clients: number;
  overdueAmount: number;
  overdueSales: number;
};

type Counted = { count: number; oldest: string | null };

type TeamData = {
  /** undefined — не удалось загрузить (у плитки «—»). */
  workday?: WorkdayData;
  unmarked?: { bookings: number; classes: number };
  requests?: Counted;
  feedback?: Counted;
};

/** Сколько ждёт и с какого времени самое старое: запрос с count и одной строкой. */
async function countOldest(
  query: () => PromiseLike<{
    data: unknown;
    count: number | null;
    error: { message: string } | null;
  }>,
): Promise<Counted> {
  const { data, count, error } = await query();
  if (error) throw new Error(error.message);
  const first = ((data ?? []) as { created_at: string | null }[])[0];
  return { count: count ?? 0, oldest: first?.created_at ?? null };
}

/** Посещения с отметкой «Посетил» за отрезок (по дате занятия). */
async function countVisits(clubIds: string[], range: DayRange) {
  const start = (d: string) => new Date(`${d}T00:00:00`).toISOString();
  const next = (d: string) => {
    const x = new Date(`${d}T00:00:00`);
    x.setDate(x.getDate() + 1);
    return x.toISOString();
  };
  const { count, error } = await supabase
    .from("bookings_log")
    .select("id", { count: "exact", head: true })
    .in("studio_id", clubIds)
    .eq("status", "attended")
    .gte("starts_at", start(range.from))
    .lt("starts_at", next(range.to));
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/**
 * Работа администраторов «сейчас». Запросы независимы: упавший даёт «—»
 * только своей плитке, остальные считаются (текст ошибки — в общий тост).
 */
async function loadTeam(clubIds: string[], day: string, name: string): Promise<TeamData> {
  const errors: string[] = [];
  const guard = async <T,>(p: () => Promise<T>) => {
    try {
      return await p();
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
      return undefined;
    }
  };
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const [workday, unmarked, requests, feedback] = await Promise.all([
    guard(async (): Promise<WorkdayData> => {
      const run = async <T,>(
        q: PromiseLike<{ data: unknown; error: { message: string } | null }>,
      ) => {
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        return (data ?? []) as T[];
      };
      const [sections, items, checks] = await Promise.all([
        run<WorkdayData["sections"][number]>(
          supabase
            .from("workday_sections")
            .select("id, studio_id, title, sort_order")
            .in("studio_id", clubIds),
        ),
        run<WorkdayData["items"][number]>(
          supabase
            .from("workday_items")
            .select(
              "id, studio_id, section_id, title, details, details_expanded, start_time, due_time, sort_order",
            )
            .in("studio_id", clubIds),
        ),
        run<WorkdayData["checks"][number]>(
          supabase
            .from("workday_checks")
            .select("item_id, day, checked_by, checked_by_name, checked_at")
            .in("studio_id", clubIds)
            .eq("day", day),
        ),
      ]);
      return { sections, items, checks };
    }),
    // Записи «Забронировано» на занятиях, которые закончились за 7 дней и не
    // отменены клубом, — отметку забыли.
    guard(async () => {
      const rows = await loadAll<{ entry_id: string }>((lo, hi) =>
        supabase
          .from("schedule_bookings")
          .select("id, entry_id, entry:schedule_entries!inner(id)")
          .in("studio_id", clubIds)
          .eq("status", "booked")
          .lt("entry.ends_at", now.toISOString())
          .gte("entry.starts_at", weekAgo.toISOString())
          .is("entry.cancelled_at", null)
          .order("id")
          .range(lo, hi),
      );
      return { bookings: rows.length, classes: new Set(rows.map((r) => r.entry_id)).size };
    }),
    guard(() =>
      countOldest(() =>
        supabase
          .from("client_requests")
          .select("created_at", { count: "exact" })
          .in("studio_id", clubIds)
          .is("processed_at", null)
          .order("created_at")
          .limit(1),
      ),
    ),
    guard(() =>
      countOldest(() =>
        supabase
          .from("feedback")
          .select("created_at", { count: "exact" })
          .in("studio_id", clubIds)
          .eq("status", "pending")
          .order("created_at")
          .limit(1),
      ),
    ),
  ]);
  reportErrors(`${name}: часть сводки не загрузилась`, errors);
  return { workday, unmarked, requests, feedback };
}

const CLIENTS_UNIT: [string, string, string] = ["клиент", "клиента", "клиентов"];
const DAYS_UNIT: [string, string, string] = ["день", "дня", "дней"];
const CLASSES_UNIT: [string, string, string] = ["занятии", "занятиях", "занятиях"];

/** «1–16 дек.» — отрезок одной строкой. */
function rangeText(r: DayRange) {
  return r.from === r.to ? formatDate(r.from) : `${formatDate(r.from)}–${formatDate(r.to)}`;
}

function waitingLine(c: Counted | undefined) {
  if (!c?.count || !c.oldest) return null;
  const days = oldestDays(c.oldest) ?? 0;
  return days === 0
    ? "самая старая — сегодня"
    : `самая старая ждёт ${formatNumber(days)} ${plural(days, DAYS_UNIT)}`;
}

function Pulse({
  view,
  control,
  controlFailed,
}: {
  view: DashboardView;
  control: ControlSummary | undefined;
  controlFailed: boolean;
}) {
  const today = todayISO();
  const tbilisi = tbilisiNow();
  const month = monthToDate(today);

  const history = useSalesHistory(view);
  // Тот же ключ, что у «Общих показателей»: перешли туда — уже загружено.
  const snapshot = useQuery({
    queryKey: ["dashboard", view.scope, "snapshot"],
    queryFn: async () => {
      const { metrics, errors } = await loadSnapshotMetrics(view.clubIds);
      reportErrors(`${view.name}: часть текущих показателей не загрузилась`, errors);
      return metrics;
    },
    meta: { errorMessage: `${view.name}: не удалось загрузить текущие показатели` },
  });
  const visits = useQuery({
    queryKey: ["dashboard", view.scope, "pulse-visits", today],
    queryFn: async () => {
      const [current, previous] = await Promise.all([
        countVisits(view.clubIds, month.current),
        countVisits(view.clubIds, month.previous),
      ]);
      return { current, previous };
    },
    meta: { errorMessage: `${view.name}: не удалось посчитать посещения` },
  });
  const team = useQuery({
    queryKey: ["dashboard", view.scope, "pulse-team", tbilisi.day],
    queryFn: () => loadTeam(view.clubIds, tbilisi.day, view.name),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    meta: { errorMessage: `${view.name}: не удалось загрузить работу администраторов` },
  });

  const business = useMemo(() => {
    if (!history.data) return undefined;
    const h = history.data;
    const month = monthToDate(today);
    const cash = cashIn(h, month.current);
    const cashPrev = cashIn(h, month.previous);
    return {
      cash,
      cashPrev,
      forecast: monthForecast(cash, month.daysElapsed, month.daysInMonth),
      sold: soldMemberships(h.sales, month.current),
      soldPrev: soldMemberships(h.sales, month.previous).total,
      renewal: renewalWindow(h.sales, today),
      trials: trialWindow(h.sales, today),
    };
  }, [history.data, today]);

  const prevText = `к ${rangeText(month.previous)}`;
  const tiles: Record<
    PulseKey,
    { value: string | null | undefined; tone?: PulseTone; lines?: ReactNode[]; href?: string }
  > = (() => {
    const b = business;
    const failed = history.isError ? null : undefined;
    const t = team.data;
    const teamValue = <T,>(v: T | undefined, f: (v: T) => string) =>
      team.isError ? null : !t ? undefined : v === undefined ? null : f(v);

    const workdayClubs = t?.workday
      ? workdayByClub(t.workday, view.clubIds, tbilisi.minutes)
      : undefined;
    const wd = workdayClubs && workdayTotal(workdayClubs);
    const clubName = (id: string) => view.clubs.find((c) => c.id === id)?.name ?? "Клуб";

    return {
      cash: {
        value: b ? formatMoney(b.cash) : failed,
        tone: b ? changeTone(changePct(b.cash, b.cashPrev)) : undefined,
        lines: b && [
          <PulseDelta key="d" pct={changePct(b.cash, b.cashPrev)} suffix={prevText} />,
          `прогноз на месяц ≈ ${formatMoney(b.forecast)}`,
        ],
      },
      sold: {
        value: b ? formatNumber(b.sold.total) : failed,
        tone: b ? changeTone(changePct(b.sold.total, b.soldPrev)) : undefined,
        lines: b && [
          <PulseDelta key="d" pct={changePct(b.sold.total, b.soldPrev)} suffix={prevText} />,
          `новых ${formatNumber(b.sold.new)} · продлений ${formatNumber(b.sold.renewal)} · вернулись ${formatNumber(b.sold.return)}`,
        ],
      },
      renewal: {
        value: b ? (b.renewal.rate === null ? "—" : `${b.renewal.rate.toFixed(0)} %`) : failed,
        tone: b ? rateTone(b.renewal.rate, RENEWAL_TONE.good, RENEWAL_TONE.bad) : undefined,
        lines: b && [
          b.renewal.base
            ? `продлили ${formatNumber(b.renewal.renewed)} из ${formatNumber(b.renewal.base)}`
            : "за 30 дней абонементы не заканчивались",
          b.renewal.lost > 0 &&
            `ушли ${formatNumber(b.renewal.lost)} ${plural(b.renewal.lost, CLIENTS_UNIT)}`,
        ],
      },
      trials: {
        value: b ? (b.trials.rate === null ? "—" : `${b.trials.rate.toFixed(0)} %`) : failed,
        tone: b ? rateTone(b.trials.rate, TRIAL_TONE.good, TRIAL_TONE.bad) : undefined,
        lines: b && [
          b.trials.trials
            ? `купили ${formatNumber(b.trials.converted)} из ${formatNumber(b.trials.trials)} за 30 дней`
            : "за 30 дней пробных не было",
          b.trials.lost > 0 && `не купили ${formatNumber(b.trials.lost)}`,
        ],
      },
      active: {
        value: snapshot.isError
          ? null
          : snapshot.data
            ? snapshot.data.activeClients === undefined
              ? null
              : formatNumber(snapshot.data.activeClients)
            : undefined,
        lines: ["с действующим абонементом сейчас"],
      },
      visits: {
        value: visits.isError ? null : visits.data ? formatNumber(visits.data.current) : undefined,
        tone: visits.data
          ? changeTone(changePct(visits.data.current, visits.data.previous))
          : undefined,
        lines: visits.data && [
          <PulseDelta
            key="d"
            pct={changePct(visits.data.current, visits.data.previous)}
            suffix={prevText}
          />,
        ],
      },
      workday: {
        value: teamValue(wd, (w) =>
          w.total ? `${formatNumber(w.done)} из ${formatNumber(w.total)}` : "—",
        ),
        tone: wd?.tone,
        lines: wd && [
          wd.total === 0
            ? "пункты не настроены"
            : wd.overdue > 0
              ? `просрочено ${formatNumber(wd.overdue)}`
              : wd.done === wd.total
                ? "всё сделано"
                : "без просрочек",
          workdayClubs &&
            workdayClubs.length > 1 &&
            workdayClubs
              .map(
                (c) =>
                  `${clubName(c.studioId)} ${c.done}/${c.total}${c.overdue ? ` (!${c.overdue})` : ""}`,
              )
              .join(" · "),
        ],
      },
      unmarked: {
        value: teamValue(t?.unmarked, (u) => formatNumber(u.bookings)),
        tone: t?.unmarked ? countTone(t.unmarked.bookings, 3) : undefined,
        lines: t?.unmarked && [
          t.unmarked.bookings
            ? `записей на ${formatNumber(t.unmarked.classes)} ${plural(t.unmarked.classes, CLASSES_UNIT)} за 7 дней`
            : "все прошедшие занятия отмечены",
        ],
      },
      comments: {
        value: controlFailed ? null : control ? formatNumber(control.clients) : undefined,
        tone: control ? countTone(control.clients) : undefined,
        href: "#control-lists",
        lines: control && [
          control.clients
            ? `просрочка ${control.byRule.overdue} · срок ${control.byRule.ending} · остаток ${control.byRule.balance}`
            : "со всеми на связи",
        ],
      },
      overdue: {
        value: controlFailed ? null : control ? formatMoney(control.overdueAmount) : undefined,
        tone: control ? (control.overdueAmount > 0 ? "bad" : "good") : undefined,
        lines: control && [
          control.overdueSales
            ? `${formatNumber(control.overdueSales)} ${plural(control.overdueSales, SALES_UNIT)}`
            : "просрочек нет",
          snapshot.data?.debtTotal !== undefined &&
            `весь долг ${formatMoney(snapshot.data.debtTotal)}`,
        ],
      },
      requests: {
        value: teamValue(t?.requests, (r) => formatNumber(r.count)),
        tone: t?.requests ? countTone(t.requests.count) : undefined,
        href: REQUESTS_URL,
        lines: t?.requests && [waitingLine(t.requests) ?? "все отработаны"],
      },
      feedback: {
        value: teamValue(t?.feedback, (r) => formatNumber(r.count)),
        tone: t?.feedback ? countTone(t.feedback.count) : undefined,
        href: "/feedback",
        lines: t?.feedback && [waitingLine(t.feedback) ?? "все отработаны"],
      },
    };
  })();

  const notes = {
    business: `${rangeText(month.current)}`,
    team: "сейчас",
  };

  return (
    <div className="space-y-4">
      {PULSE_GROUPS.map((g) => (
        <PulseSection key={g.key} title={g.title} tip={g.tip} note={notes[g.key]}>
          {g.tiles.map((tile) => (
            <PulseTile key={tile.key} label={tile.label} tip={tile.tip} {...tiles[tile.key]} />
          ))}
        </PulseSection>
      ))}
    </div>
  );
}

/** Сколько строк рисуем сразу: длинный список — «Показать ещё». */
const PAGE = 50;
const SALES_UNIT: [string, string, string] = ["абонемент", "абонемента", "абонементов"];

function RulePanel({
  rule,
  sales,
  stats,
  seen,
  loading,
  error,
  today,
  crm,
  showClub,
}: {
  rule: ControlRuleKey;
  sales: ControlSale[] | undefined;
  stats: Map<string, CommentStats>;
  seen: ReadonlySet<string>;
  loading: boolean;
  error: boolean;
  today: string;
  crm: Map<string, string | null> | undefined;
  showClub: boolean;
}) {
  const [limit, setLimit] = useState(PAGE);
  const spec = CONTROL_RULES[rule];
  const items = useMemo(
    () => (sales && !loading ? controlItems(sales, stats, seen) : undefined),
    [sales, stats, seen, loading],
  );
  const open = items?.filter((x) => !x.done).length;

  return (
    <ChartPanel
      title={spec.title}
      tip={spec.tip}
      summary={
        !error &&
        items &&
        sales && (
          <StatusChip tone={open ? "negative" : "positive"}>
            {open
              ? `Без комментария: ${formatNumber(open)} из ${formatNumber(sales.length)}`
              : sales.length
                ? `Все ${formatNumber(sales.length)} ${plural(sales.length, SALES_UNIT)} с комментарием`
                : "Нет абонементов"}
          </StatusChip>
        )
      }
    >
      {loading ? (
        <DashboardControlRowsSkeleton />
      ) : error || !items || !sales ? (
        <Empty text="Не удалось загрузить данные" />
      ) : items.length === 0 ? (
        <Empty text={sales.length ? spec.ok : spec.empty} good={sales.length > 0} />
      ) : (
        <>
          <ul className="-mx-3 divide-y border-t sm:-mx-4">
            {items.slice(0, limit).map((item) => (
              <ControlRow
                key={item.sale.id}
                rule={rule}
                item={item}
                stats={stats.get(item.sale.client_id)}
                today={today}
                crmLink={crm?.get(item.sale.client_id) ?? null}
                showClub={showClub}
              />
            ))}
          </ul>
          <div className="-mx-3 -mb-3 flex flex-wrap items-center justify-center gap-2 border-t p-2 sm:-mx-4 sm:-mb-4">
            {items.length > limit && (
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                onClick={() => setLimit((l) => l + PAGE)}
              >
                Показать ещё {formatNumber(Math.min(PAGE, items.length - limit))}
              </Button>
            )}
            {!!open && (
              <Button
                variant="outline"
                size="sm"
                title="Заголовок блока и клиенты без комментария: имя, фамилия, телефон и почта"
                onClick={async () => {
                  const ok = await copyText(controlCopyText(spec.title, items));
                  if (ok) toast.success("Список скопирован");
                  else toast.error("Не удалось скопировать");
                }}
              >
                <Copy /> Скопировать список
              </Button>
            )}
          </div>
        </>
      )}
    </ChartPanel>
  );
}

function ControlRow({
  rule,
  item,
  stats,
  today,
  crmLink,
  showClub,
}: {
  rule: ControlRuleKey;
  item: ControlItem;
  stats: CommentStats | undefined;
  today: string;
  crmLink: string | null;
  showClub: boolean;
}) {
  const { sale, done } = item;
  const name = controlClientName(sale);
  const phone = sale.clients?.phone;
  const membership = [sale.memberships?.name ?? "Абонемент", showClub && sale.studio_name]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="px-3 py-2.5 sm:px-4">
      <div className={cn("min-w-0", done && "opacity-60")}>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
          <ClientNameLink clientId={sale.client_id} crmLink={crmLink} className="truncate">
            {name}
          </ClientNameLink>
          {phone && (
            <a
              href={`tel:${phone}`}
              className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-muted-foreground hover:text-foreground"
            >
              <Phone className="size-3" />
              {formatPhoneDisplay(phone)}
            </a>
          )}
        </div>
        <div className="mt-0.5 truncate text-xs text-muted-foreground">{membership}</div>
        <div className="mt-0.5 text-xs">{controlFact(rule, sale, today)}</div>
      </div>
      <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5">
        {done ? (
          <StatusChip tone="positive">Готово</StatusChip>
        ) : (
          <StatusChip tone={stats ? "warning" : "negative"}>{commentLag(stats)}</StatusChip>
        )}
        <CommentsButton
          compact
          clientId={sale.client_id}
          clientName={name}
          saleId={sale.id}
          stats={stats}
        />
      </div>
    </li>
  );
}

function Empty({ text, good }: { text: string; good?: boolean }) {
  return (
    <div
      className={cn(
        "flex min-h-24 items-center justify-center rounded-lg border border-dashed p-4 text-center text-sm",
        good ? "text-emerald-700" : "text-muted-foreground",
      )}
    >
      {text}
    </div>
  );
}
