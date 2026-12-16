import { addDays, differenceInCalendarDays, endOfMonth, format, parseISO } from "date-fns";

import {
  RENEWAL_GRACE_DAYS,
  classifySales,
  inPeriod,
  membershipPayments,
  otherPayments,
  sumBy,
  type OtherSaleRecord,
  type RefundRecord,
  type SaleRecord,
} from "@/lib/dashboard-analytics";
import { trialOutcomes } from "@/lib/dashboard-marketing";
import { groupWorkday, workdaySummary, type WorkdayData } from "@/lib/workday/logic";

/**
 * Сводка «Руководителю» (решение владельца 2026-12-16): показатели над
 * списками контроля — за секунду понять, как идёт бизнес и справляются ли
 * администраторы. Два ряда плиток:
 *
 * «Бизнес» — с 1-го числа по сегодня против тех же дней прошлого месяца:
 * поступившие деньги и прогноз на месяц, проданные абонементы (новые /
 * продления / возвращения), продления (кто из закончивших продлил),
 * пробные → покупка, активные клиенты и долг.
 *
 * «Работа администраторов» — сейчас: «Рабочий день» сегодня, посещения без
 * отметки, клиенты без комментария (списки ниже), заявки и обращения без
 * ответа. У каждой плитки тон: зелёный — всё хорошо, жёлтый — присмотреться,
 * красный — проблема.
 *
 * Здесь — расчёты без React и без базы (тест — dashboard-pulse.test.ts);
 * загрузка и плитки — routes/_authenticated/dashboard/control.tsx.
 */

export type PulseTone = "good" | "warn" | "bad" | "neutral";

const iso = (d: Date) => format(d, "yyyy-MM-dd");

/** Отрезок дат включительно. */
export type DayRange = { from: string; to: string };

/**
 * С начала месяца по сегодня и те же дни прошлого месяца (16 декабря —
 * 1–16 ноября; 31 марта — 1–28/29 февраля: короче месяц — по его конец).
 */
export function monthToDate(today: string) {
  const t = parseISO(today);
  const from = `${today.slice(0, 7)}-01`;
  const prevStart = addDays(parseISO(from), -1);
  const prevFrom = `${iso(prevStart).slice(0, 7)}-01`;
  const prevMonthEnd = iso(endOfMonth(parseISO(prevFrom)));
  const sameDay = iso(addDays(parseISO(prevFrom), t.getDate() - 1));
  const prevTo = sameDay < prevMonthEnd ? sameDay : prevMonthEnd;
  return {
    current: { from, to: today } as DayRange,
    previous: { from: prevFrom, to: prevTo } as DayRange,
    daysElapsed: t.getDate(),
    daysInMonth: endOfMonth(t).getDate(),
  };
}

type History = { sales: SaleRecord[]; otherSales: OtherSaleRecord[]; refunds: RefundRecord[] };

/**
 * Поступившие деньги за отрезок — как «Фактическая выручка» общих
 * показателей: оплаты абонементов и внесённые платежи рассрочки, прочие
 * продажи, минус возвраты.
 */
export function cashIn(h: History, range: DayRange) {
  const inRange = (d: string) => inPeriod(d, range.from, range.to);
  const paid = [...membershipPayments(h.sales), ...otherPayments(h.otherSales)].filter((p) =>
    inRange(p.date),
  );
  const refunded = h.refunds.filter((r) => inRange(r.date));
  return sumBy(paid, (p) => p.amount) - sumBy(refunded, (r) => r.amount);
}

/** Прогноз на месяц: темп с начала месяца × дней в месяце. */
export function monthForecast(soFar: number, daysElapsed: number, daysInMonth: number) {
  return daysElapsed > 0 ? (soFar / daysElapsed) * daysInMonth : soFar;
}

/**
 * Проданные абонементы за отрезок по типу: новые, продления, возвращения.
 * Пробные, разовые и абонементы переноса — не продажа абонемента;
 * отменённые и с возвратом — тоже не в счёт.
 */
export function soldMemberships(sales: SaleRecord[], range: DayRange) {
  const origins = classifySales(sales);
  const out = { total: 0, new: 0, renewal: 0, return: 0 };
  for (const s of sales) {
    if (s.trial || s.single || s.carryover || s.cancelled || s.noMembership) continue;
    if (!inPeriod(s.soldAt, range.from, range.to)) continue;
    const origin = origins.get(s.id);
    if (origin !== "new" && origin !== "renewal" && origin !== "return") continue;
    out.total++;
    out[origin]++;
  }
  return out;
}

/** Окно «Продлений»: абонементы, закончившиеся за 30 дней до конца отсрочки. */
export const RENEWAL_WINDOW_DAYS = 30;

/**
 * Продления «на сейчас»: абонементы (не пробные, не разовые, не
 * отменённые), срок которых закончился за последние 30 дней, у которых уже
 * прошли 14 дней отсрочки, — сколько клиентов купили следующий того же вида
 * не позже 14 дней после окончания (то же правило, что «Процент продлений»
 * общих показателей). Не продлившие — ушедшие клиенты.
 */
export function renewalWindow(sales: SaleRecord[], today: string) {
  const to = iso(addDays(parseISO(today), -RENEWAL_GRACE_DAYS - 1));
  const from = iso(addDays(parseISO(to), -(RENEWAL_WINDOW_DAYS - 1)));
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
    list.forEach((s, idx) => {
      if (s.cancelled || !s.endsAt || !inPeriod(s.endsAt, from, to)) return;
      base++;
      const deadline = iso(addDays(parseISO(s.endsAt), RENEWAL_GRACE_DAYS));
      if (list.slice(idx + 1).some((n) => !n.cancelled && n.soldAt <= deadline)) renewed++;
    });
  }
  return {
    from,
    to,
    base,
    renewed,
    lost: base - renewed,
    rate: base ? (renewed / base) * 100 : null,
  };
}

/** Окно «Пробных»: первые пробные клиентов за столько дней. */
export const TRIAL_WINDOW_DAYS = 30;

/** Пробные за 30 дней (по сегодня) и сколько из них уже купили абонемент. */
export function trialWindow(sales: SaleRecord[], today: string) {
  const from = iso(addDays(parseISO(today), -(TRIAL_WINDOW_DAYS - 1)));
  const outcomes = trialOutcomes(sales, from, today);
  const converted = outcomes.filter((o) => o.converted).length;
  return {
    from,
    trials: outcomes.length,
    converted,
    lost: outcomes.length - converted,
    rate: outcomes.length ? (converted / outcomes.length) * 100 : null,
  };
}

/** Изменение к прошлому периоду в процентах; прошлый 0 — null. */
export function changePct(current: number, previous: number) {
  return previous ? ((current - previous) / Math.abs(previous)) * 100 : null;
}

/** Тон сравнения: рост на 5 % и больше — хорошо, падение на 5 % и больше — плохо. */
export function changeTone(pct: number | null, goodWhenUp = true): PulseTone {
  if (pct === null || Math.abs(pct) < 5) return "neutral";
  return pct > 0 === goodWhenUp ? "good" : "bad";
}

/** Тон доли: от `good` — хорошо, ниже `bad` — плохо, между — присмотреться. */
export function rateTone(rate: number | null, good: number, bad: number): PulseTone {
  if (rate === null) return "neutral";
  return rate >= good ? "good" : rate < bad ? "bad" : "warn";
}

/** Тон счётчика проблем: 0 — хорошо, до `warnUpTo` — присмотреться, больше — плохо. */
export function countTone(n: number | undefined, warnUpTo = 0): PulseTone {
  if (n === undefined) return "neutral";
  return n === 0 ? "good" : n <= warnUpTo ? "warn" : "bad";
}

/** Продления: от 60 % — хорошо, ниже 40 % — плохо. */
export const RENEWAL_TONE = { good: 60, bad: 40 } as const;
/** Пробные → покупка: от 40 % — хорошо, ниже 20 % — плохо. */
export const TRIAL_TONE = { good: 40, bad: 20 } as const;

/** «Рабочий день» по клубам на сегодня: выполнено, всего, просрочено. */
export type WorkdayClub = { studioId: string; done: number; total: number; overdue: number };

export function workdayByClub(
  data: WorkdayData,
  studioIds: string[],
  nowMinutes: number,
): WorkdayClub[] {
  const out: WorkdayClub[] = [];
  for (const studioId of studioIds) {
    const items = data.items.filter((i) => i.studio_id === studioId);
    if (items.length === 0) continue;
    const ids = new Set(items.map((i) => i.id));
    const groups = groupWorkday(
      {
        sections: data.sections.filter((s) => s.studio_id === studioId),
        items,
        checks: data.checks.filter((c) => ids.has(c.item_id)),
      },
      nowMinutes,
    );
    out.push({ studioId, ...workdaySummary(groups) });
  }
  return out;
}

/** Итог «Рабочего дня» по клубам и тон: просрочено — плохо, не всё сделано к концу — присмотреться. */
export function workdayTotal(clubs: WorkdayClub[]) {
  const t = clubs.reduce(
    (a, c) => ({ done: a.done + c.done, total: a.total + c.total, overdue: a.overdue + c.overdue }),
    { done: 0, total: 0, overdue: 0 },
  );
  const tone: PulseTone =
    t.total === 0 ? "neutral" : t.overdue > 0 ? "bad" : t.done === t.total ? "good" : "neutral";
  return { ...t, tone };
}

/** Сколько дней ждёт самая старая заявка или обращение (null — ждущих нет). */
export function oldestDays(createdAt: string | null | undefined, now = new Date()) {
  if (!createdAt) return null;
  return Math.max(0, differenceInCalendarDays(now, new Date(createdAt)));
}

/** Плитки сводки: подпись и подсказка (их же берёт скелетон). */
export type PulseKey =
  | "cash"
  | "sold"
  | "renewal"
  | "trials"
  | "active"
  | "visits"
  | "workday"
  | "unmarked"
  | "comments"
  | "overdue"
  | "requests"
  | "feedback";

export const PULSE_GROUPS: {
  key: "business" | "team";
  title: string;
  tip: string;
  tiles: { key: PulseKey; label: string; tip: string }[];
}[] = [
  {
    key: "business",
    title: "Бизнес",
    tip: "С 1-го числа по сегодня — в сравнении с теми же днями прошлого месяца. Продления и пробные — за последние 30 дней.",
    tiles: [
      {
        key: "cash",
        label: "Поступило денег",
        tip: "Деньги, поступившие в клубы с 1-го числа: оплаты абонементов и внесённые платежи рассрочки, прочие продажи, минус возвраты. Прогноз — тот же темп до конца месяца.",
      },
      {
        key: "sold",
        label: "Продано абонементов",
        tip: "Абонементы, проданные с 1-го числа: новые клиенты, продления и вернувшиеся после перерыва. Пробные, разовые посещения, перенос и отменённые не считаются.",
      },
      {
        key: "renewal",
        label: "Продления",
        tip: `Абонементы, закончившиеся за ${RENEWAL_WINDOW_DAYS} дней (у которых уже прошли ${RENEWAL_GRACE_DAYS} дней на продление), — какая доля клиентов купила следующий. Не продлившие — ушедшие клиенты. От ${RENEWAL_TONE.good} % — хорошо, ниже ${RENEWAL_TONE.bad} % — плохо.`,
      },
      {
        key: "trials",
        label: "Пробные → покупка",
        tip: `Клиенты, взявшие первое пробное за последние ${TRIAL_WINDOW_DAYS} дней, — сколько уже купили абонемент. От ${TRIAL_TONE.good} % — хорошо, ниже ${TRIAL_TONE.bad} % — плохо.`,
      },
      {
        key: "active",
        label: "Активные клиенты",
        tip: "Клиенты, у которых сейчас есть действующий абонемент (замороженные не считаются).",
      },
      {
        key: "visits",
        label: "Посещений",
        tip: "Посещения занятий, отмеченные с 1-го числа, в сравнении с теми же днями прошлого месяца.",
      },
    ],
  },
  {
    key: "team",
    title: "Работа администраторов",
    tip: "Что сделано и что упущено прямо сейчас. Зелёное — всё в порядке, жёлтое — присмотреться, красное — нужно вмешаться.",
    tiles: [
      {
        key: "workday",
        label: "Рабочий день сегодня",
        tip: "Пункты «Рабочего дня» клубов, отмеченные сегодня. Просрочено — время «до» прошло, а отметки нет.",
      },
      {
        key: "unmarked",
        label: "Не отмечены посещения",
        tip: "Записи на занятия, закончившиеся за последние 7 дней, у которых до сих пор нет отметки «Посетил» или «Не пришёл»: абонемент не списан, статистика и зарплата тренера неточные.",
      },
      {
        key: "comments",
        label: "Клиенты без комментария",
        tip: "Клиенты из списков ниже (просрочен платёж, заканчивается срок, мало тренировок), с которыми не связывались 7 дней, — администратор не записал комментарий.",
      },
      {
        key: "overdue",
        label: "Просроченные платежи",
        tip: "Невнесённые платежи рассрочки, срок которых прошёл. Ниже — общая задолженность с будущими платежами.",
      },
      {
        key: "requests",
        label: "Заявки без ответа",
        tip: "Заявки клиентов из приложения на персональные и диагностику, не отмеченные «Отработано».",
      },
      {
        key: "feedback",
        label: "Обращения без ответа",
        tip: "Обращения «Обратной связи», которые ещё не отработаны.",
      },
    ],
  },
];

/** Сетка плиток сводки: по три в ряд. */
export const PULSE_GRID = "lg:grid-cols-3";
