import { queryOptions, useQueries, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useClientStudioId } from "@/hooks/use-client-studio";
import { useViewedStudios } from "@/hooks/use-viewed-studio";
import { groupContacts, type StudioContact } from "@/lib/studio-selection";
import { type Translator, currentT } from "@/i18n";

export type ClubSettings = {
  write_url: string | null;
  call_url: string | null;
  cancel_booking_minutes: number;
};

const DEFAULTS: ClubSettings = {
  write_url: null,
  call_url: null,
  cancel_booking_minutes: 180,
};

// «Контакты и правила» — у каждой студии свои (feedback_url с 2026-10-15 не
// читается: «Фидбэк» — своя форма, routes/feedback.tsx): studio_app_settings
// (db/migrations/2026-10-11_zzzzzzzzzz_app_content_by_studio.sql, правятся в
// админке). Строки нет (новая студия) — значения по умолчанию. Клиент без
// карточки (студия неизвестна) — прежний общий синглтон club_settings.
// Ошибку пробрасываем: раньше сбой запроса превращался в DEFAULTS и
// кэшировался до перезагрузки страницы (без быстрых действий и с чужим
// дедлайном отмены). Кэш — React Query по студии (настройки меняются редко,
// а читают их главная и расписание).
async function fetchSettings(studioId: string | null): Promise<ClubSettings> {
  const columns = "write_url, call_url, cancel_booking_minutes";
  const { data, error } = studioId
    ? await supabase
        .from("studio_app_settings")
        .select(columns)
        .eq("studio_id", studioId)
        .maybeSingle()
    : await supabase.from("club_settings").select(columns).eq("id", true).maybeSingle();
  if (error) throw error;
  return data ? { ...DEFAULTS, ...data } : DEFAULTS;
}

function settingsQuery(studioId: string | null, enabled: boolean) {
  return queryOptions({
    queryKey: ["club-settings", studioId],
    queryFn: () => fetchSettings(studioId),
    enabled,
    staleTime: 5 * 60_000,
  });
}

/** Настройки своей студии клиента — срок отмены его записей. */
export function useClubSettings(): ClubSettings {
  const { studioId, studioReady } = useClientStudioId();
  const { data } = useQuery(settingsQuery(studioId, studioReady));
  // При ошибке — значения по умолчанию; следующее монтирование попробует снова.
  return data ?? DEFAULTS;
}

/**
 * «Написать» и «Позвонить» выбранных студий без повторов: одна ссылка —
 * переходим сразу, несколько — спрашиваем, куда (components/contact-chooser.tsx).
 */
export function useStudioContacts(): { write: StudioContact[]; call: StudioContact[] } {
  const { studioIds, studioReady } = useViewedStudios();
  const ids = studioIds.length > 0 ? studioIds : [null];
  const results = useQueries({ queries: ids.map((id) => settingsQuery(id, studioReady)) });
  const rows = (field: "write_url" | "call_url") =>
    ids.map((id, i) => ({ studioId: id ?? "", url: results[i].data?.[field] ?? null }));
  return { write: groupContacts(rows("write_url")), call: groupContacts(rows("call_url")) };
}

/** «3ч», «1ч 30мин», «45мин» — срок отмены записи. t — переводчик экрана (useT()). */
export function formatCancelDeadline(minutes: number, t: Translator = currentT()): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return t("{h}ч {m}мин", { h, m });
  if (h) return t("{h}ч", { h });
  return t("{m}мин", { m });
}
