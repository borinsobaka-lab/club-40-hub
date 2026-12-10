/**
 * Новогоднее оформление рейки (снег и гирлянда — components/rail-winter.tsx):
 * показывается с 1 декабря по 14 января включительно, по дате компьютера.
 */
export function isWinterSeason(date: Date): boolean {
  const month = date.getMonth(); // 0 — январь, 11 — декабрь
  return month === 11 || (month === 0 && date.getDate() <= 14);
}

/** Псевдослучайные числа с зерном: снежинки одинаковые при каждом показе. */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
