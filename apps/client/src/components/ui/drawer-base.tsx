import {
  forwardRef,
  useCallback,
  useLayoutEffect,
  useRef,
  type ComponentPropsWithoutRef,
  type ComponentRef,
} from "react";
import { Drawer as Vaul } from "vaul";

import { useOverlayMark } from "@/lib/overlay-mark";

/**
 * Основа всех шторок приложения (решение владельца 2026-12-29: шторки
 * выезжают без подтормаживания). Шторку берут отсюда, не из `vaul`:
 *
 * - пока шторка на экране, под ней ничего не пересчитывается и не рисуется
 *   (`lib/overlay-mark.ts`): стоят огоньки шапки, выключено размытие меню,
 *   страница не меняет стили целиком;
 * - содержимое догрузилось и высота изменилась — край шторки переезжает
 *   плавно, а не прыгает (`useSmoothHeight`);
 * - скорость и кривая — в `styles.css` («Шторки»).
 */
type RootProps = ComponentPropsWithoutRef<typeof Vaul.Root>;

// noBodyStyles: страница сама не прокручивается (прокрутка внутри экранов),
// закреплять body не нужно — это лишняя перевёрстка всей страницы.
function Root(props: RootProps) {
  return <Vaul.Root noBodyStyles {...props} />;
}

function NestedRoot(props: RootProps) {
  return <Vaul.NestedRoot noBodyStyles {...props} />;
}

const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

/**
 * Шторка прижата к низу: подросло содержимое — верхний край прыгал вверх.
 * Ставим её туда, где край был, и плавно доводим до нового места. Свойство
 * `translate` складывается с `transform`, которым шторку двигает vaul.
 */
function useSmoothHeight() {
  const observer = useRef<ResizeObserver | null>(null);
  return useCallback((el: HTMLElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el || typeof ResizeObserver === "undefined") return;
    let last: number | null = null;
    observer.current = new ResizeObserver(() => {
      const height = el.offsetHeight;
      const delta = last === null ? 0 : height - last;
      last = height;
      if (Math.abs(delta) < 4 || el.dataset.state !== "open") return;
      // Клавиатура и перетаскивание пальцем двигают шторку сами.
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "")) return;
      if (el.classList.contains("vaul-dragging")) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      // Ниже шторки — запас её цвета на половину экрана (styles.css).
      const from = Math.max(delta, -window.innerHeight / 2);
      el.animate([{ translate: `0 ${from}px` }, { translate: "0 0" }], {
        duration: 320,
        easing: EASE,
      });
    });
    observer.current.observe(el);
  }, []);
}

const Content = forwardRef<
  ComponentRef<typeof Vaul.Content>,
  ComponentPropsWithoutRef<typeof Vaul.Content>
>(function DrawerContent({ children, ...props }, ref) {
  const smooth = useSmoothHeight();
  const setRef = useCallback(
    (el: HTMLDivElement | null) => {
      smooth(el);
      if (typeof ref === "function") ref(el);
      else if (ref) ref.current = el;
    },
    [smooth, ref],
  );
  return (
    <Vaul.Content ref={setRef} {...props}>
      <Mark />
      {children}
    </Vaul.Content>
  );
});

/** Внутри Content: на экране, пока шторка открыта и ещё закрывается. */
function Mark() {
  const ref = useRef<HTMLSpanElement>(null);
  const setClosing = useOverlayMark("drawer");
  useLayoutEffect(() => {
    const box = ref.current?.closest<HTMLElement>("[data-vaul-drawer]");
    if (!box) return;
    const watch = new MutationObserver(() => setClosing(box.dataset.state === "closed"));
    watch.observe(box, { attributes: true, attributeFilter: ["data-state"] });
    return () => watch.disconnect();
  }, [setClosing]);
  return <span ref={ref} hidden />;
}

export const Drawer = {
  Root,
  NestedRoot,
  Content,
  Portal: Vaul.Portal,
  Overlay: Vaul.Overlay,
  Title: Vaul.Title,
  Description: Vaul.Description,
  Trigger: Vaul.Trigger,
  Close: Vaul.Close,
};
