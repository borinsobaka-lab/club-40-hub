import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { useActiveStudioId } from "@/hooks/use-active-studio";
import { useStudios, type Studio } from "@/hooks/use-studios";
import { useAdminAccess } from "@/hooks/use-admin-access";
import { hasRight } from "@/lib/admin-access";
import { unwrap } from "@/lib/query";
import type { WorkdayClubDay, WorkdayReport } from "@/lib/workday/team";
import {
  groupWorkday,
  tbilisiNow,
  workdaySummary,
  type WorkdayCheck,
  type WorkdayData,
  type WorkdayItem,
  type WorkdaySection,
  type WorkdayTag,
} from "@/lib/workday/logic";

/** Ключ кэша: ["workday", studioId, day]. После правки — invalidate ["workday"]. */
export const WORKDAY_KEY = "workday";

/**
 * Пункты клуба и отметки за сегодня. Отмечают несколько человек сразу —
 * раз в минуту и при возврате на вкладку список перезапрашивается.
 */
export function useWorkday(studioId: string | null, day: string) {
  return useQuery({
    queryKey: [WORKDAY_KEY, studioId, day],
    queryFn: async (): Promise<WorkdayData> => {
      const [sections, items, checks] = await Promise.all([
        unwrap<WorkdaySection[]>(
          supabase
            .from("workday_sections")
            .select("id, studio_id, title, sort_order")
            .eq("studio_id", studioId!),
        ),
        unwrap<WorkdayItem[]>(
          supabase
            .from("workday_items")
            .select(
              "id, studio_id, section_id, title, details, details_expanded, start_time, due_time, sort_order, tag_ids, requires_result, result_hint",
            )
            .eq("studio_id", studioId!),
        ),
        unwrap<WorkdayCheck[]>(
          supabase
            .from("workday_checks")
            .select("item_id, day, checked_by, checked_by_name, checked_at, result")
            .eq("studio_id", studioId!)
            .eq("day", day),
        ),
      ]);
      return { sections, items, checks };
    },
    enabled: !!studioId,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    meta: { errorMessage: "Не удалось загрузить рабочий день" },
  });
}

export type WorkdayAdmin = { trainer_id: string; full_name: string; photo_url: string | null };

/**
 * Кто сегодня на смене в клубе — администраторы из «Графика» (admin_shifts)
 * на день по Тбилиси; RPC — смены читают только с разделом «Сотрудники».
 */
export function useWorkdayAdmins(studioId: string | null, day: string) {
  return useQuery({
    queryKey: [WORKDAY_KEY, studioId, day, "admins"],
    queryFn: () =>
      unwrap<WorkdayAdmin[]>(supabase.rpc("workday_admins_today", { p_studio: studioId! })),
    enabled: !!studioId,
    staleTime: 5 * 60_000,
    meta: { errorMessage: "Не удалось загрузить смену администратора" },
  });
}

/** Сейчас по Тбилиси; обновляется раз в 30 секунд — «просрочено» загорается само. */
export function useTbilisiClock() {
  const [now, setNow] = useState(() => tbilisiNow());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(tbilisiNow()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** Теги пунктов — общие для всех клубов. */
export function useWorkdayTags(enabled = true) {
  return useQuery({
    queryKey: [WORKDAY_KEY, "tags"],
    queryFn: () =>
      unwrap<WorkdayTag[]>(supabase.from("workday_tags").select("id, name, color").order("name")),
    enabled,
    staleTime: 5 * 60_000,
    meta: { errorMessage: "Не удалось загрузить теги рабочего дня" },
  });
}

/**
 * Кому открыт «Рабочий день» (решение владельца 2026-12-28; то же правило в
 * базе — auth_workday_studio_ids / auth_workday_edit_studio_ids): пока клуб не
 * открыли сотрудникам (workday_settings.staff_visible) — только
 * суперадминистратору. Открыли — видят и отмечают сотрудники клуба, правит и
 * смотрит анализ ещё владелец клуба.
 */
export function useWorkdayAccess(): {
  isSuper: boolean;
  isPending: boolean;
  canView: (studio: Studio) => boolean;
  canManage: (studio: Studio) => boolean;
  staffVisible: (studioId: string) => boolean;
} {
  const access = useAdminAccess();
  const isSuper = hasRight(access, "portal.admin");
  const { data = [], isPending } = useQuery({
    queryKey: [WORKDAY_KEY, "settings"],
    queryFn: () =>
      unwrap<{ studio_id: string; staff_visible: boolean }[]>(
        supabase.from("workday_settings").select("studio_id, staff_visible"),
      ),
    staleTime: 5 * 60_000,
    meta: { errorMessage: "Не удалось загрузить настройки рабочего дня" },
  });
  const staffVisible = (id: string) => data.some((s) => s.studio_id === id && s.staff_visible);
  return {
    isSuper,
    isPending,
    staffVisible,
    canView: (s) => isSuper || staffVisible(s.id),
    canManage: (s) => isSuper || (staffVisible(s.id) && s.roles.includes("owner")),
  };
}

/**
 * Клуб «Рабочего дня» — клуб из шапки (выбор клуба справа): пункты у каждого
 * клуба свои и меняются вместе с ним (решение владельца 2026-10-26). В окне
 * клуб только подписан после даты (2026-11-03), меняют его в шапке. null —
 * клуба нет или раздел в нём закрыт.
 */
export function useWorkdayStudio(): { studio: Studio | null } {
  const { data: all = [] } = useStudios();
  const activeId = useActiveStudioId();
  const { canView } = useWorkdayAccess();
  const active = all.find((s) => s.id === activeId) ?? all[0] ?? null;
  return { studio: active && canView(active) ? active : null };
}

/** Клубы, где сотрудник настраивает «Рабочий день» (страница в «Управлении»). */
export function useWorkdayManagedStudios(): { studios: Studio[]; isPending: boolean } {
  const { data: all = [], isPending } = useStudios();
  const { canManage, isPending: accessPending } = useWorkdayAccess();
  return { studios: all.filter(canManage), isPending: isPending || accessPending };
}

/** День по клубам для «Руководителю»: кто на смене, пункты с состоянием. */
export function useWorkdayTeamDay(studioIds: string[], day: string, today: string) {
  return useQuery({
    queryKey: [WORKDAY_KEY, "team", "day", studioIds.join(","), day],
    queryFn: () =>
      unwrap<WorkdayClubDay[]>(supabase.rpc("workday_day", { p_studios: studioIds, p_day: day })),
    enabled: studioIds.length > 0,
    refetchInterval: day === today ? 60_000 : false,
    refetchOnWindowFocus: true,
    meta: { errorMessage: "Не удалось загрузить рабочий день клубов" },
  });
}

/** Анализ за период: дни × клуб, теги, пункты. */
export function useWorkdayReport(studioIds: string[], from: string, to: string) {
  return useQuery({
    queryKey: [WORKDAY_KEY, "team", "report", studioIds.join(","), from, to],
    queryFn: () =>
      unwrap<WorkdayReport>(
        supabase.rpc("workday_report", { p_studios: studioIds, p_from: from, p_to: to }),
      ),
    enabled: studioIds.length > 0,
    staleTime: 60_000,
    meta: { errorMessage: "Не удалось загрузить анализ администраторов" },
  });
}

/** Блоки, пункты и итог дня выбранного клуба — общий расчёт кнопки и панели. */
export function useWorkdayGroups(studioId: string | null) {
  const now = useTbilisiClock();
  const query = useWorkday(studioId, now.day);
  const groups = useMemo(
    () => (query.data ? groupWorkday(query.data, now.minutes) : []),
    [query.data, now.minutes],
  );
  return { query, now, groups, summary: workdaySummary(groups) };
}
