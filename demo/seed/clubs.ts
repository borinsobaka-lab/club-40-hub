import { named, person, type Person } from "./people";
import { at, chance, day, dayMs, fixedId, int, month, NOW, offsetOf, past, pick, rnd, shuffle, uuid, weekday, weighted } from "./util";

export type Put = (table: string, rows: Record<string, unknown>[]) => void;

/** Сколько дней истории: полтора года — сравнение с прошлым годом заполнено. */
const HISTORY = 520;
const AHEAD = 21;

export const STUDIOS = [
  { id: fixedId("studio-arbat"), name: "Nova Арбат", slug: "arbat", address: "Москва, Большая Дворовая ул., 14", color: "#c0437a", size: 1.15, trainers: [0, 1, 2, 3, 8], admins: [0, 1] },
  { id: fixedId("studio-sokol"), name: "Nova Сокол", slug: "sokol", address: "Москва, Садовая аллея, 7, стр. 2", color: "#7c5cd6", size: 1, trainers: [2, 4, 5, 9], admins: [2, 3] },
  { id: fixedId("studio-hamovniki"), name: "Nova Хамовники", slug: "hamovniki", address: "Москва, Набережный пер., 21", color: "#0f8f83", size: 0.85, trainers: [1, 5, 6, 7], admins: [4, 5] },
];

export type Staff = Person & { id: string; role: string; photo: string; userId: string; studios: string[] };
const TRAINER_NAMES: [string, string, boolean, string, string][] = [
  ["Полина", "Орлова", true, "Растяжка, шпагаты", "Мастер спорта по художественной гимнастике. Мягко и точно ведёт к первому шпагату — даже если вы уверены, что «совсем не гнётесь»."],
  ["Дарья", "Лебедева", true, "Пилатес, здоровая спина", "Сертифицированный инструктор по пилатесу, 8 лет практики. Помогает забыть о напряжении в шее и пояснице."],
  ["Марина", "Фокина", true, "Аэростретчинг", "Влюбит в гамаки с первого занятия. Любит, когда на тренировке смеются."],
  ["Ксения", "Белова", true, "Йога, мобильность", "Преподаёт хатха-йогу и функциональную мобильность. Спокойный темп и внимание к дыханию."],
  ["Алина", "Воронцова", true, "Барре, пилатес", "Хореограф и тренер по барре. Осанка, тонус и лёгкость движений."],
  ["Вероника", "Савельева", true, "Растяжка, МФР", "Работает с фасциями и подвижностью. После её занятий хочется дышать полной грудью."],
  ["Юлия", "Климова", true, "Реформер", "Тренер по пилатесу на реформере. Скрупулёзно следит за техникой."],
  ["Екатерина", "Громова", true, "Йога, растяжка", "Помогает начать с нуля и не бросить через неделю."],
  ["Илья", "Соболев", false, "Силовые, TRX", "Кандидат в мастера спорта по гиревому спорту. Объясняет сложное простыми словами."],
  ["Артём", "Никитин", false, "Функциональный тренинг", "Функциональный тренинг и работа с собственным весом."],
];
const ADMIN_NAMES: [string, string, string][] = [
  ["Елизавета", "Морозова", "senior_admin"], ["Софья", "Карпова", "admin"], ["Наталья", "Зайцева", "senior_admin"],
  ["Валерия", "Титова", "admin"], ["Анастасия", "Егорова", "admin"], ["Татьяна", "Миронова", "admin"],
];

type Workout = { id: string; name: string; type: string; color: string; met: number; capacity: number; photo: string; pop: number; trainers: number[]; desc: string };
const W = (name: string, type: string, color: string, met: number, capacity: number, photo: string, pop: number, trainers: number[], desc: string): Workout =>
  ({ id: fixedId(`workout-${name}`), name, type, color, met, capacity, photo: `${photo}.webp`, pop, trainers, desc });
export const WORKOUTS: Workout[] = [
  W("Растяжка", "recovery", "#ec4899", 2.8, 10, "stretching", 1.25, [0, 5, 7, 2], "Мягкая растяжка всего тела: снимаем зажимы, возвращаем лёгкость и подвижность. Подходит новичкам."),
  W("Шпагаты", "recovery", "#8b5cf6", 3.3, 9, "splits", 1.15, [0, 5, 7], "Последовательно идём к продольному и поперечному шпагату — без боли и рывков."),
  W("Здоровая спина", "recovery", "#14b8a6", 3, 10, "back", 1.2, [1, 3, 5], "Укрепляем мышцы кора и спины, улучшаем осанку. Идеально после рабочего дня за компьютером."),
  W("Аэростретчинг", "hybrid", "#0ea5e9", 3.8, 8, "aero", 1.3, [2, 7, 5], "Растяжка в гамаках: разгружаем позвоночник и пробуем перевёрнутые позы."),
  W("Пилатес", "hybrid", "#22c55e", 3.5, 10, "pilates", 1.15, [1, 4, 6], "Точная работа с глубокими мышцами, контроль дыхания и красивая осанка."),
  W("Реформер", "strength", "#f97316", 4.2, 6, "reformer", 1.3, [6, 1, 4], "Пилатес на реформерах в мини-группе: сопротивление пружин и внимание тренера к каждой."),
  W("Барре", "hybrid", "#f43f5e", 4.5, 10, "barre", 0.95, [4, 0], "Балетный станок, пилатес и немного кардио. Тонус без лишнего объёма."),
  W("Хатха-йога", "recovery", "#84cc16", 2.5, 12, "yoga", 0.9, [3, 7], "Спокойная практика: асаны, дыхание и глубокое расслабление в конце."),
  W("Силовая с TRX", "strength", "#3b82f6", 6, 9, "power", 0.85, [8, 9], "Петли TRX и собственный вес: сила, выносливость и крепкий корпус."),
  W("Утренний поток", "hybrid", "#eab308", 3.4, 12, "morning", 0.85, [3, 7, 4, 9], "Бодрое начало дня: мобилизация суставов, лёгкая силовая и растяжка."),
  W("МФР и мобильность", "recovery", "#78716c", 2.6, 10, "mfr", 0.85, [5, 3, 9], "Работа с роллами и мячами: снимаем напряжение и возвращаем суставам амплитуду."),
];

type Pack = { id: string; name: string; kind: string; visits: number | null; personal: number; diag: number; days: number; price: number; pay: number; full?: number; perClass?: number; tag?: string; style?: string; gift?: string; desc: string; benefits: string[]; freeze: number; active: boolean };
const P = (name: string, kind: string, visits: number | null, personal: number, days: number, price: number, o: Partial<Pack> = {}): Pack =>
  ({ id: fixedId(`pack-${name}`), name, kind, visits, personal, diag: 0, days, price, pay: 1, desc: "", benefits: [], freeze: 0, active: true, ...o });
export const PACKS: Pack[] = [
  P("Пробное занятие", "trial", 1, 0, 14, 990, { desc: "Познакомьтесь со студией и тренером: любое групповое занятие на выбор." }),
  P("4 тренировки", "package", 4, 0, 30, 5600, { perClass: 1400, desc: "Попробовать разные направления и найти своё.", benefits: ["4 групповые тренировки", "Действует 30 дней", "Все студии сети"] }),
  P("8 тренировок", "package", 8, 0, 40, 9900, { perClass: 1240, freeze: 7, desc: "Два раза в неделю — тело быстро скажет спасибо.", benefits: ["8 групповых тренировок", "Действует 40 дней", "Все студии сети", "Заморозка 7 дней"] }),
  P("12 тренировок", "package", 12, 0, 50, 13200, { perClass: 1100, full: 16800, tag: "Хит", style: "bright", freeze: 10, diag: 1, gift: "Диагностика тела", desc: "Самый популярный: заметный результат уже за полтора месяца.", benefits: ["12 групповых тренировок", "Действует 50 дней", "Все студии сети", "Заморозка 10 дней"] }),
  P("24 тренировки", "package", 24, 0, 100, 23900, { perClass: 995, full: 33600, pay: 3, tag: "Выгодно", style: "soft", freeze: 14, diag: 1, gift: "Диагностика тела и персональная тренировка", desc: "Три месяца регулярных занятий и видимый прогресс.", benefits: ["24 групповые тренировки", "Действует 100 дней", "Оплата в 3 платежа", "Заморозка 14 дней"] }),
  P("48 тренировок", "package", 48, 0, 190, 42900, { perClass: 895, full: 67200, pay: 4, freeze: 30, diag: 2, gift: "2 диагностики тела", desc: "Полгода заботы о себе по лучшей цене за занятие.", benefits: ["48 групповых тренировок", "Действует 190 дней", "Оплата в 4 платежа", "Заморозка 30 дней"] }),
  P("5 персональных", "personal", null, 5, 45, 17900, { desc: "Индивидуальная программа с тренером.", benefits: ["5 персональных тренировок", "Действует 45 дней"] }),
  P("10 персональных", "personal", null, 10, 90, 33900, { pay: 2, tag: "−10%", style: "soft", desc: "Персональная работа на результат.", benefits: ["10 персональных тренировок", "Действует 90 дней", "Оплата в 2 платежа"] }),
  P("Разовое посещение", "single", 1, 0, 30, 1600, { desc: "Одно групповое занятие без абонемента." }),
];
const pack = (name: string) => PACKS.find((p) => p.name === name)!;

export type Client = Person & {
  id: string; userId: string | null; studio: number; reg: number; photo: string | null; birthday: string;
  freq: number; pref: number[]; loyal: number; referral: string; goal: string; favorite: Workout[]; trialAt: number | null;
  live: Membership | null; livePersonal: Membership | null; bought: number; left: boolean; lastVisit: string | null; vip?: string; weight: number;
};
type Membership = { id: string; client: Client; pack: Pack; saleId: string; studio: number; sold: number; started: number | null; ends: number | null; visits: number | null; personal: number | null; diag: number; status: string; frozenAt?: number; frozenUntil?: number; freezeUsed?: number; endedAt?: number };
export type Entry = { id: string; studio: number; day: number; start: number; end: number; workout: Workout | null; kind: string; trainer: number; capacity: number | null; booked: number; cancelled?: string; title?: string; rate?: number };
export type Booking = { id: string; entry: Entry; client: Client; status: string; by: string; charged: Membership | null; bal: string | null; bookedAt: string; cancelledAt: string | null; reason: string | null; lead: number | null };
type Sale = { id: string; client: Client; pack: Pack; studio: number; day: number; total: number; list: number; discount: number; promo: string | null; kind: string; seller: Staff; trainer: Staff | null; source: string; payments: { due: number; amount: number; paid: number | null; refunded?: boolean }[]; at: string; method: string };

export type World = {
  trainers: Staff[]; admins: Staff[]; clients: Client[]; entries: Entry[]; bookings: Booking[]; sales: Sale[]; memberships: Membership[];
  hero: Client; heroTrainer: Client; owner: Person & { userId: string };
};

const PROMO = [
  { code: "NOVA10", name: "Для подписчиц", type: "percent", value: 10 },
  { code: "ПОДРУГА", name: "Приведи подругу", type: "percent", value: 15 },
  { code: "ВЕСНА1000", name: "Весенняя акция", type: "amount", value: 1000 },
  { code: "ДЕНЬРОЖДЕНИЯ", name: "Скидка имениннице", type: "percent", value: 20 },
];

export function simulate(put: Put): World {
  const owner = { ...named("Елена", "Соколова"), userId: fixedId("owner") };
  const staff = (p: [string, string, boolean], role: string, n: number, studios: string[]): Staff =>
    ({ ...named(p[0], p[1], p[2]), id: fixedId(`staff-${n}`), role, photo: `s${n}.webp`, userId: fixedId(`staff-user-${n}`), studios });
  const trainers = TRAINER_NAMES.map((t, i) => staff([t[0], t[1], t[2]], "trainer", i + 1, STUDIOS.filter((s) => s.trainers.includes(i)).map((s) => s.id)));
  const admins = ADMIN_NAMES.map((a, i) => staff([a[0], a[1], true], a[2], i + 11, STUDIOS.filter((s) => s.admins.includes(i)).map((s) => s.id)));
  const masseur = staff(["Инна", "Захарова", true], "masseur", 18, STUDIOS.map((s) => s.id));

  // Расписание -------------------------------------------------------------
  const entries: Entry[] = [];
  const byDay = new Map<string, Entry[]>();
  const add = (e: Entry) => {
    entries.push(e);
    const k = `${e.studio}:${e.day}`;
    byDay.set(k, [...(byDay.get(k) ?? []), e]);
  };
  const WEEK = [[10, 11.5, 13, 17], [8, 10, 18, 19, 20], [8, 11, 17.5, 19, 20], [8, 10, 18, 19, 20], [8, 11, 17.5, 19, 20], [9, 11, 18, 19], [10, 11, 12.5, 14]];
  const template = STUDIOS.map((s, si) =>
    WEEK.map((slots, wd) => {
      const busy = new Map<number, number[]>();
      return slots.map((h, k) => {
        const options = WORKOUTS.filter((w) => w.trainers.some((t) => s.trainers.includes(t)));
        const w = h <= 8.5 && k === 0 ? (chance(0.5) ? WORKOUTS[9] : pick(options)) : options[(k * 3 + wd * 2 + si * 4 + int(0, 2)) % options.length];
        const able = w.trainers.filter((t) => s.trainers.includes(t));
        const free = able.filter((t) => !(busy.get(t) ?? []).includes(h));
        const t = pick(free.length ? free : s.trainers);
        busy.set(t, [...(busy.get(t) ?? []), h]);
        return { h, w, t };
      });
    }),
  );
  for (let d = -HISTORY; d <= AHEAD; d++) {
    if ([1, 2].includes(Number(day(d).slice(8))) && month(d) === 1) continue; // 1–2 января выходные
    STUDIOS.forEach((s, si) => {
      for (const { h, w, t } of template[si][weekday(d)]) {
        if (d < -330 && si === 2 && h === 12) continue;
        const e: Entry = { id: uuid(), studio: si, day: d, start: h * 60, end: h * 60 + 55, workout: w, kind: "group", trainer: t, capacity: w.capacity, booked: 0 };
        if (d < -3 && chance(0.012)) e.cancelled = pick(["Заболел тренер", "Отключили электричество", "Не набралась группа"]);
        add(e);
      }
    });
  }

  // Клиенты ----------------------------------------------------------------
  const clients: Client[] = [], sales: Sale[] = [], memberships: Membership[] = [], bookings: Booking[] = [];
  const newClient = (studio: number, reg: number, p: Person = person()): Client => {
    const c: Client = {
      ...p, id: uuid(), studio, reg, photo: null, trialAt: null, live: null, livePersonal: null, bought: 0, left: false, lastVisit: null,
      userId: chance(0.79) ? uuid() : null,
      birthday: `${int(1974, 2003)}-${String(int(1, 12)).padStart(2, "0")}-${String(int(1, 28)).padStart(2, "0")}`,
      freq: weighted([[1.7, 3], [2.4, 5], [3.1, 3], [3.8, 1.3]]),
      pref: weighted([[[480, 780], 3], [[1020, 1260], 6], [[480, 1260], 2]]),
      loyal: 0.74 + rnd() * 0.25,
      referral: weighted([["instagram", 34], ["referral", 28], ["search", 19], ["walk_by", 13], ["other", 6]]),
      goal: weighted([["flexibility", 30], ["body_shape", 22], ["stress_relief", 18]]),
      favorite: shuffle(WORKOUTS).slice(0, 5), weight: int(50, 76),
    };
    clients.push(c);
    return c;
  };

  const shiftAdmin = (si: number, d: number) => admins[STUDIOS[si].admins[Math.abs(d) % 4 < 2 ? 0 : 1]];

  const sell = (c: Client, p: Pack, d: number, kind: string): Membership => {
    const studio = c.studio;
    const bday = c.birthday.slice(5, 7) === day(d).slice(5, 7);
    const promo = p.kind === "package" && p.price > 6000 && chance(bday ? 0.4 : 0.13)
      ? bday ? PROMO[3] : month(d) >= 3 && month(d) <= 5 && chance(0.6) ? PROMO[2] : pick([PROMO[0], PROMO[1]]) : null;
    const growth = d < -365 ? 0.9 : d < -180 ? 0.95 : 1; // цены поднимали дважды
    const list = Math.round((p.price * growth) / 10) * 10;
    const discount = promo ? (promo.type === "percent" ? Math.round((list * promo.value) / 1000) * 10 : promo.value) : 0;
    const total = list - discount;
    const sale: Sale = {
      id: uuid(), client: c, pack: p, studio, day: d, list, total, discount, promo: promo?.code ?? null, kind,
      seller: shiftAdmin(studio, d), trainer: p.kind === "personal" || chance(0.55) ? trainers[pick(STUDIOS[studio].trainers)] : null,
      source: "admin", payments: [], at: past(d, int(560, 1230)), method: weighted([["card", 62], ["transfer", 27], ["cash", 11]]),
    };
    if (p.pay > 1 && chance(0.42)) {
      const part = Math.round(total / p.pay / 10) * 10;
      for (let i = 0; i < p.pay; i++) {
        const due = d + i * 30;
        const amount = i === p.pay - 1 ? total - part * (p.pay - 1) : part;
        const paid = i === 0 ? d : due <= 0 && !(due > -24 && chance(0.42)) ? Math.min(0, due + weighted([[0, 6], [-1, 2], [2, 1], [4, 1]])) : null;
        sale.payments.push({ due, amount, paid });
      }
    }
    sales.push(sale);
    const m: Membership = {
      id: uuid(), client: c, pack: p, saleId: sale.id, studio, sold: d, started: null, ends: null, status: "active",
      visits: p.kind === "personal" ? null : p.visits, personal: p.kind === "personal" ? p.personal : null, diag: p.diag,
    };
    memberships.push(m);
    if (p.kind === "personal") c.livePersonal = m; else c.live = m;
    if (p.kind === "package") c.bought++;
    return m;
  };

  const choosePack = (c: Client) =>
    pack(c.bought === 0
      ? weighted([["4 тренировки", 22], ["8 тренировок", 38], ["12 тренировок", 32], ["24 тренировки", 8]])
      : weighted([["4 тренировки", 6], ["8 тренировок", 27], ["12 тренировок", 38], ["24 тренировки", 22], ["48 тренировок", 7]]));

  const start = (m: Membership, d: number) => { if (m.started === null) { m.started = d; m.ends = d + m.pack.days; } };

  const book = (c: Client, e: Entry, d: number, forced?: string) => {
    const m = e.kind === "personal" ? c.livePersonal : c.live;
    const done = dayMs(e.day, e.end) < NOW;
    let status = forced ?? (done ? weighted([["attended", 87], ["cancelled", 9], ["no_show", 4]]) : "booked");
    if (!forced && done && NOW - dayMs(e.day, e.end) < 90 * 60_000) status = "booked"; // только что закончилось — ещё не отметили
    const lead = status === "cancelled" ? weighted([[int(20, 110), 1], [int(150, 1400), 4]]) : null;
    const bookedDay = Math.min(e.day, d) - weighted([[0, 2], [1, 4], [2, 3], [4, 1]]);
    const b: Booking = {
      id: uuid(), entry: e, client: c, status, by: c.userId && chance(0.74) ? "client" : "admin", charged: null, bal: null,
      bookedAt: past(bookedDay, bookedDay === e.day ? Math.max(420, e.start - int(90, 400)) : int(540, 1290)),
      cancelledAt: lead === null ? null : new Date(Math.min(dayMs(e.day, e.start - lead), NOW - 60_000)).toISOString(),
      reason: null, lead,
    };
    bookings.push(b);
    if (status !== "cancelled") e.booked++;
    if (m && (status === "attended" || (status === "no_show" && chance(0.7)))) {
      start(m, e.day);
      if (e.kind === "personal") m.personal!--; else m.visits!--;
      b.charged = m;
      b.bal = e.kind === "personal" ? "personal" : "visits";
    }
    if (status === "attended") c.lastVisit = day(e.day);
    return b;
  };

  const findEntry = (c: Client, d: number): Entry | null => {
    const si = chance(0.93) ? c.studio : pick([0, 1, 2]);
    const list = (byDay.get(`${si}:${d}`) ?? []).filter((e) => e.kind === "group" && !e.cancelled && e.booked < e.capacity! && ([0, 6].includes(weekday(d)) || (e.start >= c.pref[0] - 30 && e.start <= c.pref[1])));
    if (!list.length) return null;
    return weighted(list.map((e) => [e, e.workout!.pop * (c.favorite.includes(e.workout!) ? 2.4 : 1) * (e.start >= 1080 ? 1.3 : 1)] as const));
  };

  // Герои скриншотов: клиентка приложения и тренер
  const hero = newClient(0, -412, named("Анна", "Белова"));
  Object.assign(hero, { id: fixedId("hero"), userId: fixedId("hero-user"), photo: "clients/hero.webp", freq: 3, loyal: 1, pref: [480, 1260], vip: "hero", birthday: "1994-04-18", weight: 63, goal: "flexibility", referral: "referral" });
  const heroTrainer = newClient(0, -430, { ...trainers[0] });
  Object.assign(heroTrainer, { id: fixedId("hero-trainer"), userId: fixedId("hero-trainer-user"), photo: "clients/trainer.webp", left: true, vip: "trainer", birthday: "1992-09-05" });

  // Клиенты, пришедшие до начала истории
  STUDIOS.forEach((s, si) => { for (let i = 0; i < 82 * s.size; i++) newClient(si, -HISTORY - int(1, 60)); });
  const season = (d: number) => [1.35, 1.1, 1.15, 1.05, 0.95, 0.75, 0.7, 0.85, 1.4, 1.2, 1.1, 1.2][month(d) - 1];
  const pending: Client[] = clients.filter((c) => !c.vip);

  for (const c of pending) if (c.reg < -HISTORY) sell(c, choosePack(c), -HISTORY + int(0, 20), "new");
  sell(hero, pack("12 тренировок"), -410, "new");

  const renewOn = new Map<number, Client[]>();
  const plan = (d: number, c: Client) => renewOn.set(d, [...(renewOn.get(d) ?? []), c]);

  for (let d = -HISTORY; d <= 13; d++) {
    if (d <= 0) {
      STUDIOS.forEach((s, si) => {
        const mean = (1.7 + 1.7 * ((d + HISTORY) / HISTORY)) * s.size * season(d);
        let n = Math.floor(mean) + (chance(mean % 1) ? 1 : 0);
        if (chance(0.25)) n++;
        while (n--) {
          const c = newClient(si, d);
          const r = rnd();
          if (r < 0.68) { sell(c, PACKS[0], d, "trial"); c.trialAt = d; }
          else if (r < 0.78) sell(c, choosePack(c), d, "new");
          else if (r < 0.87) sell(c, pack("Разовое посещение"), d, "new");
        }
      });
      for (const c of renewOn.get(d) ?? []) {
        if (c.live && c.live.status === "active") continue;
        sell(c, choosePack(c), d, c.bought ? "renewal" : "new");
      }
    }
    for (const c of clients) {
      if (c.left || c.reg > d) continue;
      const m = c.live;
      if (m && m.status === "active") {
        const over = m.visits! <= 0 || (m.ends !== null && m.ends < d);
        if (over && d <= 0) {
          m.status = "expired"; m.endedAt = d; c.live = null;
          const trial = m.pack.kind !== "package";
          const p = trial ? 0.88 : c.loyal;
          if (c.vip || chance(p)) plan(d + (c.vip ? 0 : weighted([[0, 5], [1, 3], [3, 2], [7, 1], [21, 0.6]])), c); else c.left = true;
          continue;
        }
        if (over) continue;
        if (m.frozenUntil !== undefined && d <= m.frozenUntil) continue;
        if (m.pack.kind === "package" && m.started !== null && m.pack.freeze && !m.freezeUsed && chance(0.004) && d < 0) {
          const len = int(4, m.pack.freeze);
          Object.assign(m, { frozenAt: d, frozenUntil: d + len, freezeUsed: len });
          m.ends! += len;
          continue;
        }
        const planned = d > 0 ? Math.max(0.05, 0.85 - d * 0.1) : 1;
        const trialUrge = m.pack.kind === "trial" ? 0.7 : c.freq / 7;
        if (c.vip === "hero" && d > 0) continue;
        if (chance(trialUrge * planned * (0.75 + 0.25 * season(d)))) {
          if (d > 0 && bookings.length && m.visits! <= 0) continue;
          const e = findEntry(c, d);
          if (e) book(c, e, d);
        }
      }
      // Персональные: покупают постоянные
      if (d <= 0 && !c.livePersonal && c.bought >= 1 && c.live && chance(0.0011) && !c.vip) sell(c, pack(chance(0.7) ? "5 персональных" : "10 персональных"), d, "upsell");
      const pm = c.livePersonal;
      if (pm && pm.status === "active") {
        if (pm.personal! <= 0 || (pm.ends !== null && pm.ends < d)) {
          if (d <= 0) { pm.status = "expired"; pm.endedAt = d; c.livePersonal = null; if (chance(0.3)) sell(c, pack("5 персональных"), d, "renewal"); }
        } else if (chance(0.24) && (d <= 0 || pm.personal! > 0) && d <= 5) {
          const slot = pick([9, 12, 13, 14, 15, 16]) * 60;
          const t = pick(STUDIOS[c.studio].trainers);
          const taken = (byDay.get(`${c.studio}:${d}`) ?? []).some((e) => e.start === slot && e.kind !== "group");
          if (!taken) {
            const e: Entry = { id: uuid(), studio: c.studio, day: d, start: slot, end: slot + 60, workout: null, kind: "personal", trainer: t, capacity: null, booked: 0 };
            add(e);
            book(c, e, d);
          }
        }
      }
    }
  }

  // Клиентка со скриншотов: действующий «12 тренировок», 7 осталось, три записи впереди
  {
    if (hero.live && hero.live.pack.name !== "12 тренировок" && hero.live.status === "active") { hero.live.status = "expired"; hero.live.endedAt = 0; hero.live = null; }
    if (!hero.live) sell(hero, pack("12 тренировок"), -14, "renewal");
    const m = hero.live!;
    m.visits = 7; m.sold = Math.max(m.sold, -20); m.started = Math.max(m.started ?? -13, -18); m.ends = m.started + 50; m.status = "active"; m.frozenUntil = undefined; m.freezeUsed = 0;
    const s = sales.find((x) => x.id === m.saleId)!;
    s.day = m.sold = Math.min(m.sold, m.started); s.at = past(s.day, 700);
    for (const [d, name] of [[1, "Аэростретчинг"], [3, "Растяжка"], [5, "Шпагаты"]] as const) {
      const near = [d, d + 1, d - 1].flatMap((x) => (byDay.get(`0:${x}`) ?? []).filter((e) => e.kind === "group" && !e.cancelled && e.day > 0));
      const e = near.find((x) => x.workout!.name === name && !bookings.some((b) => b.client === hero && b.entry.id === x.id)) ?? near.find((x) => !bookings.some((b) => b.client === hero && b.entry.id === x.id))!;
      if (e.booked >= e.capacity!) e.booked--, bookings.splice(bookings.findIndex((b) => b.entry === e && b.status === "booked"), 1);
      book(hero, e, 0, "booked").by = "client";
    }
    const de: Entry = { id: fixedId("hero-diagnostic"), studio: 0, day: 6, start: 15 * 60, end: 15 * 60 + 40, workout: null, kind: "diagnostic", trainer: 0, capacity: null, booked: 0 };
    add(de);
    book(hero, de, 0, "booked").by = "admin";
  }

  // Прочее в расписании: планёрки, съёмка
  for (let d = -HISTORY; d <= AHEAD; d++) if (weekday(d) === 1) STUDIOS.forEach((s, si) => {
    if ((d + si * 7) % 2 === 0) add({ id: uuid(), studio: si, day: d, start: 15 * 60, end: 16 * 60, workout: null, kind: "other", title: pick(["Планёрка команды", "Мастер-класс для тренеров", "Съёмка для соцсетей"]), rate: 1500, trainer: s.trainers[0], capacity: null, booked: 0 });
  });

  // Продления впрок и возвраты
  for (const c of clients) if (c.live?.pack.kind === "package" && !c.vip && c.live.started !== null && c.live.visits! <= 2 && chance(0.25)) {
    const cur = c.live; const m = sell(c, pack("12 тренировок"), -int(0, 2), "renewal"); m.status = "pending"; c.live = cur;
  }
  const refunds: Record<string, unknown>[] = [];
  for (const s of sales) if (s.pack.kind === "package" && s.day < -2 && chance(0.008)) {
    const m = memberships.find((x) => x.saleId === s.id)!;
    if (m.client.vip) continue;
    const paid = s.payments.length ? s.payments.filter((p) => p.paid !== null).reduce((a, p) => a + p.amount, 0) : s.total;
    const amount = Math.round((paid * (0.35 + rnd() * 0.5)) / 100) * 100;
    m.status = "refunded"; if (m.client.live === m) m.client.live = null;
    s.payments.forEach((p) => { if (p.paid === null) p.refunded = true; });
    refunds.push({ id: uuid(), studio_id: STUDIOS[s.studio].id, sale_id: s.id, amount, reason: pick(["Переезд в другой город", "Медицинские показания", "Изменился график работы"]), method: "card", refunded_by: s.seller.userId, refunded_by_name: s.seller.full, refunded_at: past(Math.min(-1, s.day + int(3, 20)), 800), created_at: past(Math.min(-1, s.day + int(3, 20)), 800) });
  }

  // Аватарки — сначала тем, кого видно чаще: действующие, с записями на ближайшие дни
  const near = new Map<Client, number>();
  for (const b of bookings) if (b.entry.day >= -2) near.set(b.client, (near.get(b.client) ?? 0) + (b.entry.day >= 0 ? 3 : 1));
  const visible = [...near].sort((a, b) => b[1] - a[1]).map(([c]) => c).filter((c) => !c.vip);
  visible.filter((c) => c.female).slice(0, 57).forEach((c, i) => { c.photo = `clients/w${i + 2}.webp`; c.userId ??= uuid(); });
  visible.filter((c) => !c.female).slice(0, 13).forEach((c, i) => { c.photo = `clients/m${i + 1}.webp`; c.userId ??= uuid(); });

  write(put, { trainers, admins, masseur, owner, clients, sales, memberships, bookings, entries, refunds });
  return { trainers, admins, clients, entries, bookings, sales, memberships, hero, heroTrainer, owner };
}

export const photoUrl = (bucket: string, path: string) => `/storage/v1/object/public/${bucket}/${path}`;
const PUBLIC = "/storage/v1/object/public";

function write(put: Put, w: Omit<World, "hero" | "heroTrainer"> & { masseur: Staff; refunds: Record<string, unknown>[] }) {
  put("studios", STUDIOS.map((s, i) => ({
    id: s.id, name: s.name, slug: s.slug, format: "packages", brand_color: s.color, logo_url: "logo.svg", photo_url: `${s.slug}.webp`,
    address: s.address, city: "Москва", ownership: i === 2 ? "franchise" : "own", booking_closed: false, translations: {}, brand_id: fixedId("brand"),
    created_at: at(-HISTORY - 200 + i * 60, 600), google_maps_url: "https://www.google.com/maps/search/?api=1&query=Moscow", yandex_maps_url: "https://yandex.ru/maps/213/moscow/",
  })));
  const all = [...w.trainers, ...w.admins, w.masseur];
  put("trainers", all.map((t) => {
    const n = TRAINER_NAMES.findIndex((x) => x[1] === t.last && x[0] === t.first);
    const rated = t.role === "trainer" || t.role === "masseur";
    const count = rated ? int(38, 164) : 0;
    const avg = rated ? 4.7 + rnd() * 0.29 : null;
    return {
      id: t.id, full_name: `${t.first} ${t.last}`, photo_url: t.photo, gender: t.female ? "female" : "male", role: t.role,
      specialization: n >= 0 ? TRAINER_NAMES[n][3] : t.role === "masseur" ? "Классический и расслабляющий массаж" : null,
      bio: n >= 0 ? TRAINER_NAMES[n][4] : t.role === "masseur" ? "Помогает восстановиться после тренировок и рабочих недель." : null,
      telegram: `nova_demo_${t.photo.slice(1, -5)}`, rating_base_count: count, rating_base_avg: avg && +avg.toFixed(2), rating_count: count, rating_avg: avg && +avg.toFixed(2),
      translations: {}, created_at: at(-HISTORY - 100, 600),
    };
  }));
  put("trainer_studios", all.flatMap((t) => t.studios.map((studio_id) => ({ trainer_id: t.id, studio_id }))));
  put("trainer_bank_details", all.map((t, i) => ({ trainer_id: t.id, bank: ["bog", "tbc", "credo"][i % 3], account_number: `40817 810 0 0000 000${1204 + i * 37}`, account_holder: `${t.last} ${t.first}` })));
  put("trainer_pay_rates", all.map((t, i) => {
    const admin = t.role.includes("admin");
    return {
      trainer_id: t.id, admin_shift_enabled: admin, admin_shift_rate: admin ? (t.role === "admin" ? 3200 : 4000) : 0, group_training_enabled: t.role === "trainer",
      group_training_rate: t.role === "trainer" ? pick([1400, 1500, 1700, 1800]) : 0, personal_training_enabled: t.role === "trainer", personal_training_rate: t.role === "trainer" ? pick([1900, 2100, 2300]) : 0,
      pay_format: "classic", updated_at: at(-90, 700),
    };
  }));
  put("workouts", WORKOUTS.map((x) => ({ id: x.id, studio_id: STUDIOS[0].id, name: x.name, description: x.desc, photo_url: x.photo, capacity: x.capacity, met_value: x.met, type: x.type, color: x.color, translations: {} })));
  put("memberships", PACKS.map((p, i) => ({
    id: p.id, studio_id: STUDIOS[0].id, name: p.name, kind: p.kind, visits_count: p.visits, personal_count: p.personal, diagnostics_count: p.diag, duration_days: p.days, price: p.price,
    max_payments: p.pay, installment_enabled: p.pay > 1, auto_renew: false, is_active: p.active, full_price: p.full ?? null, savings_amount: p.full ? p.full - p.price : null, price_per_class: p.perClass ?? null,
    tag_text: p.tag ?? null, tag_style: p.style ?? "soft", gift_text: p.gift ?? null, description: p.desc, benefits: p.benefits, freeze_days_allowed: p.freeze, sort_order: i, for_couple: false, translations: {},
  })));
  put("promo_codes", STUDIOS.flatMap((s) => PROMO.map((p) => ({
    id: uuid(), studio_id: s.id, name: p.name, code: p.code, discount_type: p.type, discount_value: p.value, usage_limit: 300,
    usage_count: w.sales.filter((x) => x.promo === p.code && STUDIOS[x.studio] === s).length, is_active: p.code !== "ВЕСНА1000", expires_at: p.code === "ВЕСНА1000" ? day(-150) : day(120), created_at: at(-300, 700),
  }))));

  const devices: Record<string, unknown>[] = [], activity: Record<string, unknown>[] = [];
  const withApp = w.clients.filter((c) => c.userId);
  put("auth.users", withApp.map((c) => ({ id: c.userId, email: c.email, raw_user_meta_data: { first_name: c.first, locale: "ru" }, raw_app_meta_data: { provider: "email", providers: ["email"] }, created_at: at(c.reg, 900), email_confirmed_at: at(c.reg, 900), updated_at: at(c.reg, 900), last_sign_in_at: past(-int(0, 20), 700), is_anonymous: false })));
  const recent = new Set(w.bookings.filter((b) => b.entry.day > -30).map((b) => b.client));
  const seen = new Map<Client, string>();
  for (const c of withApp) {
    const active = recent.has(c);
    const last = active ? past(-weighted([[0, 5], [1, 3], [int(2, 6), 3]]), int(480, 1300)) : past(Math.min(0, c.reg + int(0, 90)), 900);
    seen.set(c, last);
    const ios = chance(0.66);
    devices.push({ id: uuid(), user_id: c.userId, device_id: uuid(), app_format: "packages", platform: ios ? "ios" : "android", os_name: ios ? "iOS" : "Android", os_version: ios ? pick(["18.6", "26.1", "26.2"]) : pick(["14", "15", "16"]), device_model: ios ? "iPhone" : pick(["Pixel 9", "SM-S931B", "23127PN0CG"]), browser: ios ? "Safari" : "Chrome", app_version: "2.4", standalone: chance(0.7), push_permission: "granted", push_subscribed: chance(0.72), locale: "ru", device_language: "ru-RU", timezone: "Europe/Moscow", screen: ios ? "393×852" : "412×915", dark_mode: chance(0.4), sessions_count: int(4, 120), first_seen_at: at(c.reg, 905), last_seen_at: last });
    if (active) for (let d = -29; d <= 0; d++) if (d >= c.reg && chance(0.35)) activity.push({ user_id: c.userId, day: day(d), app_format: "packages", sessions: int(1, 4), screens: { home: int(1, 4), schedule: int(1, 5), memberships: int(0, 2), profile: int(0, 2) }, first_at: past(d, 560), last_at: past(d, 1200) });
  }
  put("app_devices", devices);
  put("app_activity_days", activity);
  put("clients", w.clients.map((c) => ({
    id: c.id, studio_id: STUDIOS[c.studio].id, user_id: c.userId, full_name: `${c.last} ${c.first}`, first_name: c.first, last_name: c.last, phone: c.phone, email: c.email, birthday: c.birthday,
    gender: c.female ? "female" : "male", registration_date: day(c.reg), last_visit_date: c.lastVisit, photo_url: c.photo ? `${PUBLIC}/avatars/${c.photo}` : null, created_at: past(c.reg, int(560, 1200)), source: c.reg < -HISTORY ? "import" : "admin", app_last_seen_at: seen.get(c) ?? null,
  })));
  put("member_profiles", withApp.map((c) => ({
    user_id: c.userId, primary_goal: c.goal, desired_frequency: Math.round(c.freq), experience_level: weighted([["beginner", 5], ["occasional", 4], ["regular", 3], ["advanced", 1]]), current_weekly_activity: int(0, 3), health_flags: [weighted([["none", 7], ["back_joints", 2], ["recent_injury", 0.5]])],
    height_cm: int(158, 178), weight_kg: c.weight, gender: c.female ? "female" : "male", preferred_times: [c.pref[0] > 900 ? "evening" : "morning"], referral_source: c.referral, onboarding_completed_at: at(c.reg, 930), created_at: at(c.reg, 920), birth_date: c.birthday,
  })));

  put("schedule_entries", w.entries.map((e) => ({
    id: e.id, studio_id: STUDIOS[e.studio].id, workout_id: e.workout?.id ?? null, starts_at: at(e.day, e.start), ends_at: at(e.day, e.end), kind: e.kind, title: e.title ?? null, pay_rate: e.rate ?? null,
    capacity: e.capacity, booked_count: e.cancelled ? 0 : e.booked, waitlist_count: 0, cancelled_at: e.cancelled ? at(e.day, e.start - 180) : null, cancel_reason: e.cancelled ?? null, created_at: at(e.day - 21, 700),
  })));
  put("schedule_entry_trainers", w.entries.map((e) => ({ entry_id: e.id, trainer_id: w.trainers[e.trainer].id })));

  put("sales", w.sales.map((s) => ({
    id: s.id, studio_id: STUDIOS[s.studio].id, client_id: s.client.id, membership_id: s.pack.id, admin_id: s.seller.userId, admin_name: s.seller.full, seller_id: s.seller.id, trainer_id: s.trainer?.id ?? null, trainer_name: s.trainer?.full ?? null,
    sold_at: day(s.day), created_at: s.at, total_amount: s.total, list_price: s.list, discount_amount: s.discount, promo_code: s.promo, source: s.source, sale_kind: s.kind, payment_method: s.method,
    down_payment_amount: s.payments[0]?.amount ?? s.total, remaining_installments: s.payments.filter((p) => p.paid === null).length,
  })));
  put("sale_installments", w.sales.flatMap((s) => s.payments.map((p) => ({ id: uuid(), sale_id: s.id, due_date: day(p.due), amount: p.amount, paid: p.paid !== null, paid_at: p.paid === null ? null : day(p.paid), payment_method: p.paid === null ? null : s.method, refunded: !!p.refunded, created_at: s.at }))));
  put("refunds", w.refunds);
  put("client_memberships", w.memberships.map((m) => {
    const frozen = m.status === "active" && m.frozenUntil !== undefined && m.frozenUntil >= 0 && (m.frozenAt ?? 0) <= 0;
    return {
      id: m.id, studio_id: STUDIOS[m.studio].id, client_id: m.client.id, membership_id: m.pack.id, sale_id: m.saleId, source: "admin", started_at: m.started === null ? null : day(m.started), ends_at: m.ends === null ? null : day(m.ends),
      visits_left: m.visits === null ? null : Math.max(0, m.visits), personal_left: m.personal === null ? 0 : Math.max(0, m.personal), diagnostics_left: m.diag, status: frozen ? "frozen" : m.status, balance_kind: m.pack.kind === "personal" ? "personal" : "group",
      starts_on_first_visit: m.started === null, auto_renew: false, created_at: at(m.sold, 720), freeze_days_used: m.freezeUsed ?? 0, frozen_at: frozen ? day(m.frozenAt!) : null, frozen_until: frozen ? day(m.frozenUntil!) : null,
    };
  }));
  put("membership_freezes", w.memberships.filter((m) => m.frozenAt !== undefined).map((m) => ({ id: uuid(), client_membership_id: m.id, studio_id: STUDIOS[m.studio].id, started_at: day(m.frozenAt!), ends_at: day(m.frozenAt! + m.freezeUsed!), days: m.freezeUsed || 1, reason: pick(["Отпуск", "Болезнь", "Командировка"]), created_at: at(m.frozenAt!, 700) })));

  const attendedAt = (b: Booking) => (b.status === "attended" || b.status === "no_show" ? at(b.entry.day, b.entry.end) : null);
  const reasons = ["Не успеваю", "Заболела", "Перенесли встречу", "Другие планы"];
  put("schedule_bookings", w.bookings.map((b) => ({
    id: b.id, studio_id: STUDIOS[b.entry.studio].id, entry_id: b.entry.id, user_id: b.client.userId, client_id: b.client.id, status: b.status, created_at: b.bookedAt, booked_at: b.bookedAt,
    booked_by: b.by === "client" ? b.client.userId : w.admins[STUDIOS[b.entry.studio].admins[0]].userId, cancelled_at: b.cancelledAt, cancelled_lead_minutes: b.lead, cancel_reason: b.lead === null ? null : pick(reasons),
    cancelled_by_kind: b.cancelledAt ? (b.by === "client" ? "client" : "admin") : null, charged_membership_id: b.charged?.id ?? null, charged_balance: b.bal, no_show_excused: b.status === "no_show" ? !b.charged : null,
  })));
  put("bookings_log", w.bookings.map((b) => {
    const min = b.entry.end - b.entry.start;
    const met = b.entry.workout?.met ?? 3.5;
    return {
      id: uuid(), studio_id: STUDIOS[b.entry.studio].id, booking_id: b.id, entry_id: b.entry.id, user_id: b.client.userId, client_id: b.client.id, client_first_name: b.client.first, client_last_name: b.client.last, client_full_name: b.client.full,
      client_phone: b.client.phone, client_email: b.client.email, workout_id: b.entry.workout?.id ?? null, workout_name: b.entry.workout?.name ?? (b.entry.kind === "diagnostic" ? "Диагностика тела" : "Персональная тренировка"), workout_type: b.entry.workout?.type ?? null,
      starts_at: at(b.entry.day, b.entry.start), ends_at: at(b.entry.day, b.entry.end), status: b.status, booked_at: b.bookedAt, cancelled_at: b.cancelledAt, completed_at: attendedAt(b), updated_at: attendedAt(b) ?? b.bookedAt,
      met_value: met, weight_at_time: b.client.weight, duration_min: min, calories: b.status === "attended" ? Math.round((met * b.client.weight * min) / 60 * 1.25) : null, cancelled_lead_minutes: b.lead, cancelled_by_kind: b.cancelledAt ? (b.by === "client" ? "client" : "admin") : null,
      no_show_excused: b.status === "no_show" ? !b.charged : null,
    };
  }));
}
void offsetOf;
