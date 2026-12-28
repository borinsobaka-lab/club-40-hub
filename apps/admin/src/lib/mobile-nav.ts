/**
 * Нижняя панель админки на телефоне (решение владельца 2026-12-28, перенос из
 * портала LadyFitPro): до четырёх разделов на кнопках и «Меню» — все
 * остальные. Логика без React — здесь (+ тест), вид —
 * components/mobile-nav.tsx.
 */
import type { RailSectionKey } from "@/lib/nav-sections";

/** Порядок разделов в нижней панели: первые открытые встают на кнопки. */
const BOTTOM_NAV_PRIORITY: RailSectionKey[] = [
  "dashboard",
  "club",
  "crm",
  "app",
  "massage",
  "scripts",
];

/** Сколько разделов на кнопках (пятая — «Меню»). */
const BOTTOM_NAV_SLOTS = 4;

/** Разделы на кнопках — из открытых человеку (`visible`, в любом порядке). */
export function bottomNavKeys(visible: Iterable<RailSectionKey>): RailSectionKey[] {
  const open = new Set(visible);
  return BOTTOM_NAV_PRIORITY.filter((key) => open.has(key)).slice(0, BOTTOM_NAV_SLOTS);
}

/** Открытые разделы, которых нет на кнопках, — в порядке рейки. */
export function moreNavKeys(
  visibleInRailOrder: RailSectionKey[],
  onBar: RailSectionKey[],
): RailSectionKey[] {
  const bar = new Set(onBar);
  return visibleInRailOrder.filter((key) => !bar.has(key));
}

/**
 * Что делает нажатие на кнопку раздела: другой раздел — перейти в него;
 * раздел, в котором человек уже стоит, — открыть меню с его
 * подразделами, как повторное нажатие на вкладку в приложениях.
 */
export function bottomNavTapAction(
  key: RailSectionKey,
  current: RailSectionKey,
): "navigate" | "section-menu" {
  return key === current ? "section-menu" : "navigate";
}

/**
 * Поле ввода текста — пока в нём курсор, нижняя панель прячется: на телефоне
 * над клавиатурой она съедала бы место у поля.
 */
export function isTextEntry(
  el: {
    tagName?: string;
    type?: string;
    isContentEditable?: boolean;
  } | null,
): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = (el.tagName ?? "").toLowerCase();
  if (tag === "textarea") return true;
  if (tag !== "input") return false;
  const type = (el.type ?? "text").toLowerCase();
  return ![
    "checkbox",
    "radio",
    "button",
    "submit",
    "reset",
    "file",
    "range",
    "color",
    "image",
    "hidden",
  ].includes(type);
}
