import { useEffect, useReducer, useRef } from "react";

const CHECK_MS = 30_000;

/**
 * Экран зависит от текущего времени (прошедшие записи уходят из списка), а
 * разделы меню остаются собранными часами (components/section-stack.tsx).
 * `snapshot` — что видно «сейчас» одним значением (например, сколько занятий
 * впереди): проверяется при показе экрана и раз в полминуты, перерисовка —
 * только если изменилось. Возвращает счётчик — в зависимости useMemo.
 */
export function useTimeTick(snapshot: () => string | number): number {
  const [tick, bump] = useReducer((n: number) => n + 1, 0);
  const latest = useRef(snapshot);
  latest.current = snapshot;
  const rendered = useRef<string | number>("");
  rendered.current = snapshot();
  useEffect(() => {
    const check = () => {
      if (latest.current() !== rendered.current) bump();
    };
    // Значение, с которым экран нарисован, — из последнего рендера: он мог
    // быть час назад, поэтому сверяем сразу при показе.
    check();
    const id = window.setInterval(check, CHECK_MS);
    return () => window.clearInterval(id);
  }, []);
  return tick;
}
