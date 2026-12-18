import { useEffect, useRef } from "react";

/** Что не двигает доску: по этим элементам нажатие — их собственное действие. */
const INTERACTIVE =
  "button, a, input, textarea, select, label, [role='button'], [contenteditable='true'], [draggable='true'], [data-no-drag-scroll]";

/** Сколько пикселей мыши — ещё щелчок, дальше — прокрутка доски. */
const THRESHOLD = 4;

/**
 * Прокрутка вбок нажатием и движением мыши (как «рука» в Trello): у мыши на
 * Windows горизонтальной прокрутки нет, а на Mac так удобнее тачпада.
 * Только левая кнопка и только по пустому месту — нажатие по карточке,
 * кнопке или полю остаётся их действием (карточку переносит drag-and-drop).
 *
 * События мыши, а не pointer: так одинаково в Chrome, Safari, Firefox и
 * Edge. Нажатие по пустому месту гасится (`preventDefault`) — иначе браузер
 * начинал выделять текст, и в Safari прокрутка выделением тянула доску
 * обратно. Касание прокручивает доску как раньше, само.
 */
export function useDragScroll<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let pressed = false;
    let panning = false;
    let startX = 0;
    let startScroll = 0;

    const swallowClick = (e: MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();
    };

    const onMove = (e: MouseEvent) => {
      if (!pressed) return;
      // Кнопку отпустили за пределами окна — mouseup не пришёл.
      if ((e.buttons & 1) === 0) {
        onUp();
        return;
      }
      const dx = e.clientX - startX;
      if (!panning) {
        if (Math.abs(dx) < THRESHOLD) return;
        panning = true;
        document.documentElement.classList.add("drag-scrolling");
      }
      e.preventDefault();
      el.scrollLeft = startScroll - dx;
    };

    const onUp = () => {
      if (!pressed) return;
      pressed = false;
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("mouseup", onUp, true);
      if (panning) {
        panning = false;
        document.documentElement.classList.remove("drag-scrolling");
        // После прокрутки щелчок не должен открыть то, над чем отпустили.
        window.addEventListener("click", swallowClick, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", swallowClick, { capture: true }), 0);
      }
    };

    const onDown = (e: MouseEvent) => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      if (el.scrollWidth <= el.clientWidth) return;
      const target = e.target as Element | null;
      if (!target || target.closest(INTERACTIVE)) return;
      // Полоса прокрутки самой доски или колонки — пусть работает как обычно.
      if (target === el && e.offsetY > el.clientHeight) return;
      e.preventDefault();
      window.getSelection()?.removeAllRanges();
      pressed = true;
      startX = e.clientX;
      startScroll = el.scrollLeft;
      window.addEventListener("mousemove", onMove, true);
      window.addEventListener("mouseup", onUp, true);
    };

    el.addEventListener("mousedown", onDown);
    return () => {
      el.removeEventListener("mousedown", onDown);
      onUp();
    };
  }, []);

  return ref;
}
