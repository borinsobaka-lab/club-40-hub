/**
 * Выбор студий в пакетном приложении (решение владельца 2026-12-28): клиент
 * отмечает одну или несколько студий и видит их вместе. Здесь — только чистая
 * логика (тесты — studio-selection.test.ts); хранение и запросы —
 * hooks/use-viewed-studio.ts.
 */

/**
 * Сохранённый выбор: новый ключ — JSON-массив id, прежний — одна студия (до
 * 2026-12-28): выбор клиента при обновлении приложения не теряется.
 */
export function parseStoredStudios(json: string | null, legacyId: string | null): string[] {
  if (json) {
    try {
      const value: unknown = JSON.parse(json);
      if (Array.isArray(value)) {
        return [...new Set(value.filter((x): x is string => typeof x === "string" && !!x))];
      }
    } catch {
      // испорченное значение — как будто выбора не было
    }
    return [];
  }
  return legacyId ? [legacyId] : [];
}

/**
 * Действующий выбор: удалённые студии отбрасываются (known — null, пока список
 * не загружен: тогда доверяем выбору), пусто — своя студия клиента. Порядок —
 * по id: он входит в ключи запросов и не должен зависеть от порядка нажатий.
 */
export function resolveStudios(
  picked: string[],
  known: string[] | null,
  homeStudioId: string | null,
): string[] {
  const valid = known ? picked.filter((id) => known.includes(id)) : picked;
  if (valid.length > 0) return [...valid].sort();
  return homeStudioId ? [homeStudioId] : [];
}

/** Нажатие на студию: отметить или снять. Последнюю снять нельзя — null. */
export function toggleStudio(selected: string[], id: string): string[] | null {
  if (!selected.includes(id)) return [...selected, id];
  return selected.length > 1 ? selected.filter((x) => x !== id) : null;
}

/**
 * Названия без общего начала: «Lady Stretch Chavchavadze 51» → «Chavchavadze
 * 51», если все студии списка начинаются одинаково. Одна студия или пустой
 * остаток — полное название.
 */
export function shortStudioNames(studios: { id: string; name: string }[]): Map<string, string> {
  const result = new Map(studios.map((s) => [s.id, s.name]));
  if (studios.length < 2) return result;
  const words = studios.map((s) => s.name.trim().split(/\s+/));
  let common = 0;
  while (
    words.every((w) => common < w.length - 1) &&
    words.every((w) => w[common].toLowerCase() === words[0][common].toLowerCase())
  ) {
    common++;
  }
  if (common > 0) studios.forEach((s, i) => result.set(s.id, words[i].slice(common).join(" ")));
  return result;
}

export type StudioContact = { url: string; studioIds: string[] };

/**
 * «tel:+995 591 28-86-82» и «tel:+995591288682» — один и тот же номер. Регистр
 * значим только в пути ссылки, поэтому остальное не трогаем.
 */
function contactKey(url: string) {
  const u = url.trim();
  return /^tel:/i.test(u) ? `tel:${u.replace(/\D/g, "")}` : u.replace(/\/+$/, "");
}

/**
 * Ссылки выбранных студий без повторов: одна — переходим сразу, несколько —
 * спрашиваем, куда. Студии с одинаковой ссылкой — одной строкой; без ссылки —
 * пропускаются.
 */
export function groupContacts(rows: { studioId: string; url: string | null }[]): StudioContact[] {
  const groups = new Map<string, StudioContact>();
  for (const { studioId, url } of rows) {
    if (!url?.trim()) continue;
    const key = contactKey(url);
    const group = groups.get(key);
    if (group) group.studioIds.push(studioId);
    else groups.set(key, { url: url.trim(), studioIds: [studioId] });
  }
  return [...groups.values()];
}

/**
 * Новости и услуги нескольких студий: одинаковые (те же заголовок, описание и
 * картинка, заведённые отдельно для каждой студии) — одной карточкой, студии
 * складываются. Порядок — первой из одинаковых.
 */
export function mergeSameContent<
  T extends {
    title: string;
    description: string | null;
    image_url: string | null;
    studio_ids?: string[] | null;
  },
>(items: T[]): T[] {
  const byKey = new Map<string, T>();
  for (const item of items) {
    const key = JSON.stringify([
      item.title.trim().toLowerCase(),
      item.description?.trim() ?? "",
      item.image_url ?? "",
    ]);
    const same = byKey.get(key);
    byKey.set(
      key,
      same
        ? {
            ...same,
            studio_ids: [...new Set([...(same.studio_ids ?? []), ...(item.studio_ids ?? [])])],
          }
        : item,
    );
  }
  return [...byKey.values()];
}

/** Студии, к которым относится карточка, если она — не для всех выбранных; иначе пусто. */
export function partialStudios(
  itemStudioIds: string[] | null | undefined,
  selected: string[],
): string[] {
  if (!itemStudioIds || selected.length < 2) return [];
  const own = selected.filter((id) => itemStudioIds.includes(id));
  return own.length < selected.length ? own : [];
}
