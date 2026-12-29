import { useRouterState } from "@tanstack/react-router";
import { useAdminAccess } from "@/hooks/use-admin-access";
import { useActiveStudioId } from "@/hooks/use-active-studio";
import { useClubRequestsBadge } from "@/hooks/use-client-requests";
import { canOpenRail, hasRight } from "@/lib/admin-access";
import { useUnreadConversations } from "@/lib/crm/data";
import {
  ADMIN_SECTIONS,
  AUDIO_ITEMS,
  CRM_URL,
  DASHBOARD_ITEMS,
  MANAGE_GROUPS,
  SCRIPTS_URL,
  SECTIONS,
  canOpenPath,
  railSectionKey,
  type RailSection,
  type RailSectionKey,
} from "@/lib/nav-sections";

export type RailEntry = { section: RailSection; badge: number };

/**
 * Разделы, открытые человеку, со счётчиками: рабочие (`main`) и нижние
 * (`admin` — «Управление»); null — права ещё грузятся. `hiddenCurrent` —
 * скрытый из рейки раздел («Академия», «Аналитика»), если открыт по прямой
 * ссылке. Одни и те же у рейки (AppRail) и у телефона (components/mobile-nav.tsx,
 * mobile-sections-menu.tsx).
 */
export function useRailEntries(): {
  activeKey: RailSectionKey;
  main: RailEntry[] | null;
  admin: RailEntry[] | null;
  hiddenCurrent: RailEntry | null;
} {
  const pathname = useRouterState({ select: (router) => router.location.pathname });
  const activeKey = railSectionKey(pathname);
  const access = useAdminAccess();
  const studioId = useActiveStudioId();
  const openRequests = useClubRequestsBadge();
  // CRM: диалоги с непрочитанными сообщениями.
  const crmUnread = useUnreadConversations(
    hasRight(access, "crm.view") || hasRight(access, "crm.manage"),
  );

  if (!access) return { activeKey, main: null, admin: null, hiddenCurrent: null };

  // Разделы, закрытые сотруднику в «Доступах», не показываем; заготовки без
  // url — как есть. «Клуб» виден, если открыт раздел рейки, — даже когда
  // в активной студии ему не открыт ни один пункт (студию можно сменить), —
  // или «Сотрудники»: они в меню клуба.
  const allowed = (section: RailSection) =>
    !section.url ||
    (section.key === "club"
      ? canOpenPath(access, null, section.url) || canOpenRail(access, "staff")
      : canOpenPath(access, studioId, section.url));

  // «Управление» ведёт на первую открытую страницу своего меню: не
  // владельцу «Знания» и «Доступы» закрыты, остаются «Клубы». «CRM» без права
  // на сделки — на «Скрипты LS» (блок её меню со своим правом).
  const withUrl = (section: RailSection): RailSection => {
    if (section.key === "crm")
      return canOpenPath(access, studioId, CRM_URL) ? section : { ...section, url: SCRIPTS_URL };
    // «Дашборд» старшего тренера — только его раздел; у «Аудиоаналитики»
    // подразделы тоже открываются по одному.
    if (section.key === "dashboard" || section.key === "audio") {
      const items = section.key === "audio" ? AUDIO_ITEMS : DASHBOARD_ITEMS;
      const url = items.map((i) => i.url).find((u) => canOpenPath(access, studioId, u));
      return { ...section, url: url ?? section.url };
    }
    if (section.key !== "manage") return section;
    const url = MANAGE_GROUPS.flatMap((g) => g.items.map((i) => i.url)).find((u) =>
      canOpenPath(access, studioId, u),
    );
    return { ...section, url: url ?? section.url };
  };

  const badgeOf = (key: RailSectionKey): number =>
    key === "club"
      ? openRequests
      : key === "academy"
        ? (access.academy?.my_open ?? 0) + (access.academy?.to_review ?? 0)
        : key === "crm"
          ? crmUnread
          : 0;

  const entry = (section: RailSection): RailEntry => ({ section, badge: badgeOf(section.key) });
  const entries = (sections: RailSection[]) =>
    sections
      .filter((s) => !s.hidden)
      .map(withUrl)
      .filter(allowed)
      .map(entry);
  const hidden = SECTIONS.find((s) => s.hidden && s.key === activeKey);
  return {
    activeKey,
    main: entries(SECTIONS),
    admin: entries(ADMIN_SECTIONS),
    hiddenCurrent: hidden && allowed(hidden) ? entry(hidden) : null,
  };
}

/** Что считает счётчик раздела — для aria-label ссылки. */
export function railBadgeLabel(key: RailSectionKey): string {
  return key === "academy"
    ? "ждут внимания"
    : key === "crm"
      ? "непрочитанных диалогов"
      : "новых заявок";
}
