/**
 * Прокрутка экранов: контейнер каждого — [data-page-scroll] (PageShell).
 * Раздел меню при открытии встаёт наверх сам (PageShell), здесь — остальное.
 */

/** Видимый экран: скрытые разделы (components/section-stack.tsx) — display: none. */
function visibleScroller() {
  return [...document.querySelectorAll<HTMLElement>("[data-page-scroll]")].find(
    (el) => el.offsetParent !== null || el.getClientRects().length > 0,
  );
}

/** Сразу наверх: шаг записи на массаж сменился внутри того же экрана. */
export function resetPageScrollPosition() {
  const el = visibleScroller();
  if (el) el.scrollTop = 0;
}

/** Плавно наверх: нажали в меню на уже открытый раздел. */
export function scrollPageToTop() {
  const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  visibleScroller()?.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
}

// ---- Плавный переезд белого «листа» между экранами ----

let lastSheet: { top: number; at: number } | null = null;

/**
 * Запоминает, где сейчас верх белого «листа», — перед переходом: следующий
 * экран начнёт с этого места и плавно доедет до своего (PageShell). Зовётся
 * по нажатию на ссылку, пока раскладка чистая и замер ничего не стоит.
 */
function rememberSheet() {
  const sheet = visibleScroller()?.querySelector<HTMLElement>("[data-page-sheet]");
  lastSheet = sheet ? { top: sheet.getBoundingClientRect().top, at: performance.now() } : null;
}

/** Где был «лист» прошлого экрана; переход без нажатия или давно — null. */
export function takeLastSheetTop(): number | null {
  const last = lastSheet;
  lastSheet = null;
  return last && performance.now() - last.at < 1500 ? last.top : null;
}

/** Один раз из RootComponent (__root.tsx). */
export function installSheetMemory(): () => void {
  const onClick = (e: MouseEvent) => {
    if (e.target instanceof Element && e.target.closest("a[href]")) rememberSheet();
  };
  document.addEventListener("click", onClick, true);
  return () => document.removeEventListener("click", onClick, true);
}
