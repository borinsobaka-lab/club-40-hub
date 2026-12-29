/** Даты YYYY-MM-DD без времени и часовых поясов (как date в базе). */

const DAY = 86_400_000;

export function addIsoDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

/** Сколько дней от from до to: в тот же день — 0. */
export function isoDaysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
}

/** День по Тбилиси, YYYY-MM-DD. */
export function tbilisiDate(value: Date | string = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tbilisi" }).format(new Date(value));
}
