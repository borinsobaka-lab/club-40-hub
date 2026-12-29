import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";

import { StaffOption } from "@/components/employee-photo";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { audioDirectoryQuery, audioStatusQuery } from "@/lib/audio/data";
import { diffOf, formatScore, scoreZone } from "@/lib/audio/logic";
import { cn } from "@/lib/utils";

const ZONE_BAR = { good: "bg-emerald-600", mid: "bg-amber-500", bad: "bg-rose-600" } as const;
const ZONE_CHIP = {
  good: "bg-emerald-100 text-emerald-700",
  mid: "bg-amber-100 text-amber-800",
  bad: "bg-rose-100 text-rose-700",
} as const;

/** Оценка числом и полосой: полоса отвечает «хорошо или плохо» раньше цифры. */
export function ScoreBar({
  score,
  scale,
  className,
}: {
  score: number;
  scale: number;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-2 whitespace-nowrap", className)}>
      <span className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-muted" aria-hidden>
        <span
          className={cn("block h-full rounded-full", ZONE_BAR[scoreZone(score, scale)])}
          style={{ width: `${Math.min(100, (score / scale) * 100)}%` }}
        />
      </span>
      <span className="text-sm font-semibold tabular-nums">
        {formatScore(score)}
        <span className="font-normal text-muted-foreground"> / {scale}</span>
      </span>
    </span>
  );
}

/** Оценка метрики в свёрнутой карточке разговора. */
export function ScoreChip({ name, score, scale }: { name: string; score: number; scale: number }) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs",
        ZONE_CHIP[scoreZone(score, scale)],
      )}
    >
      <b className="tabular-nums">
        {formatScore(score)}/{scale}
      </b>
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Изменение к прошлому периоду: стрелка, текст и цвет «лучше / хуже». */
export function Diff({
  value,
  goodWhenUp = true,
}: {
  value: ReturnType<typeof diffOf>;
  goodWhenUp?: boolean;
}) {
  if (!value) return <span className="text-xs text-muted-foreground">нет базы</span>;
  const good = value.sign === 0 ? null : value.sign > 0 === goodWhenUp;
  const Icon = value.sign === 0 ? Minus : value.sign > 0 ? ArrowUp : ArrowDown;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-xs whitespace-nowrap tabular-nums",
        good === null ? "text-muted-foreground" : good ? "text-emerald-700" : "text-rose-600",
      )}
    >
      <Icon className="size-3" />
      {value.text}
    </span>
  );
}

const ALL = "all";

/** «Все клубы» / один клуб — фильтр раздела. */
export function StudioFilter({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const { data } = useQuery(audioDirectoryQuery);
  return (
    <Select value={value ?? ALL} onValueChange={(v) => onChange(v === ALL ? null : v)}>
      <SelectTrigger className="w-48" aria-label="Клуб">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>Все клубы</SelectItem>
        {data?.studios.map((s) => (
          <SelectItem key={s.id} value={s.id}>
            {s.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Сотрудник — только тому, кто видит все смены: у остальных они свои. */
export function PersonFilter({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const { data: status } = useQuery(audioStatusQuery);
  const { data } = useQuery(audioDirectoryQuery);
  if (!status?.can_view_all) return null;
  return (
    <Select value={value ?? ALL} onValueChange={(v) => onChange(v === ALL ? null : v)}>
      <SelectTrigger className="w-52" aria-label="Сотрудник">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>Все сотрудники</SelectItem>
        {data?.trainers.map((t) => (
          <SelectItem key={t.id} value={t.id} textValue={t.name}>
            <StaffOption name={t.name} photo={t.photo_url} />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Карточка раздела с заголовком. */
export function AudioCard({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-lg border bg-background">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {aside}
      </div>
      <div className="space-y-4 p-4">{children}</div>
    </section>
  );
}
