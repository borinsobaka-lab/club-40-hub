import { useLayoutEffect, useRef } from "react";

/**
 * Табы с подчёркиванием, которое «перетекает» от таба к табу (решение
 * владельца 2026-10-11): одна полоска под строкой, её положение и ширина
 * анимируются (transform). Ряд прокручивается по горизонтали, активный таб — в видимую
 * область.
 */
export function UnderlineTabs<K extends string>({
  tabs,
  value,
  onChange,
  className = "",
  gapClass = "gap-6",
}: {
  tabs: readonly { key: K; label: string }[];
  value: K;
  onChange: (key: K) => void;
  className?: string;
  gapClass?: string;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef(new Map<K, HTMLButtonElement>());
  const barRef = useRef<HTMLSpanElement>(null);
  /** Где полоска стоит сейчас; null — ещё не ставили (первый раз — без анимации). */
  const placed = useRef<{ key: K; left: number; width: number } | null>(null);

  // Положение пишем прямо в стиль, а переезд — анимацией transform: её ведёт
  // видеокарта, и полоска едет ровно, даже пока собирается содержимое вкладки.
  useLayoutEffect(() => {
    const row = rowRef.current;
    const bar = barRef.current;
    const btn = btnRefs.current.get(value);
    if (!row || !bar || !btn) return;
    const place = () => {
      const next = { key: value, left: btn.offsetLeft, width: btn.offsetWidth };
      if (next.width === 0) return;
      const prev = placed.current;
      placed.current = next;
      bar.style.width = `${next.width}px`;
      bar.style.transform = `translateX(${next.left}px)`;
      if (!prev || prev.key === value) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      bar.animate(
        [
          { transform: `translateX(${prev.left}px) scaleX(${prev.width / next.width})` },
          { transform: `translateX(${next.left}px) scaleX(1)` },
        ],
        { duration: 300, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      );
      // Таб за краем ряда — подвинуть ряд (только его, не страницу).
      const left = Math.min(btn.offsetLeft, row.scrollLeft);
      const right = btn.offsetLeft + btn.offsetWidth - row.clientWidth;
      if (left < row.scrollLeft || right > row.scrollLeft)
        row.scrollTo({ left: Math.max(left, right), behavior: "smooth" });
    };
    place();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    ro?.observe(btn);
    return () => ro?.disconnect();
  }, [value, tabs]);

  return (
    <div
      ref={rowRef}
      role="tablist"
      className={`relative flex overflow-x-auto no-scrollbar ${gapClass} ${className}`}
    >
      {tabs.map((t) => {
        const active = t.key === value;
        return (
          <button
            key={t.key}
            ref={(el) => {
              if (el) btnRefs.current.set(t.key, el);
              else btnRefs.current.delete(t.key);
            }}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.key)}
            className={`relative shrink-0 pt-3 pb-1 text-base font-semibold transition duration-300 ${
              active ? "text-foreground" : "text-muted-foreground"
            }`}
          >
            {t.label}
          </button>
        );
      })}
      <span
        ref={barRef}
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 h-1 w-0 origin-left rounded-full bg-primary"
      />
    </div>
  );
}
