import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { ControlSale } from "@/lib/dashboard-control";
import { loadClassEntries } from "@/lib/dashboard-data";
import {
  awayClients,
  awayWindow,
  type AwayClient,
  type CoachMeeting,
  type CoachVisit,
} from "@/lib/manager/coach";
import { unwrap } from "@/lib/query";

/** Загрузка и запись раздела «Лиза»: посещения, встречи, кого позвать. */

export const coachVisitsQuery = queryOptions({
  queryKey: ["coach_visits"],
  queryFn: () =>
    unwrap<CoachVisit[]>(
      supabase
        .from("coach_visits")
        .select(
          "id, visited_on, trainer_id, trainer_name, studio_id, class_title, marks, good, improve, created_by_name",
        )
        .order("visited_on", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1000),
    ),
  meta: { errorMessage: "Не удалось загрузить посещения" },
});

export const coachMeetingsQuery = queryOptions({
  queryKey: ["coach_meetings"],
  queryFn: () =>
    unwrap<CoachMeeting[]>(
      supabase
        .from("coach_meetings")
        .select("id, held_on, topic, notes, agreements, created_by_name")
        .order("held_on", { ascending: false })
        .limit(500),
    ),
  meta: { errorMessage: "Не удалось загрузить встречи" },
});

/** Тренеры справочника — кого смотрели. */
export const coachTrainersQuery = queryOptions({
  queryKey: ["trainers", "coach"],
  queryFn: () =>
    unwrap<
      { id: string; full_name: string; photo_url: string | null; deactivated_at: string | null }[]
    >(
      supabase
        .from("trainers")
        .select("id, full_name, photo_url, deactivated_at")
        .eq("role", "trainer")
        .order("full_name"),
    ),
  meta: { errorMessage: "Не удалось загрузить тренеров" },
});

type Table = "coach_visits" | "coach_meetings";

/** Правка и удаление под RLS без доступа меняют ноль строк молча — проверяем. */
async function touched(query: PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const rows = await unwrap<unknown[]>(query);
  if (!rows.length) throw new Error("Строка не найдена: обновите страницу");
}

const save = (table: Table, id: string | null, patch: Record<string, unknown>) =>
  id
    ? touched(supabase.from(table).update(patch).eq("id", id).select("id"))
    : unwrap(supabase.from(table).insert(patch));

export const saveVisit = (
  id: string | null,
  patch: Omit<CoachVisit, "id" | "trainer_name" | "created_by_name">,
) => save("coach_visits", id, patch);
export const saveMeeting = (
  id: string | null,
  patch: Omit<CoachMeeting, "id" | "created_by_name">,
) => save("coach_meetings", id, patch);
export const deleteRecord = (table: Table, id: string) =>
  touched(supabase.from(table).delete().eq("id", id).select("id"));

export type AwayRow = AwayClient & { sale: ControlSale };

/** Кого позвать: пропали 14–60 дней назад, а абонемент с тренировками действует. */
export const awayQuery = (clubIds: string[], today: string) =>
  queryOptions({
    queryKey: ["dashboard", clubIds.join(","), "coach-away", today],
    queryFn: async (): Promise<AwayRow[]> => {
      const { from, to } = awayWindow(today);
      const away = awayClients(await loadClassEntries(clubIds, from, to), today, Date.now());
      const sales = new Map<string, ControlSale>();
      const ids = away.map((a) => a.clientId);
      for (let i = 0; i < ids.length; i += 100) {
        const rows = await unwrap<ControlSale[]>(
          supabase
            .from("client_packages_list")
            .select(
              "id, client_id, studio_name, clients, memberships, membership_state, ends_at, balance_left, payments",
            )
            .in("client_id", ids.slice(i, i + 100))
            .eq("membership_state", "active")
            .gt("balance_left", 0)
            .order("id"),
        );
        for (const r of rows)
          if (r.memberships?.kind !== "personal" && !sales.has(r.client_id))
            sales.set(r.client_id, r);
      }
      return away.flatMap((a) => {
        const sale = sales.get(a.clientId);
        return sale ? [{ ...a, sale }] : [];
      });
    },
    staleTime: 60_000,
    meta: { errorMessage: "Не удалось загрузить список клиентов" },
  });
