import type { MassageText } from "../trainer/queries";

/**
 * Запись на массаж в приложении (решение владельца 2026-12-28): типы и расчёт
 * шагов без запросов к базе — их проверяют тесты. Свободное время считает
 * база (massage_app_slots), здесь — только что из него показать.
 */

export type MassageService = {
  id: string;
  name: MassageText;
  description: MassageText;
  durationMin: number;
  price: number;
  image: string | null;
};

export type MassageMaster = {
  id: string;
  firstName: MassageText;
  lastName: MassageText;
  role: MassageText;
  avatar: string | null;
  serviceIds: string[];
  /** Не принимает записи: виден последним, выбрать нельзя. */
  inactive: boolean;
  /** Сотрудник клуба — открывает карточку с биографией и отзывами. */
  trainerId: string | null;
  ratingAvg: number | null;
  ratingCount: number;
};

export type MassageCatalog = {
  address: MassageText;
  services: MassageService[];
  specialists: MassageMaster[];
};

/** slots[массажист][услуга]["2026-10-16"] = ["10:00", …] — часы Тбилиси. */
export type SlotMap = Record<string, Record<string, Record<string, string[]>>>;
export type MassageSlots = { today: string; to: string; slots: SlotMap };

export type MassageBooking = {
  id: string;
  specialistId: string;
  serviceId: string;
  date: string;
  start: string;
  end: string;
  startsAt: string;
  endsAt: string;
  service: MassageText;
  firstName: MassageText;
  lastName: MassageText;
  trainerId: string | null;
  photo: string | null;
  avatar: string | null;
  price: number;
  kind: "self" | "gift" | "membership" | "trial";
  clientPaid: number | null;
  address: MassageText;
  phone: string | null;
};

export type Step = "master" | "service" | "date";
export type Flow = "master" | "date" | "service";
export type Selection = {
  specialistId?: string;
  serviceId?: string;
  date?: string;
  start?: string;
};

/** Порядок шагов — как на сайте записи. */
export const FLOW_STEPS: Record<Flow, readonly Step[]> = {
  master: ["master", "service", "date"],
  date: ["date", "service", "master"],
  service: ["service", "master", "date"],
};

function stepDone(step: Step, sel: Selection) {
  if (step === "master") return !!sel.specialistId;
  if (step === "service") return !!sel.serviceId;
  return !!sel.date && !!sel.start;
}

/** Следующий невыбранный шаг; выбрано всё — «confirm». */
export function nextStep(flow: Flow, sel: Selection): Step | "confirm" {
  return FLOW_STEPS[flow].find((s) => !stepDone(s, sel)) ?? "confirm";
}

/** Какой это экран по счёту из четырёх (три шага и подтверждение). */
export function stepNumber(flow: Flow, step: Step | "confirm") {
  return step === "confirm" ? 4 : FLOW_STEPS[flow].indexOf(step) + 1;
}

const startsOf = (slots: SlotMap, master: string, service: string, date: string) =>
  slots[master]?.[service]?.[date] ?? [];

/** Массажисты для шага: делают выбранную услугу; не принимающие — в конце. */
export function mastersFor(cat: MassageCatalog, sel: Selection) {
  const list = cat.specialists.filter((m) =>
    sel.serviceId ? m.serviceIds.includes(sel.serviceId) : m.serviceIds.length > 0,
  );
  return [...list.filter((m) => !m.inactive), ...list.filter((m) => m.inactive)];
}

/** Свободен ли массажист в уже выбранное время (время не выбрано — да). */
export function masterFree(slots: SlotMap, master: MassageMaster, sel: Selection) {
  if (master.inactive) return false;
  if (!sel.date || !sel.start) return true;
  const services = sel.serviceId ? [sel.serviceId] : master.serviceIds;
  return services.some((s) => startsOf(slots, master.id, s, sel.date!).includes(sel.start!));
}

/** Услуги, на которые можно записаться при текущем выборе. */
export function servicesFor(cat: MassageCatalog, slots: SlotMap, sel: Selection) {
  return cat.services.filter((s) =>
    cat.specialists.some(
      (m) =>
        (!sel.specialistId || m.id === sel.specialistId) &&
        m.serviceIds.includes(s.id) &&
        masterFree(slots, m, { ...sel, serviceId: s.id }),
    ),
  );
}

/** Свободные времена дня при текущем выборе. */
export function startsFor(cat: MassageCatalog, slots: SlotMap, date: string, sel: Selection) {
  const set = new Set<string>();
  for (const m of cat.specialists) {
    if (m.inactive || (sel.specialistId && m.id !== sel.specialistId)) continue;
    for (const s of m.serviceIds)
      if (!sel.serviceId || s === sel.serviceId)
        for (const time of startsOf(slots, m.id, s, date)) set.add(time);
  }
  return [...set].sort();
}

/** Дни со свободным временем при текущем выборе, по порядку. */
export function freeDates(cat: MassageCatalog, slots: SlotMap, sel: Selection) {
  const set = new Set<string>();
  for (const m of cat.specialists) {
    if (m.inactive || (sel.specialistId && m.id !== sel.specialistId)) continue;
    for (const s of m.serviceIds)
      if (!sel.serviceId || s === sel.serviceId)
        for (const [date, starts] of Object.entries(slots[m.id]?.[s] ?? {}))
          if (starts.length > 0) set.add(date);
  }
  return [...set].sort();
}

/**
 * Ближайшее время массажиста: первый свободный день и первые времена. Услуга
 * не выбрана — по самой длинной его услуге: время подойдёт под любую.
 */
export function nearestSlots(
  cat: MassageCatalog,
  slots: SlotMap,
  master: MassageMaster,
  serviceId?: string,
  count = 5,
) {
  const own = cat.services.filter((s) => master.serviceIds.includes(s.id));
  const service =
    serviceId ??
    own.reduce<MassageService | null>((a, b) => (a && a.durationMin >= b.durationMin ? a : b), null)
      ?.id;
  if (!service || master.inactive) return null;
  const byDate = slots[master.id]?.[service] ?? {};
  const date = Object.keys(byDate)
    .filter((d) => byDate[d].length > 0)
    .sort()[0];
  return date ? { date, starts: byDate[date].slice(0, count) } : null;
}

/** «10:00» + 90 → «11:30». */
export function addMinutes(hhmm: string, minutes: number) {
  const [h, m] = hhmm.split(":").map(Number);
  const total = Math.min(24 * 60, h * 60 + m + minutes);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Месяц «2026-10» ± n. */
export function shiftMonth(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** Клетки месяца с понедельника: null — пустая клетка перед первым числом. */
export function monthCells(month: string): (string | null)[] {
  const [y, m] = month.split("-").map(Number);
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
  ];
}

export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
