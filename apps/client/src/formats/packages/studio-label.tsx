import { MapPoint } from "@solar-icons/react";

import { cn } from "@/lib/utils";

/** Подпись студии с меткой на карте — у занятия, посещения и сотрудника. */
export function StudioLabel({ name, className }: { name: string; className?: string }) {
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-1 text-xs font-semibold leading-tight text-primary",
        className,
      )}
    >
      <MapPoint className="h-3.5 w-3.5 shrink-0" weight="Bold" />
      <span className="truncate">{name}</span>
    </div>
  );
}
