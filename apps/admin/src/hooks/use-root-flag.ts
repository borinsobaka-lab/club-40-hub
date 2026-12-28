import { useEffect, useLayoutEffect } from "react";

/** Сколько компонентов сейчас держат признак. */
const holders = new Map<string, number>();

/**
 * Признак страницы на `<html>` для стилей: `useRootFlag("tabbar-off")` →
 * `<html data-tabbar-off>`, в `styles.css` — `:root[data-tabbar-off] …`.
 *
 * Не `html:has(…)` / `:root:has(…)`: с ними браузер пересчитывает стили всей
 * страницы на каждое изменение документа.
 *
 * Ставится до отрисовки, снимается после неё: страница сменилась — новая уже
 * держит признак, и он не мигает.
 */
export function useRootFlag(name: string, on = true) {
  const attr = `data-${name}`;
  useLayoutEffect(() => {
    if (!on) return;
    holders.set(attr, (holders.get(attr) ?? 0) + 1);
    document.documentElement.setAttribute(attr, "");
  }, [attr, on]);
  useEffect(() => {
    if (!on) return;
    return () => {
      const left = (holders.get(attr) ?? 1) - 1;
      holders.set(attr, left);
      if (left <= 0) document.documentElement.removeAttribute(attr);
    };
  }, [attr, on]);
}
