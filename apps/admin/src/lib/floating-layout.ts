/**
 * Плавающий правый нижний угол рабочей области (AdminShell и болванка
 * ShellSkeleton): действия страницы (FloatingActions). Запас снизу под угол —
 * `.admin-main` в styles.css.
 */
export const FLOATING_STACK_CLASS =
  "pointer-events-none fixed right-4 bottom-[calc(1rem+var(--mobile-tabbar-h,0px))] z-40 flex max-w-[calc(100vw-2rem)] flex-col items-end gap-3 sm:right-6 sm:bottom-[calc(1.5rem+var(--mobile-tabbar-h,0px))] lg:right-8 lg:bottom-8";
