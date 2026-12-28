/**
 * Фильтры страниц запоминаются между заходами (решение владельца 2026-12-28,
 * из портала LadyFitPro): вернулся в раздел — список отфильтрован так же, как
 * в прошлый раз, в том числе после перезагрузки и нового входа.
 *
 * Что запоминаем — выбор из списков и переключатели: клуб, город, роль,
 * статус, исполнитель, «за 7 / 90 дней». Что НЕ запоминаем:
 * - набранный текст поиска — человек забывает, что искал, и не понимает,
 *   куда делись строки;
 * - даты периода «с … по …» — завтра открылся бы вчерашний период;
 * - что открыто (сделка, диалог, карточка) и вкладки разделов.
 *
 * Фильтр страницы — `useRememberedState` (`hooks/use-remembered-state.ts`)
 * вместо `useState`.
 *
 * Хранится на устройстве (localStorage), у каждого вошедшего — своё. Это
 * только удобство интерфейса: данные по-прежнему отдаёт база по RLS.
 */

const STORAGE_PREFIX = "portal_filters:";
const FORMAT = 1;
/** Больше страниц не держим: старые (давно не открывали) уходят первыми. */
export const MAX_PAGES = 120;

export type FilterValues = Record<string, unknown>;

export type FiltersStore = {
  format: typeof FORMAT;
  pages: Record<string, { at: number; values: FilterValues }>;
};

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function storage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

let currentUser: string | null = null;

/** Кто вошёл — ставит каркас портала до первой страницы. */
export function setFiltersUser(userId: string | null) {
  currentUser = userId;
}

export function emptyStore(): FiltersStore {
  return { format: FORMAT, pages: {} };
}

/** Разобрать сохранённое; чужой формат или мусор — пусто. */
export function parseStore(raw: string | null): FiltersStore {
  if (!raw) return emptyStore();
  try {
    const parsed = JSON.parse(raw) as Partial<FiltersStore>;
    if (parsed.format !== FORMAT || !parsed.pages || typeof parsed.pages !== "object") {
      return emptyStore();
    }
    return { format: FORMAT, pages: parsed.pages };
  } catch {
    return emptyStore();
  }
}

/**
 * Записать фильтры страницы. Пусто — страница забывается (сбросили
 * фильтры — в следующий раз откроется как по умолчанию). Больше `MAX_PAGES`
 * — уходят те, что открывали давнее всех.
 */
export function withPage(
  store: FiltersStore,
  page: string,
  values: FilterValues,
  now: number,
): FiltersStore {
  const pages = { ...store.pages };
  if (Object.keys(values).length === 0) delete pages[page];
  else pages[page] = { at: now, values };
  const keys = Object.keys(pages);
  if (keys.length > MAX_PAGES) {
    keys
      .sort((a, b) => pages[a].at - pages[b].at)
      .slice(0, keys.length - MAX_PAGES)
      .forEach((k) => delete pages[k]);
  }
  return { format: FORMAT, pages };
}

function load(store = storage()): FiltersStore | null {
  if (!store || !currentUser) return null;
  return parseStore(store.getItem(STORAGE_PREFIX + currentUser));
}

export function readFilters(page: string): FilterValues | null {
  return load()?.pages[page]?.values ?? null;
}

export function writeFilters(page: string, values: FilterValues) {
  const store = storage();
  const loaded = load(store);
  if (!store || !loaded || !currentUser) return;
  const before = JSON.stringify(loaded.pages[page]?.values ?? {});
  if (before === JSON.stringify(values)) return;
  try {
    store.setItem(
      STORAGE_PREFIX + currentUser,
      JSON.stringify(withPage(loaded, page, values, Date.now())),
    );
  } catch {
    // Хранилище переполнено или закрыто (приватный режим) — просто не помним.
  }
}

/** Одно значение страницы (для `useRememberedState`). */
export function readFilter(page: string, name: string): unknown {
  const values = readFilters(page);
  return values && name in values ? values[name] : undefined;
}

/** Записать одно значение; равное значению по умолчанию — забыть. */
export function writeFilter(page: string, name: string, value: unknown, initial: unknown) {
  const values = { ...(readFilters(page) ?? {}) };
  if (JSON.stringify(value) === JSON.stringify(initial)) delete values[name];
  else values[name] = value;
  writeFilters(page, values);
}

/**
 * Сохранённое подходит на место значения по умолчанию: тот же вид (строка,
 * число, да/нет, массив строк). Иначе — после правки страницы в памяти мог
 * остаться фильтр прежнего вида.
 */
export function sameShape(saved: unknown, initial: unknown): boolean {
  if (saved === undefined || saved === null) return false;
  if (Array.isArray(initial)) {
    return Array.isArray(saved) && saved.every((x) => typeof x === "string");
  }
  if (initial === null || initial === undefined) return typeof saved === "string";
  return typeof saved === typeof initial;
}
