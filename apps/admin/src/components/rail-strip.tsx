import type { PointerEventHandler } from "react";

/**
 * Свёрнутая рейка разделов на широком экране (решение владельца 2026-12-23):
 * узкая полоска у левого края с тремя вертикальными чёрточками по центру —
 * подсказка, что наведение разворачивает разделы (AppRail). Её же рисует
 * скелетон каркаса. Кнопка — ради планшета: касание там заменяет наведение
 * (`onPointerUp` — RailDock в app-rail.tsx); с клавиатуры и дикторам не нужна — ссылки рейки доступны и так.
 */
export function RailStrip({
  attention = false,
  onPointerUp,
}: {
  attention?: boolean;
  onPointerUp?: PointerEventHandler<HTMLButtonElement>;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      onPointerUp={onPointerUp}
      className="group/strip relative flex h-full w-(--rail-strip) shrink-0 cursor-default items-center justify-center border-r border-white/10 bg-rail outline-none"
    >
      <span className="relative flex gap-[3px]">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="h-7 w-0.5 rounded-full bg-white/45 transition-colors group-hover/strip:bg-white/80"
          />
        ))}
        {/* В свёрнутом виде счётчиков разделов не видно — вместо них точка. */}
        {attention && (
          <span className="absolute -top-3.5 left-1/2 size-2 -translate-x-1/2 rounded-full bg-destructive" />
        )}
      </span>
    </button>
  );
}
