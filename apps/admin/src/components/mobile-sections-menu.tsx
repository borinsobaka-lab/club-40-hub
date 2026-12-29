/**
 * Меню админки на телефоне (решение владельца 2026-12-28, перенос из портала
 * LadyFitPro): сверху — кто вошёл (окно «Мой аккаунт»), под ним выбор клуба
 * и «Чек-лист» рабочего дня (решение владельца 2026-12-29), ниже — все открытые разделы
 * строками (иконка на плашке, название, счётчик, шеврон). Нажатие на раздел
 * раскрывает его подразделы прямо в списке — то же меню второго уровня, что
 * на компьютере справа от рейки (`renderMenu` из `AppSidebar`). Раздел, где
 * стоишь, раскрыт сразу. Открывают меню круглая кнопка «Меню» и повторное
 * нажатие на раздел в нижней панели (components/mobile-nav.tsx).
 */
import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { CountBadge } from "@/components/ui/status-chip";
import { StudioSwitcher } from "@/components/studio-switcher";
import { WorkdayButton } from "@/components/workday/workday-button";
import { AccountAvatar, useAccountDialog } from "@/components/rail-account";
import { railBadgeLabel, useRailEntries } from "@/hooks/use-rail-entries";
import type { RailSectionKey } from "@/lib/nav-sections";
import { runningVersion } from "@/lib/running-version";
import { MenuSkeleton } from "@/components/skeletons";
import { cn } from "@/lib/utils";

export function MobileSectionsMenu({
  currentKey,
  renderMenu,
  onClose,
}: {
  currentKey: RailSectionKey;
  renderMenu: (key: RailSectionKey) => ReactNode;
  /** Закрыть меню: открывают окно чек-листа. */
  onClose: () => void;
}) {
  const { main, admin, hiddenCurrent } = useRailEntries();
  const { name, src, open: openAccount, dialog } = useAccountDialog();
  const [expanded, setExpanded] = useState<Set<RailSectionKey>>(() => new Set([currentKey]));
  // Перешли в другой раздел — раскрыт он, остальные свёрнуты.
  useEffect(() => setExpanded(new Set([currentKey])), [currentKey]);

  const toggle = (key: RailSectionKey) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // Скрытый из рейки раздел, открытый по ссылке, — первым: другого пути к его
  // меню на телефоне нет.
  const entries =
    main && admin ? [...(hiddenCurrent ? [hiddenCurrent] : []), ...main, ...admin] : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Кто вошёл (окно «Мой аккаунт», там и выход); справа место под крестик шторки. */}
      <div className="flex shrink-0 items-center gap-3 pt-1 pr-13 pb-3 pl-4">
        <button
          type="button"
          onClick={openAccount}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left outline-none select-none focus-visible:ring-2 focus-visible:ring-white/40 active:bg-white/10 [-webkit-tap-highlight-color:transparent]"
        >
          <AccountAvatar name={name} src={src} className="size-11 ring-2 ring-white/20" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold text-white">{name || "Сотрудник"}</span>
            <span className="block text-xs text-white/55">
              Мой аккаунт · версия {runningVersion()}
            </span>
          </span>
        </button>
      </div>
      {dialog}
      {/* Клуб — на всю свободную ширину; «Чек-листа» нет, кому он не открыт. */}
      <div className="flex shrink-0 items-center gap-2 border-b border-white/10 px-4 pb-3 [&>div]:flex-1">
        <StudioSwitcher triggerClassName="w-full max-md:h-11 border-white/15 bg-white/5 text-white focus-visible:bg-white/10 [&>svg]:text-white" />
        <WorkdayButton menu onOpen={onClose} />
      </div>

      <nav aria-label="Разделы" className="sidebar-scroll min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {!entries && <MenuSkeleton />}
        {entries?.map(({ section, badge }) => {
          const key = section.key;
          const open = expanded.has(key);
          const current = key === currentKey;
          const title = section.title.replaceAll("\u00AD", "");
          return (
            <div key={key} className="border-b border-white/[0.07] last:border-b-0">
              <button
                type="button"
                aria-expanded={open}
                aria-label={badge ? `${title}, ${railBadgeLabel(key)}: ${badge}` : title}
                onClick={() => toggle(key)}
                className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left outline-none select-none focus-visible:ring-2 focus-visible:ring-white/40 active:bg-white/10 [-webkit-tap-highlight-color:transparent]"
              >
                <span
                  className={cn(
                    "relative isolate inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-white",
                    current ? "bg-white/[0.12]" : "bg-white/[0.08]",
                  )}
                >
                  {/* У открытого раздела — залитая иконка и разноцветное
                      свечение за ней, как в рейке (rail-glow). */}
                  <span className={cn("relative isolate inline-flex", current && "rail-glow")}>
                    <section.icon active={current} className="size-5" />
                  </span>
                </span>
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate text-base",
                    current ? "font-semibold text-white" : "font-medium text-white/85",
                  )}
                >
                  {title}
                </span>
                {!!badge && (
                  <CountBadge count={badge} aria-hidden className="min-w-5 px-1.5 leading-5" />
                )}
                <ChevronDown
                  aria-hidden
                  className={cn(
                    "size-4 shrink-0 text-white/50 transition-transform duration-200",
                    open && "rotate-180",
                  )}
                />
              </button>
              {/* Подразделы — на тоне темнее, как меню рядом с рейкой на
                  компьютере (решение владельца 2026-12-19). */}
              {open && (
                <div className="mx-1 mb-2 rounded-xl border border-white/[0.06] bg-rail p-1.5">
                  {renderMenu(key)}
                </div>
              )}
            </div>
          );
        })}
      </nav>
    </div>
  );
}
