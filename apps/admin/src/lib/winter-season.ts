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

/** Отступ рабочей области от правого края в сезон — там ветки (EdgeWinter). */
export const WINTER_GUTTER = "2.75rem";

/**
 * Значение `--edge-gutter` каркаса (layout `_authenticated` и его скелетон —
 * класс `md:pr-(--edge-gutter)`): в сезон — `WINTER_GUTTER`, иначе прежние
 * 0.375rem (`pr-1.5`).
 */
export function edgeGutter(date: Date): string {
  return isWinterSeason(date) ? WINTER_GUTTER : "0.375rem";
}

export type Flake = {
  left: number;
  size: number;
  duration: number;
  delay: number;
  drift: number;
  sway: number;
  opacity: number;
  star: boolean;
};

/** Снежинки с зерном: одинаковые при каждом показе. */
export function makeFlakes(seed: number, count: number, driftPx: number): Flake[] {
  const rnd = seededRandom(seed);
  return Array.from({ length: count }, () => {
    const star = rnd() < 0.25;
    return {
      left: rnd() * 100,
      size: star ? 7 + rnd() * 4 : 2 + rnd() * 2.5,
      duration: 17 + rnd() * 13,
      // Отрицательная задержка: снег уже идёт, а не начинается сверху разом.
      delay: -rnd() * 30,
      drift: (rnd() - 0.5) * driftPx,
      sway: 3 + rnd() * 3.5,
      opacity: 0.35 + rnd() * 0.45,
      star,
    };
  });
}
