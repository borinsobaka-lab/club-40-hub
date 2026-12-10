import { WinterSnow } from "@/components/rail-winter";
import { useWinterSeason } from "@/hooks/use-winter-season";
import { makeFlakes, seededRandom, WINTER_GUTTER } from "@/lib/winter-season";

/**
 * Новогодняя полоса справа от рабочей области (решение владельца 2026-12-10):
 * в сезон каркас (`_authenticated/route.tsx`) отодвигает белую панель от
 * правого края на `WINTER_GUTTER` (`lib/winter-season.ts`), а в освободившейся тёмной полосе висят
 * еловые ветки с игрушками и идёт снег. Только с md (на телефоне панель во
 * весь экран), не ловит нажатия, скрыта от экранных дикторов. Ветки —
 * пучками по 2–3, растут от края вверх. Ветки и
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
      {/* Пучки по 2–3 ветки, направленные вверх: сверху, посередине, снизу. */}
      <Branch top="2%" variant={0} />
      <Branch top="40%" variant={1} />
      <Branch top="72%" variant={2} />
      <WinterSnow flakes={EDGE_FLAKES} />
    </div>
  );
}

const EDGE_FLAKES = makeFlakes(2026, 14, 10);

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

// Пучки веток: две-три ветки растут из одной точки у правого края снизу и
// расходятся веером вверх-влево. Координаты — во viewBox 44 × height:
// x = 44 — правый край экрана.
const BRANCHES: BranchDef[] = [
  {
    height: 92,
    stems: [
      [
        { x: 47, y: 88 },
        { x: 30, y: 74 },
        { x: 5, y: 50 },
      ],
      [
        { x: 47, y: 88 },
        { x: 32, y: 58 },
        { x: 13, y: 20 },
      ],
      [
        { x: 47, y: 88 },
        { x: 40, y: 50 },
        { x: 31, y: 6 },
      ],
    ],
    baubles: [
      { stem: 0, t: 0.55, drop: 9, color: "#e63946", r: 4.6 },
      { stem: 2, t: 0.6, drop: 8, color: "#f4b942", r: 4 },
    ],
  },
  {
    height: 72,
    stems: [
      [
        { x: 47, y: 68 },
        { x: 28, y: 58 },
        { x: 6, y: 32 },
      ],
      [
        { x: 47, y: 68 },
        { x: 38, y: 40 },
        { x: 20, y: 6 },
      ],
    ],
    baubles: [{ stem: 0, t: 0.6, drop: 8, color: "#4cc9f0", r: 4 }],
  },
  {
    height: 92,
    stems: [
      [
        { x: 47, y: 88 },
        { x: 26, y: 80 },
        { x: 4, y: 58 },
      ],
      [
        { x: 47, y: 88 },
        { x: 30, y: 62 },
        { x: 16, y: 24 },
      ],
      [
        { x: 47, y: 88 },
        { x: 42, y: 54 },
        { x: 36, y: 10 },
      ],
    ],
    baubles: [
      { stem: 1, t: 0.55, drop: 8, color: "#f763fc", r: 4 },
      { stem: 0, t: 0.62, drop: 7, color: "#06d6a0", r: 3.6 },
    ],
  },
];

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
