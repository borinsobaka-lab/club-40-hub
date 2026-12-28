import { useQuery } from "@tanstack/react-query";

import { untypedDb } from "@/lib/untyped-db";

const NONE: string[] = [];

/**
 * «Закрытая запись» студии (решение владельца 2026-11-11, оба приложения):
 * расписание и тренировки видны, но записаться нельзя — карточки не
 * нажимаются, свободных мест не видно, подпись «Запись пока закрыта».
 * Переключатель — «Клубы» админки (`studios.booking_closed`,
 * db/migrations/2026-11-11_zz_studio_booking_closed.sql); граница — в базе
 * (`book_schedule_entry` отвечает `booking_closed`).
 *
 * Отдельный запрос, а не колонка в общих запросах студий: если приложение
 * выйдет раньше миграции, упадёт только он (запись считается открытой), а
 * выбор студии и расписание продолжат работать.
 */
export function useClosedStudios(studioIds: string[]): string[] {
  const { data } = useQuery({
    queryKey: ["studio-booking-closed", studioIds.join(",")],
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await untypedDb
        .from("studios")
        .select("id")
        .in("id", studioIds)
        .eq("booking_closed", true);
      if (error) return [];
      return ((data as { id: string }[] | null) ?? []).map((s) => s.id);
    },
    enabled: studioIds.length > 0,
    staleTime: 60_000,
  });
  return data ?? NONE;
}

/** То же для одной студии (подписочное расписание). */
export function useBookingClosed(studioId: string | null): boolean {
  return useClosedStudios(studioId ? [studioId] : NONE).length > 0;
}
