/**
 * Триггерные уведомления клиентского приложения — каталог для страницы
 * «Мобильное приложение» → «Триггеры» (routes/_authenticated/push-triggers.tsx).
 *
 * Тексты, включение и параметры хранятся в базе (push_triggers, строка на
 * формат и триггер), когда и кому уходит — решает база
 * (db/migrations/2026-10-15_push_triggers.sql, push_triggers_run). Здесь —
 * подписи, описание срабатывания, переменные текста и поля параметров.
 * Ключи и параметры должны совпадать с миграцией.
 */
import { plural } from "@/lib/payroll";

export type TriggerGroup =
  | "classes"
  | "memberships"
  | "payments"
  | "returns"
  | "engagement"
  | "massage"
  | "trainers";

export const TRIGGER_GROUPS: { key: TriggerGroup; title: string }[] = [
  { key: "classes", title: "Занятия" },
  { key: "memberships", title: "Абонементы" },
  { key: "payments", title: "Оплата" },
  { key: "massage", title: "Массаж" },
  { key: "trainers", title: "Тренерам" },
  { key: "returns", title: "Возврат на тренировки" },
  { key: "engagement", title: "Вовлечение" },
];

/**
 * Лимит блока «Возвраты и абонементы» (решение владельца 2026-12-29): столько
 * уведомлений этого блока получает клиент за любые 7 дней и за один день.
 * Действует в базе — push_trigger_allowed
 * (db/migrations/2026-12-29_zzzzzzzzz_push_return_triggers.sql), здесь — для
 * подписи: менять оба места.
 */
export const TRIGGER_LIMIT = { perWeek: 2, perDay: 1 };

/** Блоки страницы: сервисные уходят всегда, у возвратов — общий лимит. */
export const TRIGGER_BLOCKS: { limited: boolean; title: string; lead: string }[] = [
  {
    limited: false,
    title: "Сервисные",
    lead: "О записи, оплате и массаже. Уходят всегда, лимит на них не действует.",
  },
  {
    limited: true,
    title: "Возвраты и абонементы",
    lead: "Возвращают клиентов на тренировки и напоминают о продлении.",
  },
];

export type TriggerParamKey = "hours" | "days" | "left" | "send_hour";
export type TriggerParams = Partial<Record<TriggerParamKey, number>>;

export type TriggerParamDef = {
  key: TriggerParamKey;
  label: string;
  tip?: string;
  min: number;
  max: number;
};

/** Переменная текста → что подставится (на языке приложения клиента). */
export type TriggerVars = Record<string, string>;

export type TriggerDef = {
  key: string;
  group: TriggerGroup;
  /** Блок «Возвраты и абонементы»: действует TRIGGER_LIMIT (push_triggers.limited). */
  limited?: true;
  name: string;
  /** Когда и кому уходит — с текущими параметрами. */
  describe: (p: TriggerParams) => string;
  params: TriggerParamDef[];
  /** Как в миграции: параметр не задан — это значение. */
  defaults: TriggerParams;
  vars: TriggerVars;
};

const NAME = { name: "имя клиента" };
const CLUB = { club: "клуб" };
const CLASS_VARS: TriggerVars = {
  ...NAME,
  class: "тренировка (персональная — «Персональная тренировка», диагностика — «Диагностика тела»)",
  when: "когда: «сегодня в 18:00», «завтра в 09:30», «17.10 в 18:00»",
  date: "дата занятия (ДД.ММ)",
  time: "время начала",
  trainer: "тренер",
  ...CLUB,
};

const SEND_HOUR: TriggerParamDef = {
  key: "send_hour",
  label: "Время отправки",
  tip: "Во сколько по Тбилиси уходит уведомление в день срабатывания (с 08:00 до 21:00).",
  min: 8,
  max: 21,
};

export const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;

const hoursText = (n: number) => `${n} ${plural(n, ["час", "часа", "часов"])}`;
const daysText = (n: number) => `${n} ${plural(n, ["день", "дня", "дней"])}`;
const at = (p: TriggerParams, d: TriggerParams) => ` в ${hourLabel(p.send_hour ?? d.send_hour!)}`;

// Тренерам (2026-11-05): пользователям приложения, которым в карточке клиента
// указан тренер (db/migrations/2026-11-05_zz_trainer_app.sql). {name} — имя
// тренера по его карточке клиента.
const TRAINER_VARS: TriggerVars = {
  name: "имя тренера",
  class: "тренировка",
  when: "когда: «сегодня в 18:00», «завтра в 09:30», «17.10 в 18:00»",
  date: "дата занятия (ДД.ММ)",
  time: "время начала",
  ...CLUB,
};

const TRAINER_TRIGGERS: TriggerDef[] = [
  {
    key: "trainer_class_cancelled",
    group: "trainers",
    name: "Тренировка тренера отменена",
    defaults: {},
    describe: () =>
      "Сразу после отмены будущего занятия — его тренеру, если в карточке клиента ему указан тренер. Приходит в любое время суток.",
    params: [],
    vars: TRAINER_VARS,
  },
  {
    key: "trainer_replaced",
    group: "trainers",
    name: "Тренера заменили",
    defaults: {},
    describe: () =>
      "Сразу, когда на будущем занятии поставили замену, — тренеру, которого заменили. {substitute} — кто заменит.",
    params: [],
    vars: { ...TRAINER_VARS, substitute: "кто заменит" },
  },
  {
    key: "trainer_substitute",
    group: "trainers",
    name: "Тренер на замене",
    defaults: {},
    describe: () =>
      "Сразу, когда тренера поставили заменяющим на будущее занятие, — ему. {replaced} — кого заменяет.",
    params: [],
    vars: { ...TRAINER_VARS, replaced: "кого заменяет" },
  },
];

// Массаж (2026-12-28): клиенту и массажисту с приложением — о записи, откуда бы
// её ни сделали: приложение, сайт записи, портал
// (db/migrations/2026-12-28_zzzzzzzzz_massage_app_booking.sql).
const MASSAGE_VARS: TriggerVars = {
  ...NAME,
  service: "услуга массажа",
  when: "когда: «сегодня в 18:00», «завтра в 09:30», «17.10 в 18:00»",
  date: "дата сеанса (ДД.ММ)",
  time: "время начала",
  master: "массажист",
  ...CLUB,
};
const MASSEUR_VARS: TriggerVars = {
  ...MASSAGE_VARS,
  name: "имя массажиста",
  client: "клиент из записи",
};

export const MASSAGE_TRIGGERS: TriggerDef[] = [
  {
    key: "massage_booked",
    group: "massage",
    name: "Клиент записан на массаж",
    defaults: {},
    describe: () =>
      "Сразу после записи в приложении, на сайте или в портале — клиенту, если у него есть карточка в клубе и приложение. Приходит в любое время суток.",
    params: [],
    vars: MASSAGE_VARS,
  },
  {
    key: "massage_moved",
    group: "massage",
    name: "Запись клиента перенесли",
    defaults: {},
    describe: () => "Сразу, когда у будущей записи сменили время, день или массажиста, — клиенту.",
    params: [],
    vars: MASSAGE_VARS,
  },
  {
    key: "massage_cancelled",
    group: "massage",
    name: "Запись клиента отменена",
    defaults: {},
    describe: () =>
      "Сразу после отмены будущей записи — клиенту. Если клиент отменил сам в приложении — не приходит.",
    params: [],
    vars: MASSAGE_VARS,
  },
  {
    key: "massage_reminder",
    group: "massage",
    name: "Напоминание о массаже",
    defaults: { hours: 3 },
    describe: (p) =>
      `За ${hoursText(p.hours ?? 3)} до начала — клиенту. Если это время выпадает на ночь (22:00–09:00) — в 09:00 или накануне в 21:00. Записавшимся позже не приходит.`,
    params: [{ key: "hours", label: "За сколько часов до начала", min: 1, max: 48 }],
    vars: MASSAGE_VARS,
  },
  {
    key: "masseur_booked",
    group: "massage",
    name: "Массажисту: новая запись",
    defaults: {},
    describe: () =>
      "Сразу после новой записи к массажисту — этому массажисту, если он указан в карточке клиента на вкладке «Приложение». Приходит в любое время суток.",
    params: [],
    vars: MASSEUR_VARS,
  },
  {
    key: "masseur_moved",
    group: "massage",
    name: "Массажисту: запись перенесена",
    defaults: {},
    describe: () => "Сразу, когда у будущей записи сменили время или день, — её массажисту.",
    params: [],
    vars: MASSEUR_VARS,
  },
  {
    key: "masseur_cancelled",
    group: "massage",
    name: "Массажисту: запись отменена",
    defaults: {},
    describe: () =>
      "Сразу после отмены будущей записи или передачи её другому массажисту — прежнему массажисту.",
    params: [],
    vars: MASSEUR_VARS,
  },
];

export const PUSH_TRIGGERS: TriggerDef[] = [
  {
    key: "class_reminder",
    group: "classes",
    name: "Напоминание о занятии",
    defaults: { hours: 3 },
    describe: (p) =>
      `За ${hoursText(p.hours ?? 3)} до начала — всем записанным. Если это время выпадает на ночь (22:00–09:00) — в 09:00 или накануне в 21:00. Записавшимся позже не приходит.`,
    params: [{ key: "hours", label: "За сколько часов до начала", min: 1, max: 48 }],
    vars: CLASS_VARS,
  },
  {
    key: "booked_for_client",
    group: "classes",
    name: "Вас записали на занятие",
    defaults: {},
    describe: () =>
      "Сразу, когда клиента записал администратор (в админке). Если клиент записался сам — не приходит.",
    params: [],
    vars: CLASS_VARS,
  },
  {
    key: "class_cancelled",
    group: "classes",
    name: "Занятие отменено",
    defaults: {},
    describe: () =>
      "Сразу после отмены или удаления будущего занятия в расписании — всем, кто был записан. Приходит в любое время суток.",
    params: [],
    vars: CLASS_VARS,
  },
  {
    key: "class_rescheduled",
    group: "classes",
    name: "Занятие перенесли",
    defaults: {},
    describe: () =>
      "Через 2–3 минуты после того, как будущему занятию поменяли время, — всем записанным. Если время поправили ещё раз — уйдёт итоговое, вернули прежнее — ничего. {was} — прежнее время. Приходит в любое время суток.",
    params: [],
    vars: { ...CLASS_VARS, was: "прежнее время: «завтра в 15:00»" },
  },
  {
    key: "booking_removed",
    group: "classes",
    name: "Запись снял администратор",
    defaults: {},
    describe: () =>
      "Через 2–3 минуты после того, как сотрудник отписал клиента от будущего занятия. Если клиент отменил запись сам — не приходит. Приходит в любое время суток.",
    params: [],
    vars: CLASS_VARS,
  },
  {
    // 2026-11-17, db/migrations/2026-11-17_waitlist_spot_push.sql.
    key: "waitlist_spot_open",
    group: "classes",
    name: "Освободилось место",
    defaults: {},
    describe: () =>
      "Сразу, когда на заполненном занятии освободилось место (клиент отменил запись, запись удалили, вместимость увеличили), — всем из листа ожидания; записывается тот, кто успел первым. Не приходит, если до начала меньше 15 минут, и повторно тому же человеку в течение 10 минут. Приходит в любое время суток.",
    params: [],
    vars: CLASS_VARS,
  },
  {
    key: "trainer_substitution",
    group: "classes",
    name: "Замена тренера",
    defaults: {},
    describe: () =>
      "Сразу, когда на занятии поставили замену тренера, — тем, кто записался раньше замены. {trainer} — новый тренер.",
    params: [],
    vars: CLASS_VARS,
  },
  {
    key: "membership_activated",
    group: "memberships",
    name: "Абонемент оформлен",
    defaults: {},
    describe: () =>
      "Сразу после продажи абонемента — в админке или покупки в приложении (в том числе продление в очереди).",
    params: [],
    vars: { ...NAME, membership: "абонемент", ...CLUB },
  },
  {
    key: "membership_expiring",
    group: "memberships",
    limited: true,
    name: "Абонемент скоро закончится",
    defaults: { days: 3, send_hour: 11 },
    describe: (p) =>
      `За ${daysText(p.days ?? 3)} до окончания срока${at(p, { send_hour: 11 })}. Не приходит, если продление уже куплено, включено автопродление или это пробный.`,
    params: [{ key: "days", label: "За сколько дней до окончания", min: 1, max: 30 }, SEND_HOUR],
    vars: {
      ...NAME,
      membership: "абонемент",
      date: "последний день абонемента (ДД.ММ)",
      days: "сколько дней осталось",
      ...CLUB,
    },
  },
  {
    key: "membership_ended",
    group: "memberships",
    limited: true,
    name: "Абонемент закончился",
    defaults: { send_hour: 11 },
    describe: (p) =>
      `На следующий день после окончания срока${at(p, { send_hour: 11 })}, если нового абонемента нет и тренировки в нём ещё оставались (об отхоженном — «Тренировки закончились»). Пробный — не в счёт.`,
    params: [SEND_HOUR],
    vars: { ...NAME, membership: "абонемент", date: "последний день абонемента (ДД.ММ)", ...CLUB },
  },
  {
    key: "visits_low",
    group: "memberships",
    limited: true,
    name: "Осталось мало тренировок",
    defaults: { left: 2 },
    describe: (p) =>
      `После списания тренировки, когда в абонементе осталось ${p.left ?? 2} или меньше (но не ноль). Один раз на абонемент; не приходит, если продление уже куплено. Пробное и разовое посещение — не в счёт.`,
    params: [
      {
        key: "left",
        label: "Когда осталось тренировок",
        tip: "Уведомление придёт, когда остаток станет таким или меньше.",
        min: 1,
        max: 5,
      },
    ],
    vars: { ...NAME, membership: "абонемент", left: "сколько тренировок осталось", ...CLUB },
  },
  {
    key: "visits_exhausted",
    group: "memberships",
    limited: true,
    name: "Тренировки закончились",
    defaults: {},
    describe: () =>
      "Когда списана последняя тренировка абонемента и продления нет. Пробное и разовое посещение — не в счёт.",
    params: [],
    vars: { ...NAME, membership: "абонемент", ...CLUB },
  },
  {
    key: "installment_due",
    group: "payments",
    name: "Скоро платёж по рассрочке",
    defaults: { days: 1, send_hour: 11 },
    describe: (p) => {
      const days = p.days ?? 1;
      return `${days === 0 ? "В день платежа" : `За ${daysText(days)} до платежа`}${at(p, { send_hour: 11 })} — по каждому невнесённому платежу графика.`;
    },
    params: [
      {
        key: "days",
        label: "За сколько дней до платежа",
        tip: "0 — в сам день платежа.",
        min: 0,
        max: 14,
      },
      SEND_HOUR,
    ],
    vars: {
      ...NAME,
      amount: "сумма платежа (число, без ₾)",
      date: "дата платежа (ДД.ММ)",
      membership: "абонемент",
      ...CLUB,
    },
  },
  {
    key: "installment_overdue",
    group: "payments",
    name: "Платёж просрочен",
    defaults: { days: 1, send_hour: 11 },
    describe: (p) =>
      `Через ${daysText(p.days ?? 1)} после даты платежа${at(p, { send_hour: 11 })}, если он не внесён. Один раз на платёж.`,
    params: [{ key: "days", label: "Через сколько дней после даты", min: 1, max: 30 }, SEND_HOUR],
    vars: {
      ...NAME,
      amount: "сумма платежа (число, без ₾)",
      date: "дата платежа (ДД.ММ)",
      membership: "абонемент",
      ...CLUB,
    },
  },
  {
    key: "trial_followup",
    group: "returns",
    limited: true,
    name: "После пробной тренировки",
    defaults: { hours: 3 },
    describe: (p) =>
      `Через ${hoursText(p.hours ?? 3)} после посещённой пробной тренировки, если абонемент ещё не куплен. Ночью ждёт до 09:00.`,
    params: [{ key: "hours", label: "Через сколько часов после занятия", min: 1, max: 48 }],
    vars: { ...NAME, ...CLUB },
  },
  {
    key: "rate_trainer",
    group: "engagement",
    limited: true,
    name: "Оцените тренера",
    defaults: { hours: 2 },
    describe: (p) =>
      `Через ${hoursText(p.hours ?? 2)} после посещённого занятия — если клиент ещё не оценивал этого тренера. Один раз на тренера; ночью ждёт до 09:00. Самое необязательное: уходит, только если за 7 дней не было других уведомлений этого блока. После пробной не приходит, пока включено «После пробной тренировки».`,
    params: [{ key: "hours", label: "Через сколько часов после занятия", min: 1, max: 48 }],
    vars: CLASS_VARS,
  },
  {
    key: "membership_not_started",
    group: "returns",
    limited: true,
    name: "Купили, но не начали ходить",
    defaults: { days: 5, send_hour: 12 },
    describe: (p) =>
      `Через ${daysText(p.days ?? 5)} после покупки абонемента${at(p, { send_hour: 12 })}, если клиент ни разу не пришёл и не записан. Один раз на абонемент; пробное, разовое и персональные — не в счёт.`,
    params: [
      { key: "days", label: "Через сколько дней после покупки", min: 1, max: 30 },
      SEND_HOUR,
    ],
    vars: {
      ...NAME,
      membership: "абонемент",
      days: "сколько дней прошло",
      ...CLUB,
    },
  },
  {
    key: "no_show_followup",
    group: "returns",
    limited: true,
    name: "Не пришли на занятие",
    defaults: { send_hour: 12 },
    describe: (p) =>
      `На следующий день после «Не посетил»${at(p, { send_hour: 12 })}, если клиент с тех пор не был и не записан. С уважительной причиной не приходит; не чаще раза в неделю.`,
    params: [SEND_HOUR],
    vars: CLASS_VARS,
  },
  {
    key: "cancelled_not_rebooked",
    group: "returns",
    limited: true,
    name: "Отменили и не записались снова",
    defaults: { hours: 24 },
    describe: (p) =>
      `Через ${hoursText(p.hours ?? 24)} после того, как клиент сам отменил запись, если новой нет, а тренировки в абонементе остались. Не чаще раза в неделю; ночью ждёт до 09:00.`,
    params: [{ key: "hours", label: "Через сколько часов после отмены", min: 1, max: 72 }],
    vars: CLASS_VARS,
  },
  {
    key: "week_no_visits",
    group: "returns",
    limited: true,
    name: "Неделя без тренировок",
    defaults: { days: 7, send_hour: 12 },
    describe: (p) =>
      `Клиенту с действующим абонементом, если ${daysText(p.days ?? 7)} не было посещений и нет будущих записей${at(p, { send_hour: 12 })}. Дальше его сменяет «Давно не был в клубе»: этот срок должен быть меньше.`,
    params: [{ key: "days", label: "Сколько дней без посещений", min: 3, max: 30 }, SEND_HOUR],
    vars: {
      ...NAME,
      date: "дата последнего посещения (ДД.ММ)",
      days: "сколько дней прошло",
      ...CLUB,
    },
  },
  {
    key: "no_visits",
    group: "returns",
    limited: true,
    name: "Давно не был в клубе",
    defaults: { days: 14, send_hour: 12 },
    describe: (p) =>
      `Клиенту с действующим абонементом, если ${daysText(p.days ?? 14)} не было посещений и нет будущих записей${at(p, { send_hour: 12 })}. Один раз после каждого последнего посещения.`,
    params: [{ key: "days", label: "Сколько дней без посещений", min: 3, max: 90 }, SEND_HOUR],
    vars: {
      ...NAME,
      date: "дата последнего посещения (ДД.ММ)",
      days: "сколько дней прошло",
      ...CLUB,
    },
  },
  {
    key: "lapsed_return",
    group: "returns",
    limited: true,
    name: "Абонемент закончился давно",
    defaults: { days: 14, send_hour: 12 },
    describe: (p) =>
      `Через ${daysText(p.days ?? 14)} после конца последнего абонемента (по сроку или по последней тренировке)${at(p, { send_hour: 12 })}, если нового нет. Один раз на абонемент; пробное и разовое — не в счёт.`,
    params: [
      { key: "days", label: "Через сколько дней после окончания", min: 4, max: 90 },
      SEND_HOUR,
    ],
    vars: {
      ...NAME,
      membership: "абонемент",
      date: "когда закончился (ДД.ММ)",
      ...CLUB,
    },
  },
  {
    key: "milestone",
    group: "engagement",
    limited: true,
    name: "Юбилейная тренировка",
    defaults: { hours: 3 },
    describe: (p) =>
      `Через ${hoursText(p.hours ?? 3)} после 10-й, 25-й, 50-й, 100-й и каждой следующей сотой тренировки. Считаются посещения, отмеченные в портале; ночью ждёт до 09:00.`,
    params: [{ key: "hours", label: "Через сколько часов после занятия", min: 1, max: 48 }],
    vars: { ...CLASS_VARS, count: "какая тренировка по счёту: 10, 25, 50…" },
  },
  {
    key: "birthday",
    group: "engagement",
    limited: true,
    name: "День рождения",
    defaults: { send_hour: 10 },
    describe: (p) =>
      `В день рождения${at(p, { send_hour: 10 })}. Дата — из карточки клиента или анкеты приложения.`,
    params: [SEND_HOUR],
    vars: { ...NAME, ...CLUB },
  },
  ...MASSAGE_TRIGGERS,
  ...TRAINER_TRIGGERS,
];

export const triggerDef = (key: string) => PUSH_TRIGGERS.find((t) => t.key === key);

/** Переменные в тексте: «{name}, ждём на {class}» → ["name", "class"]. */
export function templateVars(text: string | null | undefined): string[] {
  return [...new Set([...(text ?? "").matchAll(/\{([^{}\s]+)\}/g)].map((m) => m[1]))];
}

/** Переменные, которых у триггера нет: они так и останутся в тексте фигурными скобками. */
export function unknownVars(texts: (string | null | undefined)[], vars: TriggerVars): string[] {
  return [...new Set(texts.flatMap(templateVars))].filter((v) => !(v in vars));
}

/** Параметры для сохранения: только поля триггера, целые, в пределах. */
export function cleanParams(def: TriggerDef, values: TriggerParams): TriggerParams {
  const out: TriggerParams = {};
  for (const p of def.params) {
    const raw = values[p.key] ?? def.defaults[p.key];
    if (raw === undefined || !Number.isFinite(raw)) continue;
    out[p.key] = Math.min(p.max, Math.max(p.min, Math.round(raw)));
  }
  return out;
}

/** Вставка переменной в текст на место курсора (или в конец). */
export function insertAt(
  text: string,
  token: string,
  start: number | null | undefined,
  end: number | null | undefined,
): { text: string; caret: number } {
  const s = start ?? text.length;
  const e = end ?? s;
  const before = text.slice(0, s);
  const after = text.slice(e);
  const pad = before && !/\s$/.test(before) && !/[«„(]$/.test(before) ? " " : "";
  const next = before + pad + token + after;
  return { text: next, caret: (before + pad + token).length };
}
