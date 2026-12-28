import { Link } from "@tanstack/react-router";
import { railBadgeLabel, useRailEntries, type RailEntry } from "@/hooks/use-rail-entries";
import { ADMIN_SECTIONS, SECTIONS, type RailSection } from "@/lib/nav-sections";
import { cn } from "@/lib/utils";
import { RailSkeleton } from "@/components/skeletons";
import { RailAccount } from "@/components/rail-account";
import { CountBadge } from "@/components/ui/status-chip";

function RailItem({
  section,
  active,
  badge,
}: {
  section: RailSection;
  active: boolean;
  /** Счётчик на иконке («Клуб» — неотработанные заявки клиентов). */
  badge?: number;
}) {
  const content = (
    <>
      {/*
        Свечение за иконкой: у обычного раздела белое и только при
        наведении — как у пунктов меню; у активного разноцветное
        (rail-glow в styles.css), а иконка белая BoldDuotone.
      */}
      <span
        className={cn(
          "relative isolate inline-flex shrink-0 text-white",
          active
            ? "rail-glow"
            : "before:absolute before:-inset-1 before:-z-10 before:rounded-full before:bg-current before:opacity-0 before:blur-[6px] before:transition-opacity before:duration-200 group-hover/rail:before:opacity-45 pointer-coarse:before:hidden",
        )}
      >
        <section.icon active={active} className="size-5" />
        {!!badge && (
          <CountBadge
            count={badge}
            aria-hidden
            className="absolute -top-2 -right-3 min-w-4 px-1 leading-4 ring-2 ring-rail"
          />
        )}
      </span>
      <span
        className={cn(
          "line-clamp-2 w-full text-center text-[11px] leading-tight break-words",
          "hyphens-manual",
          active ? "font-semibold text-white" : "font-medium text-white/70",
        )}
      >
        {section.title}
      </span>
    </>
  );
  const itemClass =
    "flex w-full flex-col items-center gap-1 rounded-lg py-2 outline-none focus-visible:ring-2 focus-visible:ring-white/40 active:bg-white/10";

  if (!section.url) {
    return (
      <div
        aria-disabled="true"
        title="Скоро"
        className={cn(itemClass, "cursor-default opacity-40")}
      >
        {content}
      </div>
    );
  }
  return (
    <Link
      to={section.url}
      title={section.fullTitle}
      // Счётчик внутри ссылки aria-label глушит — число добавляем сюда.
      aria-label={
        badge ? `${section.fullTitle}, ${railBadgeLabel(section.key)}: ${badge}` : section.fullTitle
      }
      aria-current={active ? "page" : undefined}
      className={cn(itemClass, "group/rail")}
    >
      {content}
    </Link>
  );
}

/**
 * Рейка разделов — узкая колонка слева от бокового меню: иконка и подпись
 * под ней. Меню справа — пункты клуба («Клуб» — всё, что относится к
 * студии, и общие для студий «Сотрудники») или своё меню раздела
 * («Мобильное приложение», «База знаний», «Управление») — общее для всех
 * студий.
 *
 * На широком экране закреплена — видна всегда (решение владельца 2026-12-28).
 * На телефоне рейки нет — разделы в нижней панели (mobile-nav.tsx).
 */
export function AppRail() {
  const { activeKey, main, admin } = useRailEntries();

  // Пока права грузятся — скелетоны на месте разделов: иначе рейка сначала
  // пустая, а потом разделы «выпрыгивают».
  const renderGroup = (sections: RailSection[], entries: RailEntry[] | null) =>
    !entries ? (
      <RailSkeleton items={sections.filter((s) => !s.hidden).length} />
    ) : (
      entries.map(({ section, badge }) => (
        <RailItem
          key={section.key}
          section={section}
          active={section.key === activeKey}
          badge={badge}
        />
      ))
    );

  return (
    <nav
      aria-label="Разделы"
      className="sidebar-scroll flex w-(--rail-width) shrink-0 flex-col overflow-y-auto border-r border-white/10 bg-rail px-1 py-4"
    >
      {/*
          Рабочие разделы стоят по центру высоты. my-auto, а не
          justify-center: когда разделов станет больше высоты экрана,
          justify-center обрезал бы верхние без возможности прокрутить к ним.
        */}
      <div className="my-auto flex w-full flex-col items-center gap-1">
        {renderGroup(SECTIONS, main)}
      </div>
      {/* Внизу: «Управление» и в самом низу — кто вошёл (аватарка, по нажатию — выход). */}
      <div className="flex w-full flex-col items-center gap-1 border-t border-white/10 pt-2">
        {renderGroup(ADMIN_SECTIONS, admin)}
        <RailAccount />
      </div>
    </nav>
  );
}
