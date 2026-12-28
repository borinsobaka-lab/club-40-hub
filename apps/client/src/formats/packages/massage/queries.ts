import { queryOptions, type QueryClient } from "@tanstack/react-query";

import { untypedDb } from "@/lib/untyped-db";
import type { MassageBooking, MassageCatalog, MassageMaster, MassageSlots } from "./logic";

/**
 * Массаж в приложении: только RPC базы — они сами проверяют клиента
 * (db/migrations/2026-12-28_zzzzzzzzz_massage_app_booking.sql). Письма шлёт
 * сервер записи NEBA по очереди событий базы — после записи и отмены его
 * будим (sendMassageMail), не ответил — заберёт сам в течение 10 минут.
 */

const MAIL_URL = "https://booking-system.borin-sobaka.workers.dev/api/portal/flush";

function sendMassageMail() {
  void fetch(MAIL_URL, { method: "POST", mode: "no-cors", keepalive: true }).catch(() => {});
}

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await untypedDb.rpc(name, args);
  if (error) throw error;
  return data as T;
}

/**
 * Услуги и массажисты; null — массаж ещё не подключён или нет карточки.
 * Отключённых массажистов в приложении нет (решение владельца 2026-12-28).
 */
export const massageCatalogQuery = (userId: string | null) =>
  queryOptions({
    queryKey: ["massage-catalog", userId],
    queryFn: async (): Promise<MassageCatalog | null> => {
      const cat = await rpc<
        | (Omit<MassageCatalog, "specialists"> & {
            specialists: (MassageMaster & { inactive?: boolean })[];
          })
        | null
      >("massage_app_catalog");
      return cat && { ...cat, specialists: cat.specialists.filter((m) => !m.inactive) };
    },
    enabled: !!userId,
    staleTime: 10 * 60_000,
    // Фото — внутри ответа, сотни килобайт: на диск телефона не пишем.
    meta: { persist: false },
  });

export const massageSlotsQuery = (userId: string | null) =>
  queryOptions({
    queryKey: ["massage-slots", userId],
    queryFn: () => rpc<MassageSlots | null>("massage_app_slots"),
    enabled: !!userId,
    staleTime: 30_000,
    meta: { persist: false },
  });

export type MyMassage = { gifts: number; bookings: MassageBooking[] };

/** Свои предстоящие записи и остаток подарочных массажей. */
export const myMassageQuery = (userId: string | null) =>
  queryOptions({
    queryKey: ["massage-my", userId],
    queryFn: () => rpc<MyMassage>("massage_app_my"),
    enabled: !!userId,
  });

export function refreshMassage(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: ["massage-slots"] });
  return queryClient.invalidateQueries({ queryKey: ["massage-my"] });
}

export type MassageRequest = {
  specialistId: string;
  serviceId: string;
  date: string;
  start: string;
  name: string;
  phone: string;
  email: string;
  comment: string;
  consent: boolean;
  lang: string;
  gift: boolean;
};

export type BookResult =
  | { ok: true; booking: MassageBooking }
  | { ok: false; reason: "no_client" | "consent" | "data" | "taken" | "limit" | "no_gift" };

export async function bookMassage(request: MassageRequest) {
  const res = await rpc<BookResult>("massage_app_book", { p: request });
  if (res.ok) sendMassageMail();
  return res;
}

export async function cancelMassage(id: string) {
  const res = await rpc<{ ok: boolean; reason?: "not_found" | "started" }>("massage_app_cancel", {
    p_id: id,
  });
  if (res.ok) sendMassageMail();
  return res;
}
