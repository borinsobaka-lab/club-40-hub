import { useEffect, useState, type CSSProperties } from "react";
import { isWinterSeason, seededRandom } from "@/lib/winter-season";

/**
 * Новогоднее оформление рейки разделов (AppRail): лёгкий снег по всей высоте
 * и гирлянда с переливающимися огоньками сверху. Только в сезон
 * (`isWinterSeason`: 1 декабря — 14 января) и только в браузере — сервер
 * его не рисует, гидратация не расходится. Слой не ловит нажатия
 * (pointer-events-none) и скрыт от экранных дикторов. При «меньше движения»
 * снега нет, огоньки горят ровно, гирлянда не качается. Анимации —
 * `.rail-snow*` / `.rail-bulb` / `.rail-garland` в styles.css.
 */
function useWinterSeason() {
  const [season, setSeason] = useState(false);
  useEffect(() => setSeason(isWinterSeason(new Date())), []);
  return season;
}

export function RailWinter() {
  const season = useWinterSeason();
  if (!season) return null;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      <Snow />
      <Garland />
    </div>
  );
}

type Flake = {
  left: number;
  size: number;
  duration: number;
  delay: number;
  drift: number;
  sway: number;
  opacity: number;
  star: boolean;
};

const FLAKES: Flake[] = (() => {
  const rnd = seededRandom(40);
  return Array.from({ length: 22 }, () => {
    const star = rnd() < 0.25;
    return {
      left: rnd() * 100,
      size: star ? 7 + rnd() * 4 : 2 + rnd() * 2.5,
      duration: 17 + rnd() * 13,
      // Отрицательная задержка: снег уже идёт, а не начинается сверху разом.
      delay: -rnd() * 30,
      drift: (rnd() - 0.5) * 24,
      sway: 3 + rnd() * 3.5,
      opacity: 0.35 + rnd() * 0.45,
      star,
    };
  });
})();

function Snow() {
  return (
    <div className="absolute inset-0 motion-reduce:hidden">
      {FLAKES.map((f, i) => (
        <span
          key={i}
          className="rail-snow absolute top-0"
          style={
            {
              left: `${f.left}%`,
              "--snow-drift": `${f.drift}px`,
              animationDuration: `${f.duration}s`,
              animationDelay: `${f.delay}s`,
            } as CSSProperties
          }
        >
          <span
            className="rail-snow-sway block"
            style={{ animationDuration: `${f.sway}s`, animationDelay: `${f.delay}s` }}
          >
            {f.star ? (
              <span
                className="block leading-none text-white"
                style={{ fontSize: f.size, opacity: f.opacity }}
              >
                {"❄\uFE0E"}
              </span>
            ) : (
              <span
                className="block rounded-full bg-white blur-[0.5px]"
                style={{ width: f.size, height: f.size, opacity: f.opacity }}
              />
            )}
          </span>
        </span>
      ))}
    </div>
  );
}

// Гирлянда: провод тремя неровными провисами, прибит в двух местах (гвоздики)
// и уходит за края рейки; лампочки висят вниз, чуть повёрнутые вдоль
// провода. Вся гирлянда слегка покачивается от верхнего края. Координаты —
// во viewBox 64×40.
type Segment = [number, number, number, number, number, number];
const WIRE: Segment[] = [
  [-3, 4, 8, 30, 21, 7],
  [21, 7, 33, 22, 43, 3],
  [43, 3, 56, 34, 67, 6],
];
const NAILS = [WIRE[0][4], WIRE[0][5], WIRE[1][4], WIRE[1][5]];
const BULB_AT = [
  [0.32, 0.72],
  [0.3, 0.68],
  [0.28, 0.66],
];
const BULB_COLORS = ["#ff4d6d", "#ffd166", "#06d6a0", "#4cc9f0", "#f763fc"];

function onCurve([x0, y0, cx, cy, x1, y1]: Segment, t: number) {
  const u = 1 - t;
  return {
    x: u * u * x0 + 2 * u * t * cx + t * t * x1,
    y: u * u * y0 + 2 * u * t * cy + t * t * y1,
    // Наклон провода в этой точке — лампочка поворачивается за ним наполовину.
    angle:
      (Math.atan2(2 * u * (cy - y0) + 2 * t * (y1 - cy), 2 * u * (cx - x0) + 2 * t * (x1 - cx)) *
        180) /
      Math.PI,
  };
}

// У каждой лампочки свой ритм мерцания и свой сдвиг по кругу цветов —
// гирлянда переливается, а не мигает разом.
const BULBS = WIRE.flatMap((seg, s) => BULB_AT[s].map((t) => onCurve(seg, t))).map((p, i) => ({
  ...p,
  color: BULB_COLORS[i % BULB_COLORS.length],
  twinkle: `${-((i * 0.53) % 2.2).toFixed(2)}s`,
  hue: `${-((i * 1.9) % 12).toFixed(2)}s`,
}));

const wirePath = ([x0, y0, cx, cy, x1, y1]: Segment, dy = 0) =>
  `M${x0} ${y0 + dy} Q${cx} ${cy + dy} ${x1} ${y1 + dy}`;

function Garland() {
  return (
    <svg
      viewBox="0 0 64 40"
      className="rail-garland absolute inset-x-0 top-0 h-10 w-full overflow-visible"
      fill="none"
    >
      {/* Провод — две скрученные жилы. */}
      {WIRE.map((seg, i) => (
        <g key={i} strokeLinecap="round">
          <path d={wirePath(seg)} stroke="#2f6b3d" strokeWidth={1.4} />
          <path
            d={wirePath(seg, 0.5)}
            stroke="#4e9a5e"
            strokeWidth={0.6}
            strokeDasharray="1.6 1.4"
          />
        </g>
      ))}
      {[0, 2].map((i) => (
        <circle key={i} cx={NAILS[i]} cy={NAILS[i + 1]} r={1.1} fill="#9aa5ad" />
      ))}
      {BULBS.map((b, i) => (
        <g
          key={i}
          transform={`translate(${b.x.toFixed(2)} ${b.y.toFixed(2)}) rotate(${(b.angle / 2).toFixed(1)})`}
        >
          <rect x={-1.4} y={-0.4} width={2.8} height={2.6} rx={0.6} fill="#55635a" />
          <path
            className="rail-bulb"
            d="M0 2 C2.6 2 3.3 5.2 2.4 7.6 C1.8 9.2 0.9 10 0 10 C-0.9 10 -1.8 9.2 -2.4 7.6 C-3.3 5.2 -2.6 2 0 2 Z"
            style={{ color: b.color, animationDelay: `${b.twinkle}, ${b.hue}` }}
            fill="currentColor"
          />
          {/* Блик на стекле. */}
          <ellipse cx={-0.9} cy={4.6} rx={0.5} ry={1.1} fill="white" opacity={0.55} />
        </g>
      ))}
    </svg>
  );
}
