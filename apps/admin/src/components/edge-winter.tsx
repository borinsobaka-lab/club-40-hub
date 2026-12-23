import type { CSSProperties } from "react";
import { useWinterSeason } from "@/hooks/use-winter-season";
import { makeFlakes, seededRandom, WINTER_GUTTER, type Flake } from "@/lib/winter-season";

/**
 * Новогодняя полоса справа от рабочей области (решение владельца 2026-12-10):
 * в сезон каркас (`_authenticated/route.tsx`) отодвигает белую панель от
 * правого края на `WINTER_GUTTER` (`lib/winter-season.ts`), а в освободившейся тёмной полосе висят
 * еловые ветки с игрушками и идёт снег. Только с md (на телефоне панель во
 * весь экран), не ловит нажатия, скрыта от экранных дикторов. Ветки —
 * пучками по 2–3, растут из-за края вверх, между пучками — гирлянды. Ветки и
 * игрушки — SVG, рисуются кодом: стебель — кривая, хвоя — штрихи вдоль неё.
 */
export function EdgeWinter() {
  const season = useWinterSeason();
  if (!season) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-y-0 right-0 z-20 hidden overflow-hidden md:block"
      style={{ width: WINTER_GUTTER }}
    >
      {/* Пучки по 2–3 ветки вверх (сверху, посередине, снизу), между ними — гирлянды. */}
      <Branch top="2%" variant={0} />
      <Garland top="17%" variant={0} />
      <Branch top="40%" variant={1} />
      <Garland top="53%" variant={1} />
      <Branch top="72%" variant={2} />
      <WinterSnow flakes={EDGE_FLAKES} />
    </div>
  );
}

const EDGE_FLAKES = makeFlakes(2026, 14, 10);

/** Падающий снег во весь родительский блок (он — relative и overflow-hidden). */
function WinterSnow({ flakes }: { flakes: Flake[] }) {
  return (
    <div className="absolute inset-0 motion-reduce:hidden">
      {flakes.map((f, i) => (
        <span
          key={i}
          className="winter-snow absolute top-0"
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
            className="winter-snow-sway block"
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

type Pt = { x: number; y: number };
type Curve = [Pt, Pt, Pt];

function at([a, c, b]: Curve, t: number) {
  const u = 1 - t;
  const x = u * u * a.x + 2 * u * t * c.x + t * t * b.x;
  const y = u * u * a.y + 2 * u * t * c.y + t * t * b.y;
  const dx = 2 * u * (c.x - a.x) + 2 * t * (b.x - c.x);
  const dy = 2 * u * (c.y - a.y) + 2 * t * (b.y - c.y);
  return { x, y, angle: Math.atan2(dy, dx) };
}

type Needle = { x1: number; y1: number; x2: number; y2: number };

// Хвоя: от стебля в обе стороны, вперёд к кончику, короче к кончику.
function needles(curve: Curve, seed: number, maxLen: number, step: number): Needle[] {
  const rnd = seededRandom(seed);
  const out: Needle[] = [];
  for (let t = 0.04; t <= 1; t += step) {
    const p = at(curve, t);
    const len = maxLen * (1 - 0.5 * t) * (0.8 + rnd() * 0.4);
    for (const side of [-1, 1]) {
      const a = p.angle + (side * ((48 + rnd() * 14) * Math.PI)) / 180;
      out.push({ x1: p.x, y1: p.y, x2: p.x + Math.cos(a) * len, y2: p.y + Math.sin(a) * len });
    }
  }
  return out;
}

type BranchDef = {
  height: number;
  stems: Curve[];
  baubles: { stem: number; t: number; drop: number; color: string; r: number }[];
};

// Пучки веток: две-три ветки входят в полосу из-за правого края на разной
// высоте (начала и место, где пучок расходится, — за краем экрана) и идут
// веером вверх-влево. Кончики не доходят до левого края полосы — хвоя не
// ложится на рабочую область. Координаты — во viewBox 44 × height: x = 44 —
// правый край экрана, всё правее обрезается.
const BRANCHES: BranchDef[] = [
  {
    height: 92,
    stems: [
      [
        { x: 66, y: 92 },
        { x: 36, y: 78 },
        { x: 12, y: 52 },
      ],
      [
        { x: 64, y: 86 },
        { x: 36, y: 60 },
        { x: 18, y: 20 },
      ],
      [
        { x: 62, y: 80 },
        { x: 42, y: 48 },
        { x: 34, y: 6 },
      ],
    ],
    baubles: [
      { stem: 0, t: 0.66, drop: 9, color: "#e63946", r: 4.6 },
      { stem: 2, t: 0.66, drop: 8, color: "#f4b942", r: 4 },
    ],
  },
  {
    height: 72,
    stems: [
      [
        { x: 64, y: 72 },
        { x: 34, y: 60 },
        { x: 12, y: 34 },
      ],
      [
        { x: 62, y: 64 },
        { x: 40, y: 40 },
        { x: 24, y: 6 },
      ],
    ],
    baubles: [{ stem: 0, t: 0.68, drop: 8, color: "#4cc9f0", r: 4 }],
  },
  {
    height: 94,
    stems: [
      [
        { x: 66, y: 94 },
        { x: 32, y: 84 },
        { x: 10, y: 62 },
      ],
      [
        { x: 64, y: 88 },
        { x: 34, y: 62 },
        { x: 20, y: 26 },
      ],
      [
        { x: 62, y: 82 },
        { x: 44, y: 52 },
        { x: 38, y: 10 },
      ],
    ],
    baubles: [
      { stem: 1, t: 0.66, drop: 8, color: "#f763fc", r: 4 },
      { stem: 0, t: 0.7, drop: 7, color: "#06d6a0", r: 3.6 },
    ],
  },
];

// Гирлянды между пучками: провод подвешен у правого края в двух точках и
// провисает влево-вниз, лампочки висят вниз, мерцают и переливаются
// (`.winter-bulb`). viewBox 44 × height.
type GarlandDef = { height: number; wire: Curve; bulbs: number[] };
const GARLANDS: GarlandDef[] = [
  {
    height: 130,
    wire: [
      { x: 48, y: 4 },
      { x: -6, y: 96 },
      { x: 48, y: 124 },
    ],
    bulbs: [0.14, 0.27, 0.4, 0.53, 0.66, 0.79, 0.9],
  },
  {
    height: 110,
    wire: [
      { x: 48, y: 2 },
      { x: 0, y: 70 },
      { x: 48, y: 104 },
    ],
    bulbs: [0.16, 0.32, 0.48, 0.64, 0.8],
  },
];
const GARLAND_COLORS = ["#ff4d6d", "#ffd166", "#06d6a0", "#4cc9f0", "#f763fc"];

function Garland({ top, variant }: { top: string; variant: number }) {
  const def = GARLANDS[variant];
  const [a, c, b] = def.wire;
  return (
    <svg
      viewBox={`0 0 44 ${def.height}`}
      className="absolute right-0"
      style={{
        top,
        width: WINTER_GUTTER,
        height: `calc(${WINTER_GUTTER} * ${def.height / 44})`,
      }}
      fill="none"
    >
      <path
        d={`M${a.x} ${a.y} Q${c.x} ${c.y} ${b.x} ${b.y}`}
        stroke="#2f6b3d"
        strokeWidth={1.1}
        strokeLinecap="round"
      />
      {def.bulbs.map((t, i) => {
        const p = at(def.wire, t);
        const n = i + variant * 3;
        return (
          <g key={t} transform={`translate(${p.x.toFixed(2)} ${p.y.toFixed(2)})`}>
            <rect x={-1.2} y={-0.4} width={2.4} height={2.2} rx={0.5} fill="#55635a" />
            <path
              className="winter-bulb"
              d="M0 1.6 C2.3 1.6 2.9 4.4 2.1 6.6 C1.6 8 0.8 8.6 0 8.6 C-0.8 8.6 -1.6 8 -2.1 6.6 C-2.9 4.4 -2.3 1.6 0 1.6 Z"
              fill="currentColor"
              style={{
                color: GARLAND_COLORS[n % GARLAND_COLORS.length],
                animationDelay: `${-((n * 0.61) % 2.2).toFixed(2)}s, ${-((n * 2.3) % 12).toFixed(2)}s`,
              }}
            />
            <ellipse cx={-0.8} cy={3.8} rx={0.45} ry={0.9} fill="white" opacity={0.5} />
          </g>
        );
      })}
    </svg>
  );
}

function Branch({ top, variant }: { top: string; variant: number }) {
  const def = BRANCHES[variant];
  return (
    <svg
      viewBox={`0 0 44 ${def.height}`}
      className="absolute right-0"
      style={{
        top,
        width: WINTER_GUTTER,
        height: `calc(${WINTER_GUTTER} * ${def.height / 44})`,
      }}
      fill="none"
    >
      {def.stems.map((stem, s) => {
        const seed = variant * 10 + s + 1;
        const [a, c, b] = stem;
        return (
          <g key={s} strokeLinecap="round">
            <path
              d={`M${a.x} ${a.y} Q${c.x} ${c.y} ${b.x} ${b.y}`}
              stroke="#5a3d26"
              strokeWidth={1.6}
            />
            {needles(stem, seed, 12, 0.028).map((n, i) => (
              <line key={i} {...n} stroke="#174a2a" strokeWidth={1.7} />
            ))}
            {needles(stem, seed + 50, 10, 0.034).map((n, i) => (
              <line key={`m${i}`} {...n} stroke="#246b3b" strokeWidth={1.2} />
            ))}
            {needles(stem, seed + 100, 7, 0.045).map((n, i) => (
              <line key={`l${i}`} {...n} stroke="#4a9e62" strokeWidth={0.7} />
            ))}
            {/* Снег на ветке — комочки над стеблем. */}
            {[0.12, 0.3, 0.5, 0.7].map((t) => {
              const p = at(stem, t);
              return (
                <ellipse
                  key={t}
                  cx={p.x}
                  cy={p.y - 2.2}
                  rx={4 - t * 2}
                  ry={1.7 - t * 0.6}
                  fill="#f4f8fb"
                  opacity={0.9}
                />
              );
            })}
          </g>
        );
      })}
      {def.baubles.map((bb, i) => {
        const p = at(def.stems[bb.stem], bb.t);
        const cy = p.y + bb.drop;
        return (
          <g
            key={i}
            className="winter-bauble"
            style={{ transformOrigin: `${p.x}px ${p.y}px`, animationDelay: `${-i * 1.3}s` }}
          >
            <line x1={p.x} y1={p.y} x2={p.x} y2={cy - bb.r} stroke="#d9c79a" strokeWidth={0.5} />
            <rect
              x={p.x - 1.2}
              y={cy - bb.r - 1.4}
              width={2.4}
              height={1.8}
              rx={0.4}
              fill="#c9a94b"
            />
            <circle cx={p.x} cy={cy} r={bb.r} fill={bb.color} />
            <circle cx={p.x} cy={cy} r={bb.r} fill="url(#winter-bauble-shade)" />
            <ellipse
              cx={p.x - bb.r * 0.35}
              cy={cy - bb.r * 0.35}
              rx={bb.r * 0.28}
              ry={bb.r * 0.4}
              fill="white"
              opacity={0.6}
            />
          </g>
        );
      })}
      {variant === 0 && (
        <defs>
          <radialGradient id="winter-bauble-shade" cx="0.35" cy="0.35" r="0.75">
            <stop offset="0.5" stopColor="#000" stopOpacity={0} />
            <stop offset="1" stopColor="#000" stopOpacity={0.35} />
          </radialGradient>
        </defs>
      )}
    </svg>
  );
}
