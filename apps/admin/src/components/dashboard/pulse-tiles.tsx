import { type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, ArrowUpRight, Minus } from "lucide-react";

import { FieldHint } from "@/components/ui/field-hint";
import { Skeleton } from "@/components/ui/skeleton";
import { PULSE_GRID, type PulseTone } from "@/lib/dashboard-pulse";
import { cn } from "@/lib/utils";

/**
 * Плитки сводки «Руководителю» (lib/dashboard-pulse.ts): подпись с «?»,
 * крупное значение, под ним одна-две строки пояснения. Тон плитки — полоска
 * слева и точка у подписи: зелёный — всё хорошо, жёлтый — присмотреться,
 * красный — вмешаться; без тона — просто цифра. Плитка со ссылкой ведёт в
 * раздел, где это исправляют.
 */

const TONE_BAR: Record<PulseTone, string> = {
  good: "before:bg-emerald-500",
  warn: "before:bg-amber-400",
  bad: "before:bg-rose-500",
  neutral: "before:bg-transparent",
};

const TONE_DOT: Record<PulseTone, string> = {
  good: "bg-emerald-500",
  warn: "bg-amber-400",
  bad: "bg-rose-500",
  neutral: "hidden",
};

export function PulseSection({
  title,
  tip,
  note,
  grid,
  children,
}: {
  title: string;
  grid: keyof typeof PULSE_GRID;
  tip: string;
  /** Справа от заголовка: «1–16 декабря», «сейчас». */
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-baseline gap-x-2 px-0.5">
        <h2 className="flex items-center gap-1 text-sm font-semibold">
          {title}
          <FieldHint>{tip}</FieldHint>
        </h2>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </div>
      <div className={cn("grid grid-cols-2 gap-2 sm:gap-3", PULSE_GRID[grid])}>{children}</div>
    </section>
  );
}

export type PulseTileProps = {
  label: string;
  tip: string;
  /** undefined — ещё грузится; null — не удалось посчитать («—»). */
  value: string | null | undefined;
  tone?: PulseTone;
  /** Строки под значением: сравнение, разбивка, что делать. */
  lines?: ReactNode[];
  /** Куда идти исправлять: путь админки или якорь на странице (#…). */
  href?: string;
};

export function PulseTile({ label, tip, value, tone = "neutral", lines, href }: PulseTileProps) {
  const body = (
    <>
      <span className="flex items-center gap-1.5 pr-5 text-xs font-medium text-muted-foreground sm:text-sm">
        <span className={cn("size-2 shrink-0 rounded-full", TONE_DOT[tone])} aria-hidden />
        <span className="min-w-0">
          {label}
          <FieldHint className="relative z-10 ml-1 align-[-2px]">{tip}</FieldHint>
        </span>
      </span>
      {value === undefined ? (
        <>
          <Skeleton className="mt-1 h-7 w-24" />
          <Skeleton className="mt-1 h-3 w-32" />
        </>
      ) : (
        <>
          <span className="mt-0.5 block text-xl font-semibold tabular-nums sm:text-2xl">
            {value ?? "—"}
          </span>
          {value !== null &&
            lines?.filter(Boolean).map((line, i) => (
              <span key={i} className="block text-xs text-muted-foreground">
                {line}
              </span>
            ))}
        </>
      )}
    </>
  );
  const className = cn(
    "relative block min-w-0 overflow-hidden rounded-lg border bg-background py-2.5 pl-4 pr-3 sm:py-3 sm:pl-5 sm:pr-4",
    "before:absolute before:inset-y-0 before:left-0 before:w-1",
    TONE_BAR[tone],
  );
  if (!href) return <div className={className}>{body}</div>;
  const arrow = (
    <ArrowUpRight
      aria-hidden
      className="pointer-events-none absolute right-2.5 top-2.5 size-4 text-muted-foreground transition-[color,transform] group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground sm:right-3 sm:top-3"
    />
  );
  const linkClass = cn(className, "group transition-colors hover:border-foreground/20");
  return href.startsWith("#") ? (
    <a href={href} className={linkClass}>
      {arrow}
      {body}
    </a>
  ) : (
    <Link to={href} className={linkClass}>
      {arrow}
      {body}
    </Link>
  );
}

/** «▲ 12 % к 1–16 ноября»: зелёным рост, красным падение (или наоборот). */
export function PulseDelta({
  pct,
  goodWhenUp = true,
  suffix,
}: {
  pct: number | null;
  goodWhenUp?: boolean;
  suffix: string;
}) {
  if (pct === null) return <span>{suffix}: не было</span>;
  const flat = Math.abs(pct) < 0.5;
  const up = pct > 0;
  const Icon = flat ? Minus : up ? ArrowUp : ArrowDown;
  const color = flat ? "" : up === goodWhenUp ? "text-emerald-700" : "text-rose-600";
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1">
      <span className={cn("inline-flex items-center gap-0.5 font-medium", color)}>
        <Icon className="size-3" />
        {flat ? "0" : `${up ? "+" : "−"}${Math.abs(pct).toFixed(0)}`} %
      </span>
      {suffix}
    </span>
  );
}
