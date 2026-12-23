import { useEffect, useRef, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { useAdminAccess } from "@/hooks/use-admin-access";
import { useActiveStudioId } from "@/hooks/use-active-studio";
import { useClubRequestsBadge } from "@/hooks/use-client-requests";
import {
  ADMIN_SECTIONS,
  MANAGE_GROUPS,
  SECTIONS,
  canOpenPath,
  railSectionKey,
  type RailSection,
  type RailSectionKey,
} from "@/lib/nav-sections";
import { canOpenRail, hasRight } from "@/lib/admin-access";
import { useUnreadConversations } from "@/lib/crm/data";
import { cn } from "@/lib/utils";
import { RailSkeleton } from "@/components/skeletons";
import { RailAccount } from "@/components/rail-account";
import { RailStrip } from "@/components/rail-strip";
import { CountBadge } from "@/components/ui/status-chip";

function RailItem({
  section,
  active,
  badge,
  onNavigate,
  onPreview,
}: {
  section: RailSection;
  active: boolean;
  /** Счётчик на иконке («Клуб» — неотработанные заявки клиентов). */
  badge?: number;
  onNavigate?: () => void;
  /** Телефон: вместо перехода показать меню раздела (см. AppRail). */
  onPreview?: (key: RailSectionKey) => void;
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
        badge
          ? `${section.fullTitle}, ${section.key === "academy" ? "ждут внимания" : section.key === "crm" ? "непрочитанных диалогов" : "новых заявок"}: ${badge}`
          : section.fullTitle
      }
      aria-current={active ? "page" : undefined}
      className={cn(itemClass, "group/rail")}
      onClick={(event) => {
        if (onPreview) {
          event.preventDefault();
          onPreview(section.key);
        }
        onNavigate?.();
      }}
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
 * На широком экране рейка свёрнута (`collapsed`, решение владельца
 * 2026-12-23): видна полоска RailStrip, а сама рейка выезжает поверх меню при
 * наведении или когда в неё пришёл фокус с клавиатуры. Всё — в CSS
 * (`.rail-dock` / `.rail-panel` в styles.css): рейка смонтирована всегда,
 * открытие — сдвиг готового слоя, без состояния React и без пересчёта
 * раскладки страницы.
 */
export function AppRail({
  collapsed = false,
  onNavigate,
  activeKey: activeKeyProp,
  onPreview,
}: {
  /** Свёрнута в полоску, разворачивается наведением; в шторке — нет. */
  collapsed?: boolean;
  onNavigate?: () => void;
  /** Раздел, чьё меню сейчас показано, если это не раздел открытой страницы. */
  activeKey?: RailSectionKey;
  /**
   * Шторка на телефоне: нажатие на раздел не открывает его первую страницу, а
   * только показывает его меню — страница грузится один раз, когда выбран
   * пункт. «База знаний» открывается переходом, как на широком экране:
   * её меню — дерево открытой базы.
   */
  onPreview?: (key: RailSectionKey) => void;
}) {
  const pathname = useRouterState({ select: (router) => router.location.pathname });
  const activeKey = activeKeyProp ?? railSectionKey(pathname);
  const access = useAdminAccess();
  const studioId = useActiveStudioId();
  const openRequests = useClubRequestsBadge();
  // CRM: диалоги с непрочитанными сообщениями.
  const crmUnread = useUnreadConversations(
    hasRight(access, "crm.view") || hasRight(access, "crm.manage"),
  );

  // Разделы, закрытые сотруднику в «Доступах», не показываем; заготовки без
  // url — как есть. «Клуб» виден, если открыт раздел рейки, — даже когда
  // в активной студии ему не открыт ни один пункт (студию можно сменить), —
  // или «Сотрудники»: они в меню клуба.
  const visible = (section: RailSection) =>
    !section.hidden &&
    (!section.url ||
      (!!access &&
        (section.key === "club"
          ? canOpenPath(access, null, section.url) || canOpenRail(access, "staff")
          : canOpenPath(access, studioId, section.url))));

  // «Управление» ведёт на первую открытую страницу своего меню: не
  // владельцу «Знания» и «Доступы» закрыты, остаются «Клубы».
  const withUrl = (section: RailSection): RailSection => {
    if (section.key !== "manage" || !access) return section;
    const url = MANAGE_GROUPS.flatMap((g) => g.items.map((i) => i.url)).find((u) =>
      canOpenPath(access, studioId, u),
    );
    return { ...section, url: url ?? section.url };
  };

  const badgeOf = (key: RailSectionKey): number =>
    key === "club"
      ? openRequests
      : key === "academy"
        ? (access?.academy?.my_open ?? 0) + (access?.academy?.to_review ?? 0)
        : key === "crm"
          ? crmUnread
          : 0;
  const attention = SECTIONS.some((s) => visible(s) && badgeOf(s.key) > 0);

  // Пока права грузятся — скелетоны на месте разделов: иначе рейка сначала
  // пустая, а потом разделы «выпрыгивают».
  const renderGroup = (sections: RailSection[]) =>
    !access ? (
      <RailSkeleton items={sections.filter((s) => !s.hidden).length} />
    ) : (
      sections
        .map(withUrl)
        .filter(visible)
        .map((section) => (
          <RailItem
            key={section.key}
            section={section}
            active={section.key === activeKey}
            badge={badgeOf(section.key)}
            onNavigate={onNavigate}
            onPreview={section.key === "kb" ? undefined : onPreview}
          />
        ))
    );

  const nav = (
    <nav
      aria-label="Разделы"
      className={cn(
        "sidebar-scroll flex w-(--rail-width) shrink-0 flex-col overflow-y-auto border-r border-white/10 bg-rail px-1 py-4",
        collapsed && "rail-panel",
      )}
    >
      {/*
        Рабочие разделы стоят по центру высоты. my-auto, а не
        justify-center: когда разделов станет больше высоты экрана,
        justify-center обрезал бы верхние без возможности прокрутить к ним.
      */}
      <div className="my-auto flex w-full flex-col items-center gap-1">{renderGroup(SECTIONS)}</div>
      {/* Внизу: «Управление» и в самом низу — кто вошёл (аватарка, по нажатию — выход). */}
      <div className="flex w-full flex-col items-center gap-1 border-t border-white/10 pt-2">
        {renderGroup(ADMIN_SECTIONS)}
        <RailAccount />
      </div>
    </nav>
  );
  if (!collapsed) return nav;
  return <RailDock attention={attention}>{nav}</RailDock>;
}
