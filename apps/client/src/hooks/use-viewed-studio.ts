import { useMemo, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { useClientStudioId } from "@/hooks/use-client-studio";
import { APP_FORMAT } from "@/lib/app-format";
import { parseStoredStudios, resolveStudios, shortStudioNames } from "@/lib/studio-selection";
import { IS_PACKAGES } from "@/lib/terms";
import type { Studio } from "@/hooks/use-studios";
import { useLocalize } from "@/i18n";

/**
 * Студии, которые клиент сейчас смотрит (пакетное приложение, переключатель
 * на главной и в расписании). С 2026-12-28 (решение владельца) отметить можно
 * несколько: живущие рядом с двумя студиями видят общее расписание, новости,
 * услуги, контакты и сотрудников. По умолчанию — студия из карточки клиента
 * («своя»); выбор помнит браузер. Записаться можно в любой студии формата —
 * пакетные студии одна сеть, абонемент действует во всех
 * (db/migrations/2026-10-14_network_guest_visits.sql). Читать данные чужой
 * студии того же формата разрешает
 * db/migrations/2026-10-11_zzzzzzzzzzz_packages_app_studio.sql.
 *
 * Подписочное приложение переключателя не имеет: там всегда своя студия.
 */

const STORAGE_KEY = "base40.viewedStudioIds";
/** До 2026-12-28 — одна студия; читается, пока клиент не выбрал заново. */
const LEGACY_KEY = "base40.viewedStudioId";
const NONE: string[] = [];
const listeners = new Set<() => void>();
let picked: string[] | undefined;

function readPicked(): string[] {
  if (picked !== undefined) return picked;
  try {
    picked =
      typeof window === "undefined"
        ? NONE
        : parseStoredStudios(
            window.localStorage.getItem(STORAGE_KEY),
            window.localStorage.getItem(LEGACY_KEY),
          );
  } catch {
    picked = NONE;
  }
  return picked;
}

/** Пустой список — выбора нет: дальше по карточке клиента. */
export function setViewedStudioIds(ids: string[]) {
  picked = ids;
  try {
    if (ids.length > 0) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
    else window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_KEY);
  } catch {
    // приватный режим — выбор живёт до перезагрузки
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Студии формата приложения — список переключателя (studios читается публично). */
export function useFormatStudios() {
  return useQuery({
    queryKey: ["format-studios", APP_FORMAT],
    queryFn: async (): Promise<Studio[]> => {
      const { data, error } = await supabase
        .from("studios")
        .select(
          "id, name, format, brand_color, logo_url, address, photo_url, google_maps_url, yandex_maps_url, translations",
        )
        .eq("format", APP_FORMAT)
        .order("name");
      if (error) throw error;
      return (data as unknown as Studio[] | null) ?? [];
    },
    enabled: IS_PACKAGES,
    staleTime: 5 * 60_000,
  });
}

export type ViewedStudios = {
  /** Выбранные студии (порядок постоянный); пусто — студия неизвестна (запросы без фильтра). */
  studioIds: string[];
  studioReady: boolean;
  /** Своя студия клиента (карточка clients). */
  homeStudioId: string | null;
  /** Выбрано несколько — у занятий, посещений и сотрудников подписываем студию. */
  multiple: boolean;
};

export function useViewedStudios(): ViewedStudios {
  const { studioId: homeStudioId, studioReady } = useClientStudioId();
  const pickedIds = useSyncExternalStore(subscribe, readPicked, () => NONE);
  const { data: studios } = useFormatStudios();
  return useMemo(() => {
    const studioIds = resolveStudios(
      IS_PACKAGES ? pickedIds : NONE,
      studios?.map((s) => s.id) ?? null,
      homeStudioId,
    );
    return { studioIds, studioReady, homeStudioId, multiple: studioIds.length > 1 };
  }, [pickedIds, studios, homeStudioId, studioReady]);
}

/**
 * Названия студий на языке клиента, без общего начала («Lady Stretch»):
 * подписи у занятий и списки через запятую. joined — в порядке списка студий.
 */
export function useStudioNames() {
  const loc = useLocalize();
  const { data: studios } = useFormatStudios();
  return useMemo(() => {
    const names = shortStudioNames((studios ?? []).map(loc));
    return {
      nameOf: (id: string | null | undefined) => (id && names.get(id)) || null,
      joined: (ids: string[]) =>
        [...names]
          .filter(([id]) => ids.includes(id))
          .map(([, name]) => name)
          .join(", "),
    };
  }, [studios, loc]);
}

/** Название своей студии клиента — на языке клиента. */
export function useHomeStudioName(): string | null {
  const loc = useLocalize();
  const { studioId: homeStudioId } = useClientStudioId();
  const { data: studios = [] } = useFormatStudios();
  return loc(studios.find((s) => s.id === homeStudioId))?.name ?? null;
}
