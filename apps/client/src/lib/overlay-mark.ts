import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * Отметка на `<html>`, пока на экране шторка или окно: стили в `styles.css`
 * («Шторки») останавливают под ними всё лишнее, чтобы телефон рисовал только
 * саму шторку.
 *
 * - `data-overlay` — от открытия до конца анимации закрытия;
 * - `data-overlay-covers` — открыта шторка снизу, она закрывает нижнее меню
 *   (снимается в начале закрытия: меню снова видно).
 */
export type OverlayKind = "drawer" | "dialog";

const present = new Set<object>();
const covering = new Set<object>();

function sync() {
  const root = document.documentElement;
  root.toggleAttribute("data-overlay", present.size > 0);
  root.toggleAttribute("data-overlay-covers", covering.size > 0);
}

/** Из содержимого шторки или окна. Возвращает «началось закрытие». */
export function useOverlayMark(kind: OverlayKind) {
  const key = useRef({});
  // Layout-эффект: раньше, чем Radix в своих эффектах поменяет стили body.
  useLayoutEffect(() => {
    const id = key.current;
    present.add(id);
    if (kind === "drawer") covering.add(id);
    sync();
    return () => {
      covering.delete(id);
      // После уборки Radix: иначе снятие его стилей пересчитало бы страницу.
      requestAnimationFrame(() => {
        present.delete(id);
        sync();
      });
    };
  }, [kind]);
  return useCallback((closing: boolean) => {
    if (closing) covering.delete(key.current);
    else covering.add(key.current);
    sync();
  }, []);
}

/** Внутри окна по центру (Dialog, AlertDialog). */
export function OverlayMark() {
  useOverlayMark("dialog");
  return null;
}
