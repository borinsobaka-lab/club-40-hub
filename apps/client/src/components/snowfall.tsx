/**
 * Зимнее оформление главной (просьба владельца 2026-12-07): лёгкий снег в
 * шапке и небольшой сугроб на плашке быстрых кнопок.
 *
 * Только CSS-анимации `translate` (видеокарта, без перерисовки), без
 * `filter`/`blur` — как у огоньков шапки (см. «Плавная прокрутка» в
 * apps/client/CLAUDE.md). Пока прокручивают — снежинки замирают
 * (`data-scrolling`), при «уменьшении движения» снега нет. Стили — `.snowfall`
 * в styles.css.
 *
 * Сезон — с 1 декабря по конец февраля (`isSnowSeason`): весной снег уходит
 * сам, без новой выкладки.
 */

import type { CSSProperties } from "react";

/** Зима: декабрь, январь, февраль. */
export function isSnowSeason(now: Date = new Date()): boolean {
  const m = now.getMonth();
  return m === 11 || m === 0 || m === 1;
}

const FLAKE_COUNT = 26;

// Снежинки одни и те же на сервере и в браузере (иначе гидратация
// разойдётся) — псевдослучайные с постоянным зерном.
const FLAKES = (() => {
  let seed = 40;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  return Array.from({ length: FLAKE_COUNT }, (_, i) => {
    const size = 2 + rand() * 3; // 2–5 px
    const fall = 9 + rand() * 9; // 9–18 с на всю высоту шапки
    return {
      left: `${((i + rand()) / FLAKE_COUNT) * 100}%`,
      size: `${size.toFixed(1)}px`,
      opacity: (0.45 + rand() * 0.45).toFixed(2),
      fall: `${fall.toFixed(1)}s`,
      // Отрицательная задержка — снег уже идёт при открытии, а не начинается сверху.
      delay: `${(-rand() * fall).toFixed(1)}s`,
      sway: `${(2.5 + rand() * 2.5).toFixed(1)}s`,
      dx: `${(6 + rand() * 12).toFixed(0)}px`,
    };
  });
})();

/** Падающий снег — слой на весь родитель (`position: relative`). */
export function Snowfall({ className = "" }: { className?: string }) {
  return (
    <div className={`snowfall ${className}`} aria-hidden="true">
      {FLAKES.map((f, i) => (
        <span
          key={i}
          style={
            {
              left: f.left,
              "--flake-size": f.size,
              "--flake-opacity": f.opacity,
              "--flake-fall": f.fall,
              "--flake-delay": f.delay,
              "--flake-sway": f.sway,
              "--flake-dx": f.dx,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

/**
 * Небольшой сугроб на верхнем крае плашки: родитель — `relative`, сугроб
 * лежит на его кромке и чуть свисает вниз. Два холмика — побольше слева и
 * маленький справа.
 */
export function SnowDrift() {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0" aria-hidden="true">
      <svg
        className="absolute left-4 -top-[11px] h-[18px] w-[120px]"
        viewBox="0 0 120 18"
        fill="none"
      >
        <defs>
          <linearGradient id="snow-drift-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.7" stopColor="#f3f6fb" />
            <stop offset="1" stopColor="#d9e1ec" />
          </linearGradient>
        </defs>
        <path
          d="M2 13C6 8.5 12 7.5 18 7.5C22 3 32 1.5 40 4C46 0.5 58 -0.2 66 3.2C74 1.5 86 3.5 92 7C100 6 110 9 116 12.5C119.5 14 119.5 15.5 117 16C111 16 107 17.6 101 16.8C95 16.6 91 15.2 85 16C79 17.8 71 17.6 65 16.2C57 15 49 17 43 16.8C35 17.6 27 15.8 19 16C11 16.8 3.5 16.6 2 13Z"
          fill="url(#snow-drift-fill)"
        />
      </svg>
      <svg
        className="absolute right-6 -top-[7px] h-[12px] w-[52px]"
        viewBox="0 0 52 12"
        fill="none"
      >
        <path
          d="M1.5 9C5 5.5 9 5 13 5C17 1.5 25 0.5 31 3C37 2 45 4.5 49.5 8.5C51.5 10 50.5 11 48 11C42 11.3 37 10.4 31 11.2C25 11.8 18 10.6 12 11.1C7 11.5 2.5 11.2 1.5 9Z"
          fill="url(#snow-drift-fill)"
        />
      </svg>
    </div>
  );
}
