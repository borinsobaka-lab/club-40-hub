import { addDays, endOfMonth, format, parseISO } from "date-fns";
import { ru } from "date-fns/locale";

import { RENEWAL_GRACE_DAYS, inPeriod, type SaleRecord } from "@/lib/dashboard-analytics";
import { avgPerClass, tallyAll, type ClassEntry } from "@/lib/dashboard-classes";
import { cashIn, soldMemberships, type DayRange } from "@/lib/dashboard-pulse";
import type { SalesHistory } from "@/lib/dashboard-data";
import { formatMoney, formatNumber } from "@/lib/format";

/**
 * «Настя» — прежде «Руководитель клуба» (решение владельца 2026-12-28): цели месяца, задачи и
 * премия. Здесь — расчёты без React и базы (тест — logic.test.ts); правила
 * правки, закрытие и надбавка в зарплату — в базе
 * (db/migrations/2026-12-28_zzzzzzz_manager_goals.sql).
 *
 * Показатели считаются теми же функциями, что и остальной дашборд. У долей с
 * отсрочкой (покупка после пробного, продление) в месяц входят те, у кого
 * срок решения закончился в этом месяце: к его последнему дню итог
 * окончательный и от следующих продаж не меняется.
 */

/**
 * Чей раздел: «Настя» — руководитель клуба, «Лиза» — старший тренер (решение
 * владельца 2026-12-29). Таблицы и страница одни, право у каждого своё.
 */
export type BoardKey = "manager" | "coach";

export type MonthStatus = "draft" | "approved" | "closed";

export type ManagerMonth = {
  board: BoardKey;
  /** Первое число месяца, yyyy-MM-01. */
  month: string;
  status: MonthStatus;
  base_salary: number;
  payee_id: string | null;
  preliminary: boolean;
  trial: boolean;
  note: string | null;
  closed_at: string | null;
  closed_by_name: string | null;
  closed_bonus: number | null;
  /** Обязательный минимум старшего тренера: без него премии нет (null — не задан). */
  min_visits: number | null;
  min_meetings: number | null;
};

export type GoalUnit = "num" | "pct" | "gel";
export type GoalDirection = "gte" | "lte";

export type ManagerGoal = {
  id: string;
  board: BoardKey;
  month: string;
  title: string;
  details: string | null;
  /** Где и как смотреть показатель — подсказка у значка «i». */
  instruction: string | null;
  owners: string | null;
  metric: string | null;
  studio_id: string | null;
  direction: GoalDirection;
  unit: GoalUnit;
  target: number;
  bonus: number;
  condition: string | null;
  condition_met: boolean;
  input_value: number | null;
  manual_value: number | null;
  manual_note: string | null;
  /** Прошлый месяц, когда его цели нет: число для показателя или само значение. */
  prev_input: number | null;
  prev_value: number | null;
  hidden: boolean;
  sort_order: number;
  closed_value: number | null;
  closed_done: boolean | null;
};

export type TaskStatus = "todo" | "doing" | "done";

export type ManagerTask = {
  id: string;
  board: BoardKey;
  month: string;
  title: string;
  details: string | null;
  owners: string | null;
  due_on: string | null;
  status: TaskStatus;
  result: string | null;
  goal_id: string | null;
  bonus: number;
  sort_order: number;
  done_at: string | null;
};

export const MONTH_STATUS_LABEL: Record<MonthStatus, string> = {
  draft: "Черновик",
  approved: "Утверждён",
  closed: "Закрыт",
};

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  todo: "Не начата",
  doing: "В работе",
  done: "Выполнена",
};

/** Сколько дней после пробного ждём покупку. */
export const TRIAL_DECISION_DAYS = 7;

export type MetricKey =
  | "lead_to_trial"
  | "trial_to_sale"
  | "renewal"
  | "returned"
  | "overdue"
  | "avg_per_class"
  | "cash"
  | "sold"
  | "sold_new"
  | "personal"
  | "regular"
  | "cancelled";

/** «Ходит регулярно» — от стольких посещений групповых за месяц. */
export const REGULAR_VISITS = 4;

export type MetricDef = {
  label: string;
  hint: string;
  unit: GoalUnit;
  direction: GoalDirection;
  /** Число, которого нет в портале: подпись поля ввода у цели. */
  input?: string;
  /**
   * Копится с начала месяца: пока месяц идёт, сравнивать с целым прошлым
   * рано. У остальных (доли, средние, остаток долга) сравнение честное сразу.
   */
  grows?: boolean;
};

/** Показатели портала, которые можно взять в цель. */
export const METRICS: Record<MetricKey, MetricDef> = {
  lead_to_trial: {
    label: "Заявка доходит до пробного",
    hint: "Сколько клиентов пришли на пробное в этом месяце — от числа новых заявок месяца. Заявки вносятся вручную.",
    unit: "pct",
    direction: "gte",
    input: "Новых заявок за месяц",
  },
  trial_to_sale: {
    label: "После пробного покупает",
    hint: `Из пришедших на пробное — кто купил абонемент в течение ${TRIAL_DECISION_DAYS} дней после визита. Считаются пробные, у которых эти ${TRIAL_DECISION_DAYS} дней закончились в этом месяце.`,
    unit: "pct",
    direction: "gte",
  },
  renewal: {
    label: "Продления",
    hint: `Кто продлил не позже ${RENEWAL_GRACE_DAYS} дней после окончания абонемента. Считаются абонементы, у которых эти ${RENEWAL_GRACE_DAYS} дней закончились в этом месяце.`,
    unit: "pct",
    direction: "gte",
  },
  returned: {
    label: "Возврат бывших",
    hint: `Абонементы, купленные после перерыва дольше ${RENEWAL_GRACE_DAYS} дней.`,
    unit: "num",
    direction: "gte",
    grows: true,
  },
  overdue: {
    label: "Просроченные платежи",
    hint: "Невнесённые платежи рассрочки, срок которых прошёл, — на сегодня. У прошедшего месяца — сколько было на его последний день.",
    unit: "gel",
    direction: "lte",
  },
  avg_per_class: {
    label: "Человек на занятии",
    hint: "Посещений на одно проведённое групповое занятие с начала месяца.",
    unit: "num",
    direction: "gte",
  },
  cash: {
    label: "Поступило денег",
    hint: "Оплаты абонементов, платежи рассрочки и прочие продажи минус возвраты.",
    unit: "gel",
    direction: "gte",
    grows: true,
  },
  sold: {
    label: "Продано абонементов",
    hint: "Новые, продления и вернувшиеся. Пробные и разовые не в счёт.",
    unit: "num",
    direction: "gte",
    grows: true,
  },
  sold_new: {
    label: "Новые клиенты с абонементом",
    hint: "Первые абонементы клиентов за месяц.",
    unit: "num",
    direction: "gte",
    grows: true,
  },
  personal: {
    label: "Персональные тренировки",
    hint: "Проведённые персональные тренировки за месяц.",
    unit: "num",
    direction: "gte",
    grows: true,
  },
  regular: {
    label: "Клиенты ходят регулярно",
    hint: `Из всех, кто был в этом месяце на групповых, — кто был ${REGULAR_VISITS} раза и чаще. С начала месяца доля растёт, итог — в последний день.`,
    unit: "pct",
    direction: "gte",
    grows: true,
  },
  cancelled: {
    label: "Отменённые занятия",
    hint: "Групповые, которые клуб снял с расписания, — от всех, что должны были пройти с начала месяца.",
    unit: "pct",
    direction: "lte",
  },
};

export const METRIC_KEYS = Object.keys(METRICS) as MetricKey[];

export const metricOf = (key: string | null): MetricDef | null =>
  key && key in METRICS ? METRICS[key as MetricKey] : null;

// Месяцы --------------------------------------------------------------------------------

const iso = (d: Date) => format(d, "yyyy-MM-dd");

export const monthOf = (day: string) => `${day.slice(0, 7)}-01`;

export function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  return iso(new Date(y, m - 1 + by, 1));
}

/** «Январь 2027». */
export function monthTitle(month: string) {
  const text = format(parseISO(month), "LLLL yyyy", { locale: ru });
  return text[0].toUpperCase() + text.slice(1);
}

export function monthRange(month: string): DayRange {
  return { from: month, to: iso(endOfMonth(parseISO(month))) };
}

/** Начался ли месяц и сколько дней осталось, считая сегодня. */
export function monthProgress(month: string, today: string) {
  const { from, to } = monthRange(month);
  if (today < from) return { state: "future" as const, daysLeft: null };
  if (today > to) return { state: "past" as const, daysLeft: 0 };
  return { state: "current" as const, daysLeft: Number(to.slice(8)) - Number(today.slice(8)) + 1 };
}

// Факты ---------------------------------------------------------------------------------

export type Fact = {
  value: number | null;
  /** «20 из 45», «пробных: 12». */
  detail?: string;
};

export type FactInput = SalesHistory & {
  /** Занятия с entriesFrom(месяц) — раньше самого месяца. */
  entries: ClassEntry[];
  /** Просроченный долг: на сегодня, у прошедшего месяца — на его последний день. */
  overdue: number;
};

const round = (n: number) => Math.round(n * 100) / 100;
const plus = (day: string, days: number) => iso(addDays(parseISO(day), days));
const share = (part: number, base: number): Fact =>
  base
    ? {
        value: round((part / base) * 100),
        detail: `${formatNumber(part)} из ${formatNumber(base)}`,
      }
    : { value: null, detail: "Пока некого считать" };

/** Продления: абонементы, у которых отсрочка закончилась с начала месяца по `asOf`. */
export function renewalFact(sales: SaleRecord[], range: DayRange): Fact {
  const lists = new Map<string, SaleRecord[]>();
  for (const s of sales) {
    if (s.trial || s.single || s.noMembership) continue;
    const key = `${s.clientId}:${s.personal ? "personal" : "group"}`;
    lists.set(key, [...(lists.get(key) ?? []), s]);
  }
  let base = 0;
  let renewed = 0;
  for (const list of lists.values()) {
    list.sort((a, b) =>
      a.soldAt === b.soldAt
        ? a.createdAt.localeCompare(b.createdAt)
        : a.soldAt.localeCompare(b.soldAt),
    );
    list.forEach((s, i) => {
      // Решение известно на следующий день после отсрочки.
      if (s.cancelled || !s.endsAt) return;
      if (!inPeriod(plus(s.endsAt, RENEWAL_GRACE_DAYS + 1), range.from, range.to)) return;
      base++;
      const deadline = plus(s.endsAt, RENEWAL_GRACE_DAYS);
      if (list.slice(i + 1).some((n) => !n.cancelled && n.soldAt <= deadline)) renewed++;
    });
  }
  return share(renewed, base);
}

/**
 * Пробное → покупка: от визита на пробное («Посетил»), а не от его продажи —
 * не дошедшие сюда не входят. В отрезок попадают те, у кого срок решения
 * закончился в нём; занятия нужны и за TRIAL_DECISION_DAYS + 1 день до него.
 */
export function trialFact(sales: SaleRecord[], entries: ClassEntry[], range: DayRange): Fact {
  const visits = new Map<string, string>();
  for (const e of entries)
    for (const b of e.bookings) {
      if (!b.trial || b.status !== "attended" || !b.client) continue;
      const first = visits.get(b.client);
      if (!first || e.date < first) visits.set(b.client, e.date);
    }
  const decided = [...visits].filter(([, day]) =>
    inPeriod(plus(day, TRIAL_DECISION_DAYS + 1), range.from, range.to),
  );
  const bought = decided.filter(([client, day]) =>
    sales.some(
      (s) =>
        s.clientId === client &&
        !s.trial &&
        !s.single &&
        !s.carryover &&
        !s.cancelled &&
        !s.noMembership &&
        s.soldAt >= day &&
        s.soldAt <= plus(day, TRIAL_DECISION_DAYS),
    ),
  ).length;
  return share(bought, decided.length);
}

/** С какого дня грузить занятия месяца: пробные прошлой недели решаются в нём. */
export const entriesFrom = (month: string) => plus(month, -(TRIAL_DECISION_DAYS + 1));

/** Клиенты, пришедшие на пробное (посещение списано с пробного). */
export function trialVisitors(entries: ClassEntry[]) {
  const people = new Set<string>();
  for (const e of entries)
    for (const b of e.bookings)
      if (b.trial && b.status === "attended" && b.client) people.add(b.client);
  return people.size;
}

/** Проведённая персональная: началась, не отменена, клиент пришёл. */
export const isPersonalHeld = (e: ClassEntry, now: number) =>
  e.kind === "personal" &&
  !e.cancelled &&
  e.startsAt <= now &&
  e.bookings.some((b) => b.status === "attended");

/**
 * Факт показателя с начала месяца по `today` (у прошедшего — за весь месяц).
 * До начала месяца фактов нет.
 */
export function metricFact(
  key: MetricKey,
  input: FactInput,
  goal: Pick<ManagerGoal, "input_value">,
  month: string,
  today: string,
  now: number,
): Fact {
  const full = monthRange(month);
  if (today < full.from) return { value: null };
  const range = { from: full.from, to: today < full.to ? today : full.to };
  const entries = input.entries.filter((e) => e.date >= full.from);
  switch (key) {
    case "lead_to_trial": {
      const came = trialVisitors(entries);
      if (!goal.input_value) return { value: null, detail: `Пришли на пробное: ${came}` };
      return share(came, goal.input_value);
    }
    case "trial_to_sale":
      return trialFact(input.sales, input.entries, range);
    case "renewal":
      return renewalFact(input.sales, range);
    case "returned":
      return { value: soldMemberships(input.sales, range).return };
    case "overdue":
      return { value: round(input.overdue) };
    case "avg_per_class": {
      const tally = tallyAll(
        entries.filter((e) => e.kind === "group"),
        now,
      );
      const avg = avgPerClass(tally);
      return { value: avg === null ? null : round(avg), detail: `Занятий: ${tally.classes}` };
    }
    case "cash":
      return { value: round(cashIn(input, range)) };
    case "sold":
      return { value: soldMemberships(input.sales, range).total };
    case "sold_new":
      return { value: soldMemberships(input.sales, range).new };
    case "personal": {
      const held = entries.filter((e) => isPersonalHeld(e, now));
      const trainers = new Set(held.flatMap((e) => e.trainers.map((t) => t.id))).size;
      return { value: held.length, detail: held.length ? `Тренеров: ${trainers}` : undefined };
    }
    case "regular": {
      const visits = [
        ...tallyAll(
          entries.filter((e) => e.kind === "group"),
          now,
        ).clients.values(),
      ];
      return share(visits.filter((n) => n >= REGULAR_VISITS).length, visits.length);
    }
    case "cancelled": {
      const planned = entries.filter((e) => e.kind === "group" && e.startsAt <= now);
      return share(planned.filter((e) => e.cancelled).length, planned.length);
    }
  }
}

// Цель, премия --------------------------------------------------------------------------

export type GoalState = {
  value: number | null;
  detail?: string;
  /** Факт поправлен вручную поверх показателя портала. */
  corrected: boolean;
  /** План достигнут (без учёта условия). */
  reached: boolean;
  /** Выполнена: план достигнут и условие отмечено. */
  done: boolean;
  /** 0–100 для шкалы. */
  progress: number;
  /** «Осталось 4», «Лишние 1 200 ₾», «Отметьте условие». */
  left: string | null;
};

export function formatValue(value: number, unit: GoalUnit) {
  if (unit === "gel") return formatMoney(value);
  const text = value.toLocaleString("ru-RU", { maximumFractionDigits: unit === "pct" ? 1 : 2 });
  return unit === "pct" ? `${text}%` : text;
}

/** «не меньше 45%», «не больше 5 000 ₾». */
export const targetText = (g: Pick<ManagerGoal, "direction" | "target" | "unit">) =>
  `${g.direction === "gte" ? "не меньше" : "не больше"} ${formatValue(g.target, g.unit)}`;

export function goalState(goal: ManagerGoal, fact: Fact | undefined, closed: boolean): GoalState {
  const manual = goal.manual_value;
  const value = closed ? goal.closed_value : (manual ?? fact?.value ?? null);
  const corrected = goal.metric !== null && manual !== null;
  const reached =
    value !== null && (goal.direction === "gte" ? value >= goal.target : value <= goal.target);
  const done = closed ? !!goal.closed_done : reached && (!goal.condition || goal.condition_met);
  let progress = 0;
  if (value !== null)
    progress = reached
      ? 100
      : goal.direction === "gte"
        ? goal.target > 0
          ? (value / goal.target) * 100
          : 0
        : value > 0
          ? (goal.target / value) * 100
          : 0;
  let left: string | null = null;
  if (!done && value !== null) {
    if (reached) left = `Отметьте условие: ${goal.condition}`;
    else {
      const gap = round(Math.abs(goal.target - value));
      left =
        goal.direction === "lte"
          ? `Снизить ещё на ${formatValue(gap, goal.unit)}`
          : goal.unit === "pct"
            ? `Не хватает ${gap.toLocaleString("ru-RU", { maximumFractionDigits: 1 })} п. п.`
            : `Осталось ${formatValue(gap, goal.unit)}`;
    }
  }
  return {
    value,
    detail: closed || corrected ? undefined : fact?.detail,
    corrected,
    reached,
    done,
    progress: Math.max(0, Math.min(100, progress)),
    left,
  };
}

// Прошлый месяц --------------------------------------------------------------------------

/** Такая же цель прошлого месяца: по названию, иначе — по показателю и клубу. */
export function prevGoalOf(goal: ManagerGoal, prev: ManagerGoal[]): ManagerGoal | null {
  const name = (g: ManagerGoal) => g.title.trim().toLowerCase();
  const same = prev.filter((g) => g.unit === goal.unit);
  return (
    same.find((g) => name(g) === name(goal)) ??
    same.find((g) => g.metric && g.metric === goal.metric && g.studio_id === goal.studio_id) ??
    null
  );
}

export type PrevState = {
  value: number | null;
  detail?: string;
  /** Месяц ещё идёт — значение на сегодня. */
  running: boolean;
  /** Прошлый месяц сам ещё не начался: показываем его план. */
  plan?: string;
  /** Правят в самом прошлом месяце: у него есть такая же цель. */
  linked: boolean;
};

/**
 * Значение прошлого месяца у цели. Есть такая же цель прошлого месяца —
 * берём её факт (у закрытого месяца — снимок), нет — внесённое руками или
 * показатель портала за прошлый месяц.
 */
export function prevState(
  goal: ManagerGoal,
  prevGoal: ManagerGoal | null,
  fact: Fact | undefined,
  month: string,
  today: string,
): PrevState {
  const state = monthProgress(shiftMonth(month, -1), today).state;
  const running = state === "current";
  const linked = !!prevGoal;
  if (state === "future")
    return { value: null, running, linked, plan: prevGoal ? targetText(prevGoal) : undefined };
  const manual = prevGoal ? (prevGoal.closed_value ?? prevGoal.manual_value) : goal.prev_value;
  if (manual !== null) return { value: manual, running, linked };
  return { value: fact?.value ?? null, detail: fact?.detail, running, linked };
}

/** Лучше или хуже прошлого месяца; null — сравнивать нечего или рано. */
export function prevDelta(
  goal: Pick<ManagerGoal, "metric" | "unit" | "direction">,
  value: number | null,
  prev: PrevState,
  monthRunning: boolean,
): { text: string; better: boolean | null } | null {
  if (value === null || prev.value === null) return null;
  const def = metricOf(goal.metric);
  const grows = def ? !!def.grows : goal.unit !== "pct";
  if (monthRunning && grows) return null;
  const diff = round(value - prev.value);
  const abs = Math.abs(diff);
  const amount =
    goal.unit === "pct"
      ? `${abs.toLocaleString("ru-RU", { maximumFractionDigits: 1 })} п. п.`
      : formatValue(abs, goal.unit);
  if (diff === 0) return { text: "без изменений", better: null };
  return {
    text: `${diff > 0 ? "+" : "−"}${amount}`,
    better: diff > 0 === (goal.direction === "gte"),
  };
}

/** Откуда берётся факт — первая строка подсказки у значка «i». */
export function sourceText(goal: Pick<ManagerGoal, "metric" | "condition">): string {
  const def = metricOf(goal.metric);
  const main = !def
    ? "Вносим вручную."
    : def.input
      ? `Часть считает портал, вручную вносим: ${def.input.toLowerCase()}.`
      : "Считается автоматически с портала.";
  return goal.condition ? `${main} Условие отмечаем вручную.` : main;
}

/** Премия месяца: набрано, всего можно, сколько целей выполнено. */
export function bonusSummary(
  goals: ManagerGoal[],
  states: Map<string, GoalState>,
  tasks: ManagerTask[],
) {
  const visible = goals.filter((g) => !g.hidden);
  const done = visible.filter((g) => states.get(g.id)?.done);
  const sum = (rows: { bonus: number }[]) => rows.reduce((s, r) => s + Number(r.bonus), 0);
  return {
    earned: sum(done) + sum(tasks.filter((t) => t.status === "done")),
    possible: sum(visible) + sum(tasks),
    goalsDone: done.length,
    goalsTotal: visible.length,
  };
}

export const isTaskLate = (t: ManagerTask, today: string) =>
  t.status !== "done" && !!t.due_on && t.due_on < today;

/** Люди из поля «Ответственные»: «Анна, Мария» → две строки. */
export const ownersOf = (row: { owners: string | null }) =>
  (row.owners ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

// План по месяцам -----------------------------------------------------------------------

export type PlanRow = {
  title: string;
  owners: string | null;
  cells: (ManagerGoal | null)[];
};

/** Таблица «цель × месяц»: одна и та же цель узнаётся по названию. */
export function planTable(months: string[], goals: ManagerGoal[]): PlanRow[] {
  const rows = new Map<string, PlanRow>();
  for (const [i, month] of months.entries())
    for (const g of goals
      .filter((x) => x.month === month && !x.hidden)
      .sort((a, b) => a.sort_order - b.sort_order)) {
      const key = g.title.trim().toLowerCase();
      const row = rows.get(key) ?? {
        title: g.title,
        owners: g.owners,
        cells: months.map(() => null),
      };
      row.cells[i] = g;
      rows.set(key, row);
    }
  return [...rows.values()];
}

/** Переставить строку: новый порядок id. */
export function moveId(ids: string[], source: string, target: string, after: boolean) {
  if (source === target) return ids;
  const rest = ids.filter((id) => id !== source);
  const at = rest.indexOf(target);
  if (at < 0) return ids;
  rest.splice(after ? at + 1 : at, 0, source);
  return rest;
}

// Журнал ---------------------------------------------------------------------------------

export type ManagerLogRow = {
  id: number;
  month: string;
  entity: "month" | "goal" | "task";
  title: string | null;
  action: "insert" | "update" | "delete";
  changes: Record<string, [unknown, unknown]>;
  by_name: string | null;
  at: string;
};

const FIELD_LABEL: Record<string, string> = {
  title: "название",
  details: "описание",
  owners: "ответственные",
  instruction: "инструкция",
  metric: "показатель",
  studio_id: "клуб",
  direction: "направление",
  unit: "единица",
  target: "план",
  bonus: "премия",
  condition: "условие",
  condition_met: "условие выполнено",
  input_value: "заявок",
  prev_input: "заявок за прошлый месяц",
  prev_value: "значение прошлого месяца",
  manual_value: "факт вручную",
  manual_note: "пояснение",
  hidden: "скрыта",
  closed_value: "итог",
  closed_done: "выполнена",
  due_on: "срок",
  status: "статус",
  result: "результат",
  goal_id: "цель",
  base_salary: "оклад",
  payee_id: "кому премия",
  preliminary: "предварительный расчёт",
  trial: "пробный месяц",
  note: "пометка",
  closed_bonus: "премия месяца",
  min_visits: "минимум посещений",
  min_meetings: "минимум встреч",
};

/** Длинные тексты: в журнале — что меняли, без самих текстов. */
const LONG_FIELDS = new Set(["instruction", "details", "result", "note"]);

const VALUE_LABEL: Record<string, string> = {
  ...MONTH_STATUS_LABEL,
  ...TASK_STATUS_LABEL,
  gte: "не меньше",
  lte: "не больше",
  num: "число",
  pct: "проценты",
  gel: "лари",
};

function logValue(field: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "пусто";
  if (typeof v === "boolean") return v ? "да" : "нет";
  if (field === "metric") return metricOf(String(v))?.label ?? String(v);
  if (field === "due_on") return String(v).split("-").reverse().join(".");
  if (typeof v === "number") return v.toLocaleString("ru-RU");
  return VALUE_LABEL[String(v)] ?? String(v);
}

/** «План: 10 → 15»; идентификаторы (клуб, цель, кому) — без значений. */
export function logText(row: ManagerLogRow): string {
  const what = { month: "Месяц", goal: "Цель", task: "Задача" }[row.entity];
  const name = row.title ? ` «${row.title}»` : "";
  if (row.action === "insert") return `${what}${name}: добавлено`;
  if (row.action === "delete") return `${what}${name}: удалено`;
  const parts = Object.entries(row.changes).map(([field, [from, to]]) => {
    const label = FIELD_LABEL[field] ?? field;
    if (field.endsWith("_id")) return `${label} изменено`;
    if (LONG_FIELDS.has(field)) return `${label}: текст изменён`;
    return `${label}: ${logValue(field, from)} → ${logValue(field, to)}`;
  });
  return `${what}${name}. ${parts.join("; ")}`;
}
