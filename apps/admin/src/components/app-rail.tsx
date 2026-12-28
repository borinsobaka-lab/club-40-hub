import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { railBadgeLabel, useRailEntries, type RailEntry } from "@/hooks/use-rail-entries";
import { ADMIN_SECTIONS, SECTIONS, type RailSection } from "@/lib/nav-sections";
import { cn } from "@/lib/utils";
import { RailSkeleton } from "@/components/skeletons";
import { RailAccount } from "@/components/rail-account";
import { RailStrip } from "@/components/rail-strip";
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
            : "before:absolute before:-inset-1 before:-z-10 before:rounded-full before:bg-current before:opacity-0 before:blur-[6px] before:transition-opacity before:duration-200 group-hover/rail:before:opacity-45",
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
    "flex w-full flex-col items-center gap-1 rounded-lg py-2 outline-none focus-visible:ring-2 focus-visible:ring-white/40";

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
 * Свёрнутая рейка: полоска и выезжающая из-за края рейка. Наведение и фокус с
 * клавиатуры обслуживает CSS. Здесь — только планшет, где наведения нет:
 * касание полоски открывает рейку (`data-open`), выбор раздела или касание
 * мимо — закрывает. Атрибут ставим прямо в DOM: перерисовывать рейку незачем.
 */
function RailDock({ attention, children }: { attention: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (event: PointerEvent) => {
      const dock = ref.current;
      if (dock && !dock.contains(event.target as Node)) delete dock.dataset.open;
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  return (
    <div
      ref={ref}
      className="rail-dock relative shrink-0"
      onClick={(event) => {
        if ((event.target as Element).closest(".rail-panel a, .rail-panel button"))
          delete event.currentTarget.dataset.open;
      }}
    >
      <RailStrip
        attention={attention}
        onPointerUp={(event) => {
          // Мышь там, где есть наведение, рейку уже открыла.
          if (event.pointerType === "mouse" && window.matchMedia("(hover: hover)").matches) return;
          if (ref.current) ref.current.dataset.open = "";
        }}
      />
      {children}
    </div>
  );
}

/**
 * Рейка разделов — узкая колонка слева от бокового меню: иконка и подпись
 * под ней. Меню справа — пункты клуба («Клуб» — всё, что относится к
 * студии, и общие для студий «Сотрудники») или своё меню раздела
 * («Мобильное приложение», «База знаний», «Управление») — общее для всех
 * студий.
 *
 * На телефоне рейки нет — разделы в нижней панели (mobile-nav.tsx). На
 * широком экране она свёрнута (решение владельца 2026-12-23): видна полоска
 * RailStrip, а сама рейка выезжает поверх меню при наведении или когда в неё
 * пришёл фокус с клавиатуры. Всё — в CSS (`.rail-dock` / `.rail-panel` в
 * styles.css): рейка смонтирована всегда, открытие — сдвиг готового слоя, без
 * состояния React и без пересчёта раскладки страницы.
 */
export function AppRail() {
  const { activeKey, main, admin } = useRailEntries();
  const attention = !!main?.some((e) => e.badge > 0);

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
    <RailDock attention={attention}>
      <nav
        aria-label="Разделы"
        className="rail-panel sidebar-scroll flex w-(--rail-width) shrink-0 flex-col overflow-y-auto border-r border-white/10 bg-rail px-1 py-4"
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
    </RailDock>
  );
}
