import { useEffect, useRef } from "react";

/** Что не двигает доску: по этим элементам нажатие — их собственное действие. */
const INTERACTIVE =
  "button, a, input, textarea, select, label, [role='button'], [contenteditable='true'], [draggable='true'], [data-no-drag-scroll]";

/** Сколько пикселей мыши — ещё щелчок, дальше — прокрутка доски. */
const THRESHOLD = 4;

/**
 * Прокрутка вбок нажатием и движением мыши (как «рука» в Trello): на Mac
 * доску листают тачпадом, у мыши на Windows горизонтальной прокрутки нет.
 * Только мышь, только левая кнопка и только по пустому месту — нажатие по
 * карточке, кнопке или полю остаётся их действием (карточку переносит
 * drag-and-drop). Тачпад, касание и колесо работают как раньше.
 */
export function useDragScroll<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let pointerId: number | null = null;
    let startX = 0;
    let startScroll = 0;
    let panning = false;

    const stop = () => {
      if (pointerId !== null && el.hasPointerCapture(pointerId)) {
        el.releasePointerCapture(pointerId);
      }
      pointerId = null;
      if (panning) {
        panning = false;
        el.style.removeProperty("cursor");
        document.body.style.removeProperty("user-select");
        // После прокрутки щелчок не должен открыть то, над чем отпустили.
        const swallow = (e: MouseEvent) => {
          e.stopPropagation();
          e.preventDefault();
        };
        window.addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
      }
    };

    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      if (el.scrollWidth <= el.clientWidth) return;
      const target = e.target as Element | null;
      if (target?.closest(INTERACTIVE)) return;
      pointerId = e.pointerId;
      startX = e.clientX;
      startScroll = el.scrollLeft;
    };

    const onMove = (e: PointerEvent) => {
      if (pointerId !== e.pointerId) return;
      const dx = e.clientX - startX;
      if (!panning) {
        if (Math.abs(dx) < THRESHOLD) return;
        panning = true;
        el.setPointerCapture(e.pointerId);
        el.style.cursor = "grabbing";
        document.body.style.userSelect = "none";
        window.getSelection()?.removeAllRanges();
      }
      e.preventDefault();
      el.scrollLeft = startScroll - dx;
    };

    const onUp = (e: PointerEvent) => {
      if (pointerId === e.pointerId) stop();
    };

    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("lostpointercapture", onUp);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("lostpointercapture", onUp);
      stop();
    };
  }, []);

  return ref;
}
