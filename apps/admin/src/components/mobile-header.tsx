import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Шапка раздела на телефоне (до md; решение владельца 2026-12-28, перенесена
 * из портала LadyFitPro): серая часть сверху — слева название раздела и сразу
 * за ним «Обновить» простой иконкой, справа кнопки раздела («Справка», тема базы
 * знаний); ниже, где нужно, — поиск. Серая часть закреплена: содержимое
 * раздела лежит на «листе» со скруглённым верхом и при прокрутке наезжает на
 * неё (AdminShell: шапка — sticky внутри .admin-main, лист — `.admin-sheet`
 * выше по z-index). «Рабочий день» и меню — в нижней панели (MobileTabBar).
 */

/** Кнопка шапки — только иконка, без кружка-подложки. */
export const MOBILE_HEADER_ICON =
  "relative inline-flex size-10 shrink-0 items-center justify-center rounded-full text-foreground/80 outline-none transition-colors active:text-foreground focus-visible:ring-2 focus-visible:ring-ring [-webkit-tap-highlight-color:transparent] [&_svg]:size-6";

export function MobileHeader({
  title,
  refreshing,
  onRefresh,
  extras,
  below,
  after,
}: {
  title: string;
  refreshing: boolean;
  onRefresh: () => void;
  /** Кнопки раздела справа («Справка», тема базы знаний). */
  extras?: ReactNode;
  /** Вторая строка: поиск. */
  below?: ReactNode;
  /** Третья строка: вкладки баз знаний. */
  after?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-0 shrink-0 bg-mobile-header pb-3 text-foreground md:hidden">
      <div className="flex h-14 items-center gap-1 pr-2 pl-4">
        <h1
          className="min-w-0 truncate text-xl leading-tight font-semibold text-foreground/75"
          title={title}
        >
          {title}
        </h1>
        <button
          type="button"
          className={cn(MOBILE_HEADER_ICON, "tap-area -ml-1 size-8 [&_svg]:size-4")}
          aria-label={refreshing ? "Обновляется…" : "Обновить"}
          aria-busy={refreshing}
          disabled={refreshing}
          onClick={onRefresh}
        >
          <RefreshCw className={cn("text-muted-foreground", refreshing && "animate-spin")} />
        </button>
        {extras && <div className="ml-auto flex shrink-0 items-center gap-0.5">{extras}</div>}
      </div>
      {after && <div className="flex px-3 pb-3">{after}</div>}
      {below && <div className="flex items-center gap-2 px-3 pb-3">{below}</div>}
    </header>
  );
}
