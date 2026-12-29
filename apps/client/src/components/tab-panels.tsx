import {
  Activity,
  startTransition,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { hasOverlay } from "@/lib/open-overlay";

/**
 * Содержимое вкладок (UnderlineTabs) — собирается один раз и дальше только
 * показывается (решение владельца 2026-12-29: табы не должны «подлагивать»).
 *
 * - Собранная вкладка показывается сразу. Ещё не собранная — следующим шагом
 *   (`useDeferredValue`): полоска таба едет по нажатию, не дожидаясь её.
 * - Остальные вкладки собираются фоном; пока вкладка скрыта, её запросы не
 *   идут — данные заранее подгружает раздел (`prefetchQuery`).
 * - Ушли с вкладки, пока её шторка на экране, — вкладка собирается заново
 *   (`lib/open-overlay.ts`).
 * - Новое содержимое въезжает с той стороны, где его таб.
 */
export function TabPanels<K extends string>({
  value,
  panels,
}: {
  value: K;
  panels: readonly { key: K; content: ReactNode }[];
}) {
  const deferred = useDeferredValue(value);
  const [ready, setReady] = useState<readonly K[]>([value]);
  const shown = ready.includes(value) ? value : deferred;
  if (!ready.includes(shown)) setReady([...ready, shown]);

  const next = panels.find((p) => !ready.includes(p.key))?.key;
  useEffect(() => {
    if (next === undefined) return;
    // После анимации открытия раздела, по одной.
    const id = window.setTimeout(() => {
      startTransition(() => setReady((r) => (r.includes(next) ? r : [...r, next])));
    }, 500);
    return () => window.clearTimeout(id);
  }, [next]);

  const [resets, setResets] = useState<Partial<Record<K, number>>>({});
  const current = useRef(shown);
  const overlayOnLeave = useRef(false);
  if (current.current !== shown) overlayOnLeave.current ||= hasOverlay();
  useLayoutEffect(() => {
    const left = current.current;
    current.current = shown;
    if (left === shown) return;
    if (overlayOnLeave.current) setResets((r) => ({ ...r, [left]: (r[left] ?? 0) + 1 }));
    overlayOnLeave.current = false;
  }, [shown]);

  const boxRef = useRef<HTMLDivElement>(null);
  const order = panels.findIndex((p) => p.key === shown);
  const last = useRef(order);
  useLayoutEffect(() => {
    const from = last.current;
    last.current = order;
    if (from === order || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const x = order > from ? 20 : -20;
    boxRef.current?.animate(
      [
        { opacity: 0.15, translate: `${x}px 0` },
        { opacity: 1, translate: "0 0" },
      ],
      { duration: 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }, [order]);

  return (
    <div ref={boxRef}>
      {panels.map((p) =>
        ready.includes(p.key) ? (
          <Activity
            key={`${p.key}:${resets[p.key] ?? 0}`}
            mode={p.key === shown ? "visible" : "hidden"}
          >
            <div>{p.content}</div>
          </Activity>
        ) : null,
      )}
    </div>
  );
}
