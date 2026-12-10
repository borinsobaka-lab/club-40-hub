/**
 * Второй проход обезличивания в сервере (первый — в базе, mcp.scrub_texts:
 * там же имена по словарю карточек). Здесь — только контакты: почта,
 * ссылки, ники, телефоны.
 */
const RULES: [RegExp, string][] = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[почта]"],
  [/(https?:\/\/|www\.)\S+/gi, "[ссылка]"],
  [/@[A-Za-z0-9_.]{3,}/g, "[ник]"],
  [/\+?\d(?:[ ().-]{0,2}\d){6,}/g, "[телефон]"],
];

export function scrubText(text: string | null | undefined): string | null {
  if (text == null) return null;
  let out = text;
  for (const [re, sub] of RULES) out = out.replace(re, sub);
  return out;
}
