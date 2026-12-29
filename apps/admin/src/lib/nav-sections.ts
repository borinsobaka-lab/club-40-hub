/**
 * Разделы рейки (components/app-rail.tsx), меню клуба и меню раздела
 * «Мобильное приложение» — отдельно от компонентов: их читают рейка, боковое
 * меню, guard роутов и форма «Доступов».
 */
// Те же Solar-иконки, что у пунктов меню: Outline, у активного раздела BoldDuotone.
import {
  Bag3,
  Book,
  Book2,
  BellBing,
  BillList,
  Case,
  Bolt,
  Buildings2,
  CalendarMinimalistic,
  Card,
  Chart2,
  ChartSquare,
  City,
  ChatRoundDots,
  ChatRoundLine,
  ClipboardCheck,
  ClipboardList,
  ClipboardRemove,
  Crown,
  CupStar,
  DocumentText,
  DownloadMinimalistic,
  Dumbbell,
  Flag,
  GraphNewUp,
  GraphUp,
  HandHeart,
  HandShake,
  HandStars,
  History,
  HomeSmile,
  Microphone,
  Notebook,
  MoneyBag,
  PieChart2,
  Settings,
  ShieldUser,
  Smartphone,
  Soundwave,
  SquareAcademicCap,
  StarsMinimalistic,
  Structure,
  TagPrice,
  Target,
  TicketSale,
  UploadMinimalistic,
  UserId,
  UsersGroupRounded,
  WalletMoney,
  Widget3,
  Widget5,
  type NavIcon,
} from "@/components/nav-icons";
import {
  canOpenClubSection,
  canOpenRail,
  sectionStudioIds,
  type AdminAccess,
  type ClubSectionKey,
  type DashboardSectionKey,
} from "@/lib/admin-access";
import type { AccessRight } from "@/lib/access/logic";
import { anVisible } from "@/lib/analytics/types";
import { DASHBOARD_TITLES } from "@/lib/dashboard-stats";
import { BOARDS, boardOfUrl, canOpenBoard } from "@/lib/manager/boards";

export type RailSectionKey =
  | "dashboard"
  | "analytics"
  | "crm"
  | "massage"
  | "audio"
  | "club"
  | "app"
  | "kb"
  | "academy"
  | "manage";

export type RailSection = {
  key: RailSectionKey;
  /**
   * Подпись в рейке. В строку помещается слово до ~7 букв; длинное
   * переносится по мягкому дефису (\u00AD) на вторую строку.
   */
  title: string;
  /** Полное название — подсказка при наведении и для скринридера. */
  fullTitle?: string;
  url?: string;
  icon: NavIcon;
  /** Страницы раздела, кроме самого url (у раздела со своим меню). */
  paths?: string[];
  /**
   * Скрыт из рейки (решение владельца 2026-11-09: «База знаний»,
   * «Академия», «Аналитика»). Страницы раздела по прямой ссылке открываются
   * по-прежнему, права не меняются.
   */
  hidden?: boolean;
};

export type NavItem = {
  title: string;
  url: string;
  icon: NavIcon;
  /** Подсвечивать только на самом url, не на вложенных страницах. */
  exact?: boolean;
  /** Другие страницы пункта: на них он тоже подсвечен («Сотрудники» → вкладки). */
  paths?: string[];
  /** Сотрудник раздела («Настя», «Лиза»): его аватарка вместо иконки. */
  person?: { name: string; avatar: string | null };
  /** Счётчик справа (новые предложения в «Скриптах LS», не отработанная обратная связь). */
  badge?: number;
};
export type ClubNavItem = NavItem & {
  /** Ключ раздела в правах сотрудника («Доступы», lib/admin-access.ts). */
  section: ClubSectionKey;
  /** Полное название, если в меню сокращено (форма «Доступов»). */
  fullTitle?: string;
};
export type NavGroup<T extends NavItem = NavItem> = { key: string; label: string; items: T[] };

/** «Заявки» клиентов — на пункте и на «Клубе» в рейке горит счётчик. */
export const REQUESTS_URL = "/requests";

/**
 * Меню клуба (раздел рейки «Клуб»). Каждый пункт — раздел, который
 * открывается сотруднику отдельно в каждой студии («Доступы»).
 */
export const CLUB_GROUPS: NavGroup<ClubNavItem>[] = [
  {
    key: "workspace",
    label: "Главное",
    items: [
      { title: "Расписание", url: "/schedule", icon: CalendarMinimalistic, section: "schedule" },
      { title: "Клиенты", url: "/clients", icon: UsersGroupRounded, section: "clients" },
      // Продажи абонементов, возвраты и сбор денег по рассрочкам.
      {
        title: "Абонементы",
        url: "/client-memberships",
        icon: Card,
        section: "client-memberships",
      },
    ],
  },
  {
    key: "stats",
    label: "Статистика",
    items: [
      { title: "Прочие продажи", url: "/other-sales", icon: Bag3, section: "other-sales" },
      { title: "История записей", url: "/bookings-log", icon: History, section: "bookings-log" },
    ],
  },
  {
    key: "finance",
    label: "Финансы",
    items: [{ title: "Касса", url: "/cash", icon: WalletMoney, section: "cash" }],
  },
  {
    key: "feedback",
    label: "Обратная связь",
    items: [
      { title: "Обратная связь", url: "/feedback", icon: ChatRoundDots, section: "feedback" },
      // Заявки из приложения: персональные и диагностика (2026-10-15).
      // Счётчик неотработанных — useOpenRequestsCount.
      { title: "Заявки", url: REQUESTS_URL, icon: ClipboardList, section: "requests" },
      { title: "NPS-опросы", url: "/nps", icon: ChartSquare, section: "nps" },
    ],
  },
  {
    key: "studio",
    label: "Клуб",
    items: [
      { title: "Тренировки", url: "/workouts", icon: Dumbbell, section: "workouts" },
      { title: "Номенклатуры", url: "/packages", icon: TagPrice, section: "memberships" },
      { title: "Промокоды", url: "/promocodes", icon: TicketSale, section: "promocodes" },
    ],
  },
];

/** «Руководителю» — первая страница дашборда: на неё ведёт «Дашборд» в рейке. */
export const DASHBOARD_CONTROL_URL = "/dashboard/control";

/**
 * Меню раздела «Дашборд»: подразделы показателей. Как и сам дашборд, они
 * над клубами — на каждой странице клубы сотрудника, где открыт этот
 * подраздел (решение владельца 2026-12-29: доступ — к каждому отдельно,
 * `section`). Без `section` — раздел сотрудника со своим сетевым правом.
 */
export const DASHBOARD_ITEMS: (NavItem & { section?: DashboardSectionKey })[] = [
  // Сводка руководителя (2026-11-10, lib/dashboard-control.ts) — первой:
  // с неё начинается дашборд (решение владельца 2026-12-16).
  {
    title: DASHBOARD_TITLES.control,
    url: DASHBOARD_CONTROL_URL,
    icon: Crown,
    section: "dashboard-control",
  },
  // Цели и премия руководителя (2026-12-28) и старшего тренера
  // (2026-12-29) — по правам manager.* и coach.*. В меню вместо иконки —
  // аватарка сотрудника (AppSidebar), иконка — пока он не выбран.
  { title: BOARDS.manager.title, url: BOARDS.manager.url, icon: Flag },
  { title: BOARDS.coach.title, url: BOARDS.coach.url, icon: SquareAcademicCap },
  {
    title: DASHBOARD_TITLES.overview,
    url: "/dashboard",
    icon: PieChart2,
    exact: true,
    section: "dashboard-overview",
  },
  {
    title: DASHBOARD_TITLES.sales,
    url: "/dashboard/sales",
    icon: GraphUp,
    section: "dashboard-sales",
  },
  {
    title: DASHBOARD_TITLES.clients,
    url: "/dashboard/clients",
    icon: UsersGroupRounded,
    section: "dashboard-clients",
  },
  {
    title: DASHBOARD_TITLES.classes,
    url: "/dashboard/classes",
    icon: Dumbbell,
    section: "dashboard-classes",
  },
  {
    title: DASHBOARD_TITLES.marketing,
    url: "/dashboard/marketing",
    icon: Target,
    section: "dashboard-marketing",
  },
];

/**
 * «Аналитика сети» (2026-10-26, ANALYTICS.md) — отчёты для клубов сети,
 * которые ведут учёт в своих системах (1С, FitBase, АДИС, Мобифитнес…), а не
 * в нашей CRM: то, что Lady Stretch показывала партнёрам в своём портале
 * аналитики. С нашими клубами не связана — у них «Дашборд». Отчёты видят
 * права «Аналитика сети: все клубы» и «свои города» (партнёр), блок «Данные»
 * (загрузка выгрузок и справочники) — «загрузка и справочники».
 */
export const ANALYTICS_URL = "/analytics";
export const ANALYTICS_ITEMS: NavItem[] = [
  { title: "Мой город", url: ANALYTICS_URL, icon: City, exact: true },
  { title: "Выручка", url: "/analytics/revenue", icon: GraphNewUp },
  { title: "Продажи абонементов", url: "/analytics/sales", icon: Card },
  { title: "Занятия", url: "/analytics/classes", icon: Dumbbell },
  { title: "Воронка пробных", url: "/analytics/trials", icon: Target },
  { title: "Нулевая номенклатура", url: "/analytics/zero", icon: TagPrice },
  { title: "Рейтинг", url: "/analytics/rating", icon: CupStar },
];
/** Блок «Данные»: загрузка выгрузок и справочники (право analytics.manage). */
export const ANALYTICS_DATA_ITEMS: NavItem[] = [
  { title: "Загрузка данных", url: "/analytics/upload", icon: UploadMinimalistic },
  { title: "Студии", url: "/analytics/studios", icon: Buildings2 },
  { title: "Номенклатура", url: "/analytics/nomenclature", icon: TagPrice },
  { title: "Точка 0", url: "/analytics/targets", icon: Flag },
  { title: "Доступ партнёров", url: "/analytics/partners", icon: HandShake },
];
const ANALYTICS_PATHS = [...ANALYTICS_ITEMS, ...ANALYTICS_DATA_ITEMS].map((i) => i.url);

/**
 * CRM (решение владельца 2026-11-17, CRM.md) — своя вместо amoCRM: воронки
 * общие на сеть, сделки — клубов сотрудника и без клуба. Раздел — по праву
 * «CRM: сделки» (crm.view) или «CRM: настройка» (crm.manage — «Настройки»).
 * Второй блок меню — «Скрипты LS» (решение владельца 2026-12-28: раньше — свой
 * раздел рейки) со своим правом: у кого открыты только скрипты, «CRM» в рейке
 * ведёт сразу на них.
 */
export const CRM_URL = "/crm";
export const CRM_SETTINGS_URL = "/crm/settings";
export const CRM_TASKS_URL = "/crm/tasks";
export const CRM_INBOX_URL = "/crm/inbox";
export const CRM_ITEMS: NavItem[] = [
  { title: "Сделки", url: CRM_URL, icon: Case, exact: true },
  { title: "Диалоги", url: CRM_INBOX_URL, icon: ChatRoundLine },
  { title: "Задачи", url: CRM_TASKS_URL, icon: ClipboardCheck },
  { title: "Отчёт", url: "/crm/reports", icon: ChartSquare },
  { title: "Настройки", url: CRM_SETTINGS_URL, icon: Settings },
];

/**
 * «Массаж» (решение владельца 2026-12-28, MASSAGE.md) — студия массажа NEBA:
 * записи, расписание, клиенты и деньги; сайт записи booking.neba.space
 * работает с той же базой. Права — «Массаж: записи и расписание»
 * (massage.view), «Массаж: финансы и настройка» (massage.manage) и «Массаж:
 * свои сеансы» (massage.own — массажисту: «Записи», «Расписание», «Отзывы»).
 */
export const MASSAGE_URL = "/massage";
export const MASSAGE_WORK_ITEMS: NavItem[] = [
  { title: "Записи", url: MASSAGE_URL, icon: ClipboardList, exact: true },
  { title: "Расписание", url: "/massage/schedule", icon: CalendarMinimalistic },
  { title: "Клиенты", url: "/massage/clients", icon: UsersGroupRounded },
  { title: "Абонементы", url: "/massage/memberships", icon: Card },
];
export const MASSAGE_SETUP_ITEMS: NavItem[] = [
  { title: "Финансы", url: "/massage/finance", icon: WalletMoney },
  { title: "Массажисты", url: "/massage/specialists", icon: UserId },
  { title: "Услуги", url: "/massage/services", icon: TagPrice },
  { title: "Отзывы", url: "/massage/reviews", icon: StarsMinimalistic },
  { title: "Настройки", url: "/massage/settings", icon: Settings },
];
export const MASSAGE_ITEMS: NavItem[] = [...MASSAGE_WORK_ITEMS, ...MASSAGE_SETUP_ITEMS];

/**
 * «Аудиоаналитика» (решение владельца 2026-12-28, AUDIO_ANALYTICS.md) — записи
 * смен на ресепшене и их разбор; раньше отдельный сервис. Общая для клубов:
 * клуб — фильтр. У каждого подраздела своё право (решение владельца
 * 2026-12-29); чьи смены видно — audio.view, разбор и удаление — audio.manage.
 */
export const AUDIO_URL = "/audio";
export const AUDIO_SHIFTS_URL = "/audio/shifts";
export const AUDIO_AGREEMENTS_URL = "/audio/agreements";
export const AUDIO_ABOUT_URL = "/audio/about";
export const AUDIO_WORK_ITEMS: NavItem[] = [
  { title: "Дашборд", url: AUDIO_URL, icon: GraphUp, exact: true },
  { title: "Смены", url: AUDIO_SHIFTS_URL, icon: Microphone },
  { title: "Договорённости", url: AUDIO_AGREEMENTS_URL, icon: HandShake },
  // Инструкция для администраторов — всем, кому открыт раздел.
  { title: "О приложении", url: AUDIO_ABOUT_URL, icon: Notebook },
];
export const AUDIO_SETUP_ITEMS: NavItem[] = [
  { title: "Скрипт для ИИ", url: "/audio/script", icon: DocumentText },
  { title: "Метрики", url: "/audio/metrics", icon: Target },
  { title: "Приложение", url: "/audio/app", icon: DownloadMinimalistic },
  { title: "Настройки", url: "/audio/settings", icon: Settings },
];
const AUDIO_PAGE_RIGHT: Record<string, AccessRight> = {
  [AUDIO_URL]: "audio.dashboard",
  [AUDIO_SHIFTS_URL]: "audio.shifts",
  [AUDIO_AGREEMENTS_URL]: "audio.agreements",
  "/audio/script": "audio.script",
  "/audio/metrics": "audio.metrics",
  "/audio/app": "audio.app",
  "/audio/settings": "audio.settings",
};
export const AUDIO_ITEMS: NavItem[] = [...AUDIO_WORK_ITEMS, ...AUDIO_SETUP_ITEMS];

/**
 * Меню раздела «Мобильное приложение»: приложение общее для всех студий,
 * поэтому раздел — в рейке, а не в меню клуба. Боковое меню показывает эти
 * пункты вместо пунктов клуба.
 */
export const MOBILE_APP_ITEMS: NavItem[] = [
  { title: "Новости", url: "/news", icon: DocumentText },
  { title: "Услуги", url: "/services", icon: StarsMinimalistic },
  { title: "Пуш-уведомления", url: "/push", icon: BellBing },
  { title: "Триггеры", url: "/push-triggers", icon: Bolt },
  // Ссылки кнопок главного экрана и срок отмены записи (club_settings).
  { title: "Контакты и правила", url: "/club-settings", icon: ClipboardCheck },
  // История бренда в приложении пакетных клубов: фото, цифры, Instagram.
  { title: "О нас", url: "/app-about", icon: HandHeart },
  // Установка приложения: иконка и подпись под значком (PWA).
  { title: "Настройки", url: "/app-settings", icon: Settings },
];

/**
 * «Сотрудники» (решение владельца 2026-10-13: раньше — свой раздел рейки) —
 * пункт блока «Клуб» в меню клуба; страницы раздела переключаются вкладками
 * над содержимым (components/staff-tabs.tsx), `tab` — подпись вкладки.
 * Справочник общий для всех клубов: при смене клуба в шапке он тот же. Право —
 * по-прежнему раздел рейки «Сотрудники» в «Доступах» (staff, RLS
 * has_admin_section), а не раздел клуба по студиям.
 */
export const STAFF_ITEMS: (NavItem & { tab: string })[] = [
  { title: "Сотрудники", tab: "Сотрудники", url: "/trainers", icon: UserId },
  { title: "Зарплаты", tab: "Зарплаты", url: "/payroll", icon: WalletMoney },
  {
    title: "График администраторов",
    tab: "График",
    url: "/admin-shifts",
    icon: CalendarMinimalistic,
  },
  { title: "Зарплатные ставки", tab: "Ставки", url: "/pay-rates", icon: MoneyBag },
];

/** Блок меню клуба, где стоит «Сотрудники». */
export const STAFF_CLUB_GROUP = "studio";

/** Пункт «Сотрудники» в меню клуба: подсвечен на всех страницах раздела. */
export const STAFF_NAV_ITEM: NavItem = {
  title: "Сотрудники",
  url: STAFF_ITEMS[0].url,
  icon: UserId,
  paths: STAFF_ITEMS.slice(1).map((i) => i.url),
};

/**
 * «Скрипты LS» — блок «Скрипты» в меню CRM (разделы скриптов в базе, поэтому
 * его собирает AppSidebar). Все скрипты; разделы — /scripts/<id>, настройки —
 * /scripts/settings. Право — прежнее, «Скрипты LS» (RAIL_ACCESS_KEYS), не crm.*.
 */
export const SCRIPTS_URL = "/scripts";
export const SCRIPTS_SETTINGS_URL = "/scripts/settings";

/**
 * Базы знаний (db/migrations/2026-10-24_knowledge_base.sql): раздел рейки
 * «База знаний» один на все базы (решение владельца 2026-10-25), базы
 * переключаются вкладками в шапке (components/kb/kb-header.tsx), меню —
 * дерево открытой базы (AppSidebar). /kb — переход в последнюю открытую
 * базу, /kb/<база>/… — база. Заводят базы и меняют их порядок в
 * «Управлении» → «Знания» (KB_BASES_URL).
 */
export const KB_URL = "/kb";
export const KB_BASES_URL = "/kb-bases";

/** База знаний страницы (/kb/<id>/…); null — не страница базы. */
export function kbBaseIdOf(pathname: string): string | null {
  const m = /^\/kb\/([0-9a-f-]{36})(?:\/|$)/.exec(pathname);
  return m ? m[1] : null;
}

/**
 * «Академия» (решение владельца 2026-10-25) — курсы, тесты и проверка
 * тренером, отдельный раздел рейки со своим меню и настройками (не часть
 * базы знаний). Пункт меню открыт по праву: any — всем, у кого раздел виден
 * (назначен курс или есть права), team — создателям и проверяющим, create —
 * «Создаёт курсы», review — «Проверяет ответы»; владельцу — всё.
 */
export const ACADEMY_URL = "/academy";
export type AcademyNeed = "any" | "team" | "create" | "review";
export const ACADEMY_ITEMS: (NavItem & { need: AcademyNeed })[] = [
  {
    title: "Мои курсы",
    url: ACADEMY_URL,
    icon: SquareAcademicCap,
    exact: true,
    paths: ["/academy/my", "/academy/attempts"],
    need: "any",
  },
  { title: "Курсы", url: "/academy/courses", icon: Book2, need: "team" },
  { title: "Проверка", url: "/academy/review", icon: ClipboardCheck, need: "review" },
  { title: "Отчёт", url: "/academy/report", icon: ChartSquare, need: "team" },
  { title: "Настройки", url: "/academy/settings", icon: Settings, need: "create" },
];

/** Какое право нужно странице «Академии». */
export function academyNeed(pathname: string): AcademyNeed {
  const item = ACADEMY_ITEMS.filter((i) => i.url !== ACADEMY_URL).find(
    (i) => pathname === i.url || pathname.startsWith(`${i.url}/`),
  );
  return item?.need ?? "any";
}

/** Есть ли у сотрудника нужное право в «Академии». */
export function hasAcademyRight(access: AdminAccess, need: AcademyNeed): boolean {
  const a = access.academy;
  if (!a) return false;
  if (a.is_admin) return true;
  if (need === "create") return a.can_create;
  if (need === "review") return a.can_review;
  if (need === "team") return a.can_create || a.can_review;
  return a.can_create || a.can_review || a.my_courses > 0;
}

/** Раздел без url — заготовка: виден в рейке, но не нажимается. */
export const SECTIONS: RailSection[] = [
  // Над студиями: своё меню — подразделы дашборда.
  {
    key: "dashboard",
    title: "Дашборд",
    url: DASHBOARD_CONTROL_URL,
    icon: Widget5,
    paths: DASHBOARD_ITEMS.map((i) => i.url),
  },
  // Вход в клуб — первая страница его меню; закрытую в активной студии
  // AccessGate сменит на первую доступную. «Сотрудники» — тоже в меню клуба.
  { key: "club", title: "Клуб", url: CLUB_GROUPS[0].items[0].url, icon: HomeSmile },
  // Своя CRM: воронки и сделки (CRM.md).
  {
    key: "crm",
    title: "CRM",
    fullTitle: "CRM — воронки, сделки и скрипты",
    url: CRM_URL,
    icon: Case,
    paths: [...CRM_ITEMS.slice(1).map((i) => i.url), SCRIPTS_URL],
  },
  // Студия массажа: своё расписание, клиенты и деньги (MASSAGE.md).
  {
    key: "massage",
    title: "Массаж",
    url: MASSAGE_URL,
    icon: HandStars,
    paths: MASSAGE_ITEMS.slice(1).map((i) => i.url),
  },
  // Записи смен на ресепшене и их разбор (AUDIO_ANALYTICS.md).
  {
    key: "audio",
    title: "Аудио\u00ADаналитика",
    fullTitle: "Аудиоаналитика — разбор разговоров на ресепшене",
    url: AUDIO_URL,
    icon: Soundwave,
    paths: AUDIO_ITEMS.slice(1).map((i) => i.url),
  },
  {
    key: "app",
    title: "Прило\u00ADжение",
    fullTitle: "Мобильное приложение",
    url: MOBILE_APP_ITEMS[0].url,
    icon: Smartphone,
    paths: MOBILE_APP_ITEMS.map((i) => i.url),
  },
  // Все базы знаний сотрудника — одним разделом; меню — дерево открытой базы.
  { key: "kb", title: "База знаний", url: KB_URL, icon: Book },
  {
    key: "academy",
    title: "Акаде\u00ADмия",
    fullTitle: "Академия — курсы и тесты",
    url: ACADEMY_URL,
    icon: SquareAcademicCap,
    paths: ACADEMY_ITEMS.slice(1).map((i) => i.url),
    hidden: true,
  },
  // Аналитика клубов сети на своих учётных системах (бывший портал
  // аналитики Lady Stretch) — в конце рейки (решение владельца 2026-10-26).
  {
    key: "analytics",
    title: "Анали\u00ADтика",
    fullTitle: "Аналитика сети — клубы на 1С, FitBase и других системах",
    url: ANALYTICS_URL,
    icon: Chart2,
    paths: ANALYTICS_PATHS.slice(1),
    hidden: true,
  },
];

/**
 * «Управление» внизу рейки (решение владельца 2026-10-25: вместо трёх
 * разделов «Знания», «Доступы», «Клубы») — настройки над студиями; их
 * блоки — в меню раздела. Пункт открыт по сетевому праву (canOpenManagePath):
 * «Знания» — администратору баз знаний, «Пользователи и роли» (2026-10-25,
 * ACCESS.md) — тем, кто управляет людьми, ролями или структурой.
 */
export const ACCESS_URL = "/access";
export const ACCESS_ITEMS: NavItem[] = [
  {
    title: "Пользователи",
    url: ACCESS_URL,
    icon: UsersGroupRounded,
    exact: true,
    paths: ["/access/users"],
  },
  { title: "Роли", url: "/access/roles", icon: ShieldUser },
  { title: "Оргструктура", url: "/access/structure", icon: Structure },
  { title: "Журнал", url: "/access/log", icon: History },
  // Перенос клиентов из 1С (2026-10-18) — владельцу клуба.
  { title: "Импорт из 1С", url: "/import-1c", icon: ClipboardList },
  // Клиенты купленной студии с абонементом переноса (2026-11-10) — владельцу клуба.
  { title: "Импорт переноса", url: "/import-carryover", icon: HandShake },
];
/**
 * Настройка «Рабочего дня» по клубам: блоки, пункты, теги, доступ сотрудников
 * (решение владельца 2026-12-28; раньше — в окне «Рабочий день»). Пункт меню
 * видят те, кому есть что настраивать (useWorkdayManagedStudios в AppSidebar).
 */
export const WORKDAY_SETTINGS_URL = "/workday-settings";
export const STUDIOS_ITEMS: NavItem[] = [
  { title: "Настройки", url: "/studios", icon: Widget3 },
  { title: "Рабочий день", url: WORKDAY_SETTINGS_URL, icon: ClipboardCheck },
];
// Выгрузки в Excel (2026-11-15; с 2026-12-10 — и прозвон, почты, телефоны) —
// владельцу клуба: в файлах личные данные клиентов.
export const EXPORT_ITEMS: NavItem[] = [
  { title: "Выгрузки в Excel", url: "/export", icon: DownloadMinimalistic },
];
export const MANAGE_GROUPS: NavGroup[] = [
  {
    key: "manage-kb",
    label: "Знания",
    items: [{ title: "Базы знаний", url: KB_BASES_URL, icon: Book }],
  },
  { key: "manage-access", label: "Пользователи и роли", items: ACCESS_ITEMS },
  { key: "manage-studios", label: "Клубы", items: STUDIOS_ITEMS },
  { key: "manage-export", label: "Экспорт", items: EXPORT_ITEMS },
];
const MANAGE_URLS = MANAGE_GROUPS.flatMap((g) => g.items.map((i) => i.url));

/** Внизу рейки. url — первая страница; AppRail ведёт на первую открытую. */
export const ADMIN_SECTIONS: RailSection[] = [
  {
    key: "manage",
    title: "Управ\u00ADление",
    fullTitle: "Управление",
    url: MANAGE_URLS[0],
    paths: MANAGE_URLS.slice(1),
    icon: Settings,
  },
];

const matches = (pathname: string, path: string) =>
  pathname === path || pathname.startsWith(`${path}/`);

/** Раздел страницы: свои страницы у разделов рейки, всё остальное — «Клуб». */
export function railSectionKey(pathname: string): RailSectionKey {
  const own = [...SECTIONS, ...ADMIN_SECTIONS].find(
    (s) =>
      s.key !== "club" &&
      [s.url, ...(s.paths ?? [])].some((path) => path && matches(pathname, path)),
  );
  return own?.key ?? "club";
}

/** Страница раздела «Сотрудники» (пункт меню клуба с правом раздела рейки). */
export function isStaffPath(pathname: string): boolean {
  return STAFF_ITEMS.some((i) => matches(pathname, i.url));
}

/** Пункт меню клуба, которому принадлежит страница (null — не пункт меню). */
export function clubNavItemOf(pathname: string): ClubNavItem | null {
  for (const group of CLUB_GROUPS) {
    const item = group.items.find((i) => matches(pathname, i.url));
    if (item) return item;
  }
  return null;
}

/**
 * Можно ли сотруднику открыть страницу. Это только интерфейс (меню и
 * guard в _authenticated/route.tsx): данные студии ограничивает RLS, разделы
 * рейки — ещё и has_admin_section в RLS.
 */
export function canOpenPath(
  access: AdminAccess,
  studioId: string | null,
  pathname: string,
): boolean {
  const section = railSectionKey(pathname);
  if (section === "manage") return canOpenManagePath(access, pathname);
  if (section === "kb") {
    const baseId = kbBaseIdOf(pathname);
    if (!baseId) return access.kbAdmin || Object.keys(access.kb ?? {}).length > 0;
    return access.kbAdmin || !!access.kb?.[baseId];
  }
  if (section === "academy") return hasAcademyRight(access, academyNeed(pathname));
  // Дашборд над студиями: подраздел открыт, если открыт хоть в одной студии.
  // «Настя» и «Лиза» — по своим правам, остальной дашборд им не нужен.
  if (section === "dashboard") {
    const board = boardOfUrl(pathname);
    if (board) return canOpenBoard(access, board);
    const key = DASHBOARD_ITEMS.find((i) => matches(pathname, i.url) && !i.exact)?.section;
    return sectionStudioIds(access, key ?? "dashboard-overview").length > 0;
  }
  if (section === "analytics")
    return ANALYTICS_DATA_ITEMS.some((i) => matches(pathname, i.url))
      ? !!access.analytics?.manage
      : anVisible(access.analytics);
  if (matches(pathname, SCRIPTS_URL)) return canOpenRail(access, "scripts");
  if (section === "crm")
    return matches(pathname, CRM_SETTINGS_URL)
      ? access.rights.includes("crm.manage")
      : access.rights.includes("crm.view") || access.rights.includes("crm.manage");
  if (section === "massage")
    return MASSAGE_SETUP_ITEMS.some((i) => matches(pathname, i.url))
      ? access.rights.includes("massage.manage")
      : access.rights.includes("massage.view") ||
          access.rights.includes("massage.manage") ||
          // Массажист: только свои записи, расписание и отзывы.
          (access.rights.includes("massage.own") &&
            [MASSAGE_URL, "/massage/schedule", "/massage/reviews"].includes(
              pathname.replace(/\/$/, ""),
            ));
  if (section === "audio") {
    const url = AUDIO_ITEMS.find((i) => matches(pathname, i.url) && !i.exact)?.url;
    const need = AUDIO_PAGE_RIGHT[url ?? pathname.replace(/\/$/, "")];
    // Страница без своего права (инструкция «О приложении») — всем в разделе.
    return need ? access.rights.includes(need) : access.rights.some((r) => r.startsWith("audio."));
  }
  if (section === "app") return canOpenRail(access, section);
  if (section === "club") {
    // «Сотрудники» общие для клубов: право — раздел рейки, не раздел клуба.
    if (isStaffPath(pathname)) return canOpenRail(access, "staff");
    const item = clubNavItemOf(pathname);
    return item ? canOpenClubSection(access, studioId, item.section) : canOpenRail(access, "club");
  }
  return true;
}

/**
 * Страница «Управления»: «Клубы» — всем (список и свои настройки), «Рабочий день» — суперадминистратору
 * и владельцу клуба, «Знания» —
 * администратору баз знаний, импорт из 1С, импорт переноса и «Экспорт» — владельцу клуба, «Пользователи и
 * роли» — по правам: люди — управляющим пользователями (и тем, кто ведёт роли
 * или журнал — для просмотра), роли и структура — им же, журнал — audit.view
 * или roles.manage.
 */
export function canOpenManagePath(access: AdminAccess, pathname: string): boolean {
  const any = (...rights: AccessRight[]) => rights.some((r) => access.rights.includes(r));
  if (matches(pathname, WORKDAY_SETTINGS_URL))
    return any("portal.admin") || Object.values(access.studios).some((s) => s.owner);
  if (STUDIOS_ITEMS.some((i) => matches(pathname, i.url))) return true;
  if (matches(pathname, KB_BASES_URL)) return access.kbAdmin;
  if (
    matches(pathname, "/import-1c") ||
    matches(pathname, "/import-carryover") ||
    EXPORT_ITEMS.some((i) => matches(pathname, i.url))
  )
    return Object.values(access.studios).some((s) => s.owner);
  if (matches(pathname, "/access/log")) return any("audit.view", "roles.manage");
  if (matches(pathname, "/access/structure"))
    return any("structure.manage", "users.manage", "roles.manage", "audit.view");
  if (matches(pathname, ACCESS_URL))
    return any("users.manage", "roles.manage", "audit.view", "structure.manage");
  return false;
}

/** Первая страница, которую сотруднику можно открыть (null — ни одной). */
export function firstAllowedUrl(access: AdminAccess, studioId: string | null): string | null {
  // Сначала страницы клуба: «Клуб» в рейке ведёт на первую из них, и при
  // закрытой должен попасть на другую страницу клуба, а не на дашборд.
  const urls = [
    ...CLUB_GROUPS.flatMap((g) => g.items.map((i) => i.url)),
    STAFF_NAV_ITEM.url,
    ...DASHBOARD_ITEMS.map((i) => i.url),
    ...SECTIONS.flatMap((s) => (s.url && s.key !== "club" ? [s.url] : [])),
    ...AUDIO_ITEMS.map((i) => i.url),
    SCRIPTS_URL,
    ...MANAGE_URLS,
  ];
  return urls.find((url) => canOpenPath(access, studioId, url)) ?? null;
}
