/**
 * «Массаж» — загрузка и запись (React Query). Читает таблицы massage_* (RLS —
 * право раздела), пишет только RPC massage_* (db/migrations/2026-12-28_zzz_massage.sql).
 * Ключи — ["massage", …]; после записи — useMassageAction: выполняет, обновляет
 * раздел и будит Worker, чтобы письма ушли сразу.
 */
import { useCallback, useState } from "react";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/query";
import {
  addDays,
  tbilisiNow,
  type LText,
  type MassageBooking,
  type MassageCatalog,
  type MassageDay,
  type MassageMembership,
  type MassageReview,
  type MassageService,
  type MassageSettings,
  type MassageSpecialist,
} from "./logic";

export const MASSAGE_KEY = "massage";
/** Сайт записи клиентов — ссылка не менялась. */
export const MASSAGE_SITE = "https://booking.neba.space";
/** Worker сайта записи: по этому адресу он разбирает очередь писем портала. */
const FLUSH_URL = "https://booking-system.borin-sobaka.workers.dev/api/portal/flush";
/** Записи с сайта видны без перезагрузки страницы. */
const LIVE = 60_000;

export async function massageRpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

/** Попросить Worker отправить письма сейчас. Не вышло — их подберёт его cron. */
function flushMail() {
  void fetch(FLUSH_URL, { method: "POST", mode: "no-cors", keepalive: true }).catch(() => {});
}

export type MassageStatus = {
  ready: boolean;
  ready_at: string | null;
  has_key: boolean;
  key_at: string | null;
  key_by: string | null;
  seen_at: string | null;
  manage: boolean;
  can_connect: boolean;
  events_open: number;
  /** Массажист: видит и отмечает только свои сеансы. */
  own: boolean;
  /** Почта входа есть в карточке массажиста. */
  linked: boolean;
};

export const massageStatusQuery = queryOptions({
  queryKey: [MASSAGE_KEY, "status"],
  queryFn: () => massageRpc<MassageStatus | null>("massage_status"),
  meta: { errorMessage: "Не удалось загрузить «Массаж»" },
});

/** Вошёл массажист: свои записи без управления ими. */
export function useMassageOwn(): boolean {
  return useQuery(massageStatusQuery).data?.own ?? false;
}

/** Настройки, услуги и массажисты — и удалённые: на них ссылаются записи. */
export const massageCatalogQuery = queryOptions({
  queryKey: [MASSAGE_KEY, "catalog"],
  queryFn: async (): Promise<MassageCatalog> => {
    const [settings, services, specialists] = await Promise.all([
      // Массажисту настройки закрыты — строки нет.
      unwrap<MassageSettings | null>(supabase.from("massage_settings").select("*").maybeSingle()),
      unwrap<MassageService[]>(supabase.from("massage_services").select("*").order("sort_order")),
      unwrap<MassageSpecialist[]>(
        supabase.from("massage_specialists").select("*").order("sort_order"),
      ),
    ]);
    return { settings, services, specialists };
  },
  // Картинки лежат в самих строках — лишний раз не перезагружаем.
  staleTime: 5 * 60_000,
  meta: { errorMessage: "Не удалось загрузить услуги и массажистов" },
});

const PAGE = 1000;
/** Все записи: из них считаются клиенты, визиты и деньги. */
export const massageBookingsQuery = queryOptions({
  queryKey: [MASSAGE_KEY, "bookings"],
  queryFn: async () => {
    const out: MassageBooking[] = [];
    for (let from = 0; ; from += PAGE) {
      const rows = await unwrap<MassageBooking[]>(
        supabase
          .from("massage_bookings")
          .select("*")
          .order("date")
          .order("start_time")
          .order("id")
          .range(from, from + PAGE - 1),
      );
      out.push(...rows);
      if (rows.length < PAGE) return out;
    }
  },
  refetchInterval: LIVE,
  meta: { errorMessage: "Не удалось загрузить записи на массаж" },
});

/** Рабочие дни показанной недели и двух месяцев вперёд — для выбора времени. */
export const massageDaysQuery = (from: string) => {
  const today = tbilisiNow().date;
  const start = from < today ? from : today;
  const end = addDays(from > today ? from : today, 62);
  return queryOptions({
    queryKey: [MASSAGE_KEY, "days", start, end],
    queryFn: () =>
      unwrap<MassageDay[]>(
        supabase
          .from("massage_days")
          .select("*")
          .gte("date", start)
          .lte("date", end)
          .order("date")
          .limit(PAGE),
      ),
    refetchInterval: LIVE,
    meta: { errorMessage: "Не удалось загрузить расписание массажистов" },
  });
};

export const massageMembershipsQuery = queryOptions({
  queryKey: [MASSAGE_KEY, "memberships"],
  queryFn: () =>
    unwrap<MassageMembership[]>(
      supabase.from("massage_memberships").select("*").order("created_at", { ascending: false }),
    ),
  meta: { errorMessage: "Не удалось загрузить абонементы на массаж" },
});

export const massageReviewsQuery = queryOptions({
  queryKey: [MASSAGE_KEY, "reviews"],
  queryFn: () =>
    unwrap<MassageReview[]>(
      supabase
        .from("massage_reviews")
        .select("id, specialist_id, author_name, rating, text, date")
        .order("date", { ascending: false })
        .order("created_at", { ascending: false }),
    ),
  meta: { errorMessage: "Не удалось загрузить отзывы" },
});

export const massageInvitesQuery = queryOptions({
  queryKey: [MASSAGE_KEY, "invites"],
  queryFn: () =>
    unwrap<{ email: string; last_at: string; count: number }[]>(
      supabase.from("massage_invites").select("*"),
    ),
  meta: { errorMessage: "Не удалось загрузить приглашения" },
});

export type MassageStaff = {
  id: string;
  name: string;
  role: string;
  email: string | null;
  specialist_id: string | null;
};
export const massageStaffQuery = queryOptions({
  queryKey: [MASSAGE_KEY, "staff"],
  queryFn: () => massageRpc<MassageStaff[]>("massage_staff_list"),
  meta: { errorMessage: "Не удалось загрузить получателей писем" },
});

export type MassageGift = {
  client_id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  left_count: number;
  used_count: number;
  booked_count: number;
  ends_at: string | null;
};
/** Подарочные массажи: у кого есть (без списка) или у этих клиентов. */
export const massageGiftsQuery = (clientIds?: string[]) =>
  queryOptions({
    queryKey: [MASSAGE_KEY, "gifts", clientIds ?? "all"],
    queryFn: () =>
      massageRpc<MassageGift[]>("massage_gifts", clientIds ? { p_clients: clientIds } : {}),
    meta: { errorMessage: "Не удалось загрузить подарочные массажи" },
  });

export type MassageClubClient = {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  gifts: number;
};

/** Справочники раздела с поиском по id (имена удалённых тоже находятся). */
export function useMassageCatalog() {
  const { data, isLoading } = useQuery(massageCatalogQuery);
  const specialists = data?.specialists ?? [];
  const services = data?.services ?? [];
  return {
    settings: data?.settings ?? undefined,
    isLoading,
    specialists: specialists.filter((s) => !s.deleted_at),
    services: services.filter((s) => !s.deleted_at),
    specialist: (id: string) => specialists.find((s) => s.id === id),
    service: (id: string) => services.find((s) => s.id === id),
  };
}

/**
 * Действие раздела: RPC, обновление данных, письма, тосты. `run` отдаёт
 * результат или undefined, если не получилось (ошибка уже показана).
 */
export function useMassageAction() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T = unknown>(
      fn: string,
      args: Record<string, unknown>,
      success?: string,
    ): Promise<{ data: T } | undefined> => {
      setBusy(true);
      try {
        const data = await massageRpc<T>(fn, args);
        flushMail();
        // Подарочные массажи видны и в «Абонементах», и в карточке клиента.
        await Promise.all([
          qc.invalidateQueries({ queryKey: [MASSAGE_KEY] }),
          qc.invalidateQueries({ queryKey: ["client_packages_list"] }),
          qc.invalidateQueries({ queryKey: ["client_memberships"] }),
        ]);
        if (success) toast.success(success);
        return { data };
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Не удалось сохранить");
        // Время могли занять с сайта — показываем свежее.
        void qc.invalidateQueries({ queryKey: [MASSAGE_KEY] });
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [qc],
  );
  return { run, busy };
}

/** Копия текстов формы с заменой одного языка. */
export function withText(v: LText, lang: keyof LText, text: string): LText {
  return { ...v, [lang]: text };
}
