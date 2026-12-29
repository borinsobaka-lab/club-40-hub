/**
 * На экране есть шторка, окно или выпадающее меню — открытое или ещё
 * закрывающееся. Они лежат в body, вне своего раздела: если раздел (вкладку)
 * спрятать (`Activity`), доиграть закрытие некому и они остаются на экране в
 * левом верхнем углу. Поэтому такой раздел собирают заново.
 */
export function hasOverlay(): boolean {
  return (
    typeof document !== "undefined" &&
    !!document.querySelector(
      ':is([role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"])[data-state]',
    )
  );
}
