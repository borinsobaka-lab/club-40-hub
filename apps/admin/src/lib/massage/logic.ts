/**
 * «Массаж» — типы и расчёты раздела (таблицы massage_*,
 * db/migrations/2026-12-28_zzz_massage.sql; устройство — MASSAGE.md). Без
 * запросов: их делает lib/massage/data.ts, расчёты проверяет logic.test.ts.
 */
import type { ContentLang } from "@/lib/content-i18n";

/** Текст на языках сайта записи. */
export type LText = Partial<Record<ContentLang, string>>;
export type TimeRange = { start: string; end: string };
export type MassagePayMethod = "cash" | "card" | "transfer";

export type MassageService = {
  id: string;
  name: LText;
  description: LText;
  duration_min: number;
  price: number;
  image: string | null;
  sort_order: number;
  deleted_at: string | null;
};

export type MassageSpecialist = {
  id: string;
  first_name: LText;
  last_name: LText;
  role: LText;
  bio: LText;
  email: string | null;
  avatar: string | null;
  service_ids: string[];
  payout_per_session: number | null;
  inactive: boolean;
  trainer_id: string | null;
  sort_order: number;
  deleted_at: string | null;
};

export type MassageDay = {
  specialist_id: string;
  date: string;
  windows: TimeRange[];
  breaks: TimeRange[];
};

export type MassageBooking = {
  id: string;
  specialist_id: string;
  service_id: string;
  date: string;
  start_time: string;
  end_time: string;
  status: "confirmed" | "cancelled";
  cancelled_at: string | null;
  client_name: string | null;
  client_phone: string | null;
  client_email: string | null;
  comment: string | null;
  lang: ContentLang | null;
  source: "site" | "admin" | "portal" | "app";
  reminder_sent_at: string | null;
  membership: boolean;
  membership_id: string | null;
  gift: boolean;
  gift_membership_id: string | null;
  client_id: string | null;
  price: number;
  payout: number;
  paid_at: string | null;
  client_paid_at: string | null;
  client_paid_amount: number | null;
  client_payment_method: MassagePayMethod | null;
  created_at: string;
  created_by_name: string | null;
  cancelled_by_name: string | null;
};

export type MassageMembership = {
  id: string;
  client_name: string | null;
  client_phone: string;
  total: number;
  used: number;
  note: string | null;
  start_date: string;
  created_at: string;
  price: number | null;
  payment_method: MassagePayMethod | null;
  sold_on: string | null;
};

export type MassageReview = {
  id: string;
  specialist_id: string;
  author_name: string;
  rating: number;
  text: string;
  date: string;
};

export type MassageSettings = {
  brand_name: LText;
  brand_address: LText;
  brand_avatar: string | null;
  brand_banner: string | null;
  phone: string | null;
  whatsapp: string | null;
  min_lead_minutes: number;
  rooms: number;
  payout_per_session: number;
  notify_emails: string[];
};

export type MassageCatalog = {
  settings: MassageSettings;
  services: MassageService[];
  specialists: MassageSpecialist[];
};

/** Чем оплачен сеанс. */
export type BookingKind = "self" | "membership" | "gift";

export const KIND_LABEL: Record<BookingKind, string> = {
  self: "Клиент платит",
  membership: "По абонементу",
  gift: "Подарочный",
};
export const SOURCE_LABEL: Record<MassageBooking["source"], string> = {
  site: "Сайт записи",
  admin: "Прежняя админка",
  portal: "Портал",
  app: "Приложение",
};
export const PAY_LABEL: Record<MassagePayMethod, string> = {
  cash: "Наличные",
  card: "Карта",
  transfer: "Перевод",
};
export const PAY_METHODS = Object.keys(PAY_LABEL) as MassagePayMethod[];

/** За сколько до сеанса закрывается запись на сайте. */
export const LEAD_OPTIONS = [
  { value: 0, label: "Не закрывать" },
  { value: 30, label: "За 30 минут" },
  { value: 60, label: "За 1 час" },
  { value: 120, label: "За 2 часа" },
  { value: 180, label: "За 3 часа" },
  { value: 360, label: "За 6 часов" },
  { value: 720, label: "За 12 часов" },
  { value: 1440, label: "За сутки" },
];

/** По-русски, а если перевода нет — на любом языке. */
export function lt(v: LText | null | undefined): string {
  return v?.ru?.trim() || v?.en?.trim() || v?.ka?.trim() || "";
}

export function masterName(s: MassageSpecialist | undefined): string {
  return s ? `${lt(s.first_name)} ${lt(s.last_name)}`.trim() || "Без имени" : "Удалён";
}

export const bookingKind = (b: Pick<MassageBooking, "gift" | "membership">): BookingKind =>
  b.gift ? "gift" : b.membership ? "membership" : "self";

export const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const toHHMM = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Дата и минуты по часам Тбилиси — сеансы живут по ним, где бы ни был компьютер. */
export function tbilisiNow(now = new Date()): { date: string; minutes: number } {
  const d = new Date(now.getTime() + 4 * 3600_000);
  return {
    date: d.toISOString().slice(0, 10),
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Понедельник недели, в которую входит день. */
export function weekStart(iso: string): string {
  return addDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));
}
export const weekDays = (monday: string) => Array.from({ length: 7 }, (_, i) => addDays(monday, i));

const DAY = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const MONTH = "янв. фев. мар. апр. мая июн. июл. авг. сен. окт. ноя. дек.".split(" ");
/** «пн, 5 янв.» */
export function dayLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${DAY[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTH[d.getUTCMonth()]}`;
}
export function weekLabel(monday: string): string {
  const a = new Date(`${monday}T00:00:00Z`);
  const b = new Date(`${addDays(monday, 6)}T00:00:00Z`);
  const from =
    a.getUTCMonth() === b.getUTCMonth()
      ? `${a.getUTCDate()}`
      : `${a.getUTCDate()} ${MONTH[a.getUTCMonth()]}`;
  return `${from}–${b.getUTCDate()} ${MONTH[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
}

/** Сеанс закончился. */
export function isPast(
  b: Pick<MassageBooking, "date" | "end_time">,
  now: { date: string; minutes: number },
): boolean {
  return b.date < now.date || (b.date === now.date && toMin(b.end_time) <= now.minutes);
}

export function byTime(a: MassageBooking, b: MassageBooking): number {
  return a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time);
}

/**
 * Свободное время мастера на день, шаг 30 минут от начала рабочего окна. Окончательно
 * решает база (massage_slot_problem) — правила те же: окно, перерывы, записи
 * мастера, общий кабинет.
 */
export function freeSlots(p: {
  date: string;
  specialistId: string;
  durationMin: number;
  rooms: number;
  days: MassageDay[];
  bookings: MassageBooking[];
  /** Переносимая запись сама себе не мешает. */
  exceptId?: string;
}): string[] {
  const day = p.days.find((d) => d.date === p.date && d.specialist_id === p.specialistId);
  if (!day) return [];
  const busy = p.bookings.filter(
    (b) => b.date === p.date && b.status === "confirmed" && b.id !== p.exceptId,
  );
  const cross = (r: { start: string; end: string }, from: number, to: number) =>
    toMin(r.start) < to && from < toMin(r.end);
  const out = new Set<string>();
  for (const w of day.windows)
    for (let from = toMin(w.start); from + p.durationMin <= toMin(w.end); from += 30) {
      const to = from + p.durationMin;
      if (day.breaks.some((r) => cross(r, from, to))) continue;
      const at = busy.filter((b) => cross({ start: b.start_time, end: b.end_time }, from, to));
      if (at.some((b) => b.specialist_id === p.specialistId) || at.length >= p.rooms) continue;
      out.add(toHHMM(from));
    }
  return [...out].sort();
}

/** Записи дня, которые окажутся вне рабочих часов. */
export function outsideHours(windows: TimeRange[], bookings: MassageBooking[]): MassageBooking[] {
  return bookings.filter(
    (b) => !windows.some((w) => w.start <= b.start_time && b.end_time <= w.end),
  );
}

/** Ошибка в часах работы; null — всё верно. */
export function rangesError(windows: TimeRange[], breaks: TimeRange[]): string | null {
  for (const r of [...windows, ...breaks]) {
    if (!r.start || !r.end) return "Укажите начало и конец";
    if (r.start >= r.end) return "Начало должно быть раньше конца";
  }
  const sorted = [...windows].sort((a, b) => a.start.localeCompare(b.start));
  if (sorted.some((w, i) => i > 0 && w.start < sorted[i - 1].end))
    return "Часы работы пересекаются";
  if (breaks.some((r) => !windows.some((w) => w.start <= r.start && r.end <= w.end)))
    return "Перерыв должен быть внутри рабочих часов";
  return null;
}

/** Последние 9 цифр — как massage_phone_key в базе. */
export function phoneKey(phone: string | null | undefined): string | null {
  const d = (phone ?? "").replace(/\D/g, "");
  return d.length >= 7 ? d.slice(-9) : null;
}

export type MassageClient = {
  key: string;
  name: string;
  phone: string | null;
  email: string | null;
  lang: ContentLang | null;
  clientId: string | null;
  visits: number;
  cancelled: number;
  last: string | null;
  next: string | null;
  /** Сколько клиент заплатил сам (отмечено). */
  paid: number;
  bookings: MassageBooking[];
};

/**
 * Клиенты массажа — из записей: один человек — это общий телефон или почта.
 * Имя и контакты — из последней записи, где они есть.
 */
export function massageClients(
  bookings: MassageBooking[],
  now: { date: string; minutes: number },
): MassageClient[] {
  const parent = new Map<string, string>();
  const root = (k: string): string => {
    let r = k;
    while (parent.get(r) !== undefined && parent.get(r) !== r) r = parent.get(r)!;
    return r;
  };
  const keysOf = (b: MassageBooking) =>
    [
      phoneKey(b.client_phone) && `p:${phoneKey(b.client_phone)}`,
      b.client_email?.trim() && `e:${b.client_email.trim().toLowerCase()}`,
      b.client_id && `c:${b.client_id}`,
    ].filter((k): k is string => !!k);
  const withKey = bookings.map((b) => ({ b, keys: keysOf(b) }));
  for (const { keys } of withKey)
    for (const k of keys) {
      if (!parent.has(k)) parent.set(k, k);
      parent.set(root(k), root(keys[0]));
    }
  const groups = new Map<string, MassageBooking[]>();
  for (const { b, keys } of withKey) {
    if (!keys.length && !b.client_name) continue;
    const k = keys.length ? root(keys[0]) : `b:${b.id}`;
    groups.set(k, [...(groups.get(k) ?? []), b]);
  }
  return [...groups.entries()].map(([key, list]) => {
    const sorted = [...list].sort(byTime);
    const pick = <K extends keyof MassageBooking>(f: K) =>
      [...sorted].reverse().find((b) => b[f])?.[f] ?? null;
    const ok = sorted.filter((b) => b.status === "confirmed");
    const done = ok.filter((b) => isPast(b, now));
    return {
      key,
      name: pick("client_name") ?? "Без имени",
      phone: pick("client_phone"),
      email: pick("client_email"),
      lang: pick("lang"),
      clientId: pick("client_id"),
      visits: done.length,
      cancelled: sorted.length - ok.length,
      last: done.at(-1)?.date ?? null,
      next: ok.find((b) => !isPast(b, now))?.date ?? null,
      paid: ok.reduce((s, b) => s + (b.client_paid_amount ?? 0), 0),
      bookings: sorted.reverse(),
    };
  });
}

export type MassageFinance = {
  sessions: number;
  cancelled: number;
  /** Сеансы, за которые клиент платит сам: сумма по ценам записей. */
  selfTotal: number;
  selfCount: number;
  /** Из них отмечено оплаченным. */
  paidTotal: number;
  paidCount: number;
  byMethod: Record<MassagePayMethod, number>;
  /** Продажи абонементов на массаж. */
  membershipsTotal: number;
  membershipsCount: number;
  /** Проданы, но сумма не указана (заведены в прежней админке). */
  membershipsNoPrice: number;
  membershipSessions: number;
  giftSessions: number;
  /** Подарочные по цене прайса — во что подарок обошёлся студии массажа. */
  giftTotal: number;
  payout: number;
  payoutPaid: number;
  payoutDue: number;
  /** Доход: сеансы клиентов и абонементы. */
  income: number;
  profit: number;
  masters: {
    id: string;
    sessions: number;
    income: number;
    payout: number;
    paid: number;
    due: number;
    dueIds: string[];
  }[];
  services: { id: string; sessions: number; income: number }[];
};

/**
 * Деньги за период: проведённые сеансы (закончились) по дате сеанса и продажи
 * абонементов по дате продажи. Доход считается по ценам записей: пометка
 * оплаты появилась только в портале, и у прежних записей её нет — сколько
 * не отмечено, показывается отдельно.
 */
export function massageFinance(
  bookings: MassageBooking[],
  memberships: MassageMembership[],
  from: string,
  to: string,
  now: { date: string; minutes: number },
): MassageFinance {
  const inPeriod = (d: string | null) => !!d && d >= from && d <= to;
  const all = bookings.filter((b) => inPeriod(b.date));
  const done = all.filter((b) => b.status === "confirmed" && isPast(b, now));
  const sold = memberships.filter((m) => inPeriod(m.sold_on ?? m.start_date));
  const sum = <T>(list: T[], f: (x: T) => number) =>
    Math.round(list.reduce((s, x) => s + f(x), 0) * 100) / 100;
  // Отмеченная сумма точнее цены: клиенту могли сделать скидку.
  const earned = (b: MassageBooking) =>
    bookingKind(b) === "self"
      ? b.client_paid_at
        ? (b.client_paid_amount ?? b.price)
        : b.price
      : 0;
  const self = done.filter((b) => bookingKind(b) === "self");
  const paid = self.filter((b) => b.client_paid_at);
  const gifts = done.filter((b) => b.gift);
  const membershipsTotal = sum(sold, (m) => m.price ?? 0);
  const selfTotal = sum(self, earned);
  const payout = sum(done, (b) => b.payout);
  const payoutPaid = sum(
    done.filter((b) => b.paid_at),
    (b) => b.payout,
  );
  const group = <T>(
    key: (b: MassageBooking) => string,
    make: (id: string, l: MassageBooking[]) => T,
  ) =>
    [...new Set(done.map(key))].map((id) =>
      make(
        id,
        done.filter((b) => key(b) === id),
      ),
    );
  return {
    sessions: done.length,
    cancelled: all.filter((b) => b.status === "cancelled").length,
    selfTotal,
    selfCount: self.length,
    paidTotal: sum(paid, earned),
    paidCount: paid.length,
    byMethod: Object.fromEntries(
      PAY_METHODS.map((m) => [
        m,
        sum(
          paid.filter((b) => b.client_payment_method === m),
          earned,
        ),
      ]),
    ) as Record<MassagePayMethod, number>,
    membershipsTotal,
    membershipsCount: sold.length,
    membershipsNoPrice: sold.filter((m) => m.price == null).length,
    membershipSessions: done.filter((b) => bookingKind(b) === "membership").length,
    giftSessions: gifts.length,
    giftTotal: sum(gifts, (b) => b.price),
    payout,
    payoutPaid,
    payoutDue: Math.round((payout - payoutPaid) * 100) / 100,
    income: Math.round((selfTotal + membershipsTotal) * 100) / 100,
    profit: Math.round((selfTotal + membershipsTotal - payout) * 100) / 100,
    masters: group(
      (b) => b.specialist_id,
      (id, l) => {
        const due = l.filter((b) => !b.paid_at);
        return {
          id,
          sessions: l.length,
          income: sum(l, earned),
          payout: sum(l, (b) => b.payout),
          paid: sum(
            l.filter((b) => b.paid_at),
            (b) => b.payout,
          ),
          due: sum(due, (b) => b.payout),
          dueIds: due.map((b) => b.id),
        };
      },
    ).sort((a, b) => b.sessions - a.sessions),
    services: group(
      (b) => b.service_id,
      (id, l) => ({ id, sessions: l.length, income: sum(l, earned) }),
    ).sort((a, b) => b.sessions - a.sessions),
  };
}

export function averageRating(reviews: MassageReview[]): number | null {
  return reviews.length
    ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10
    : null;
}
