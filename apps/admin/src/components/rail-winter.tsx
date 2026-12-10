import { useEffect, useState, type CSSProperties } from "react";
import { isWinterSeason, seededRandom } from "@/lib/winter-season";

/**
 * Новогоднее оформление рейки разделов (AppRail): лёгкий снег по всей высоте
 * и гирлянда с переливающимися огоньками сверху. Только в сезон
 * (`isWinterSeason`: 1 декабря — 14 января) и только в браузере — сервер
 * его не рисует, гидратация не расходится. Слой не ловит нажатия
 * (pointer-events-none) и скрыт от экранных дикторов. При «меньше движения»
 * снега нет, огоньки горят ровно. Анимации — `.rail-snow*` / `.rail-bulb`
 * в styles.css.
 */
export function RailWinter() {
  const [season, setSeason] = useState(false);
  useEffect(() => setSeason(isWinterSeason(new Date())), []);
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
      duration: 11 + rnd() * 10,
      // Отрицательная задержка: снег уже идёт, а не начинается сверху разом.
      delay: -rnd() * 21,
      drift: (rnd() - 0.5) * 24,
      sway: 2.5 + rnd() * 3,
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

// Гирлянда: провод двумя провисами через всю ширину рейки (64px), лампочки
// висят на проводе. Координаты — во viewBox 64×24.
const WIRE: [number, number, number, number, number, number][] = [
  [0, 2, 16, 16, 32, 3],
  [32, 3, 48, 16, 64, 2],
];
const BULB_COLORS = ["#ff4d6d", "#ffd166", "#06d6a0", "#4cc9f0", "#f763fc"];

function onCurve([x0, y0, cx, cy, x1, y1]: (typeof WIRE)[number], t: number) {
  const u = 1 - t;
  return {
    x: u * u * x0 + 2 * u * t * cx + t * t * x1,
    y: u * u * y0 + 2 * u * t * cy + t * t * y1,
  };
}

// У каждой лампочки свой ритм мерцания и свой сдвиг по кругу цветов —
// гирлянда переливается, а не мигает разом.
const BULBS = WIRE.flatMap((seg) => [0.2, 0.5, 0.8].map((t) => onCurve(seg, t))).map((p, i) => ({
  ...p,
  color: BULB_COLORS[i % BULB_COLORS.length],
  twinkle: `${-((i * 0.37) % 1.6).toFixed(2)}s`,
  hue: `${-((i * 1.9) % 10).toFixed(2)}s`,
}));

function Garland() {
  return (
    <svg viewBox="0 0 64 24" className="absolute inset-x-0 top-0 h-6 w-full" fill="none">
      {WIRE.map(([x0, y0, cx, cy, x1, y1], i) => (
        <path
          key={i}
          d={`M${x0} ${y0} Q${cx} ${cy} ${x1} ${y1}`}
          stroke="#3f7a4c"
          strokeWidth={1.2}
          strokeLinecap="round"
        />
      ))}
      {BULBS.map((b, i) => (
        <g key={i} transform={`translate(${b.x.toFixed(2)} ${b.y.toFixed(2)})`}>
          <rect x={-1.1} y={-0.6} width={2.2} height={2} rx={0.5} fill="#5b6b60" />
          <ellipse
            className="rail-bulb"
            cx={0}
            cy={3.9}
            rx={2.2}
            ry={2.9}
            style={{ color: b.color, animationDelay: `${b.twinkle}, ${b.hue}` }}
            fill="currentColor"
          />
        </g>
      ))}
    </svg>
  );
}
