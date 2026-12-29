import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { readDocumentLocale } from "@/i18n/locales";

/**
 * Оплата абонемента в приложении через KEEPZ (решение владельца 2026-12-29).
 * Деньги принимает страница KEEPZ, ключи и проверка оплаты — на сервере
 * админки (`apps/admin/src/routes/api/app-payments.ts`): приложение получает
 * адрес страницы и потом спрашивает, выдан ли абонемент. Возврат в
 * приложение сам по себе ничего не значит.
 */

/** Сервер админки; дев-сервер — VITE_AUTH_API_URL, как у входа по телефону. */
const API_URL =
  (import.meta.env.VITE_AUTH_API_URL as string | undefined) ?? "https://admin.base40.fit";

export type AppPayment = {
  id: string;
  /** paid — абонемент уже выдан. */
  status: "pending" | "paid" | "failed";
  membership: string;
  amount: number;
};

export type AppPaymentError =
  | "not_configured"
  | "no_client"
  | "not_available"
  | "has_membership"
  | "too_many_requests"
  | "payment_pending"
  | "provider_error"
  | "server_error"
  | "not_found"
  | "unauthorized"
  | "network";

async function call(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return { error: "unauthorized" };
  try {
    const res = await fetch(`${API_URL}/api/app-payments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${data.session.access_token}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok && typeof json.error !== "string") return { error: "server_error" };
    return json;
  } catch {
    return { error: "network" };
  }
}

/** Работает ли оплата для этого клиента (в тестовом режиме — только сотрудникам). */
export function paymentsAvailableQuery(userId: string | null) {
  return queryOptions({
    queryKey: ["app-payments-available", userId],
    queryFn: async () => (await call({ action: "available" })).enabled === true,
    staleTime: 5 * 60_000,
    enabled: !!userId,
  });
}

export async function startAppPayment(
  membershipId: string,
): Promise<{ url: string; id: string } | { payment: AppPayment } | { error: AppPaymentError }> {
  const res = await call({ action: "start", membershipId, locale: readDocumentLocale() });
  if (typeof res.url === "string" && typeof res.id === "string")
    return { url: res.url, id: res.id };
  if (res.payment) return { payment: res.payment as AppPayment };
  return { error: (res.error as AppPaymentError | undefined) ?? "server_error" };
}

/** null — спросить не удалось; missing — такой оплаты у клиента нет. */
export async function fetchAppPayment(id: string): Promise<AppPayment | "missing" | null> {
  const res = await call({ action: "status", id });
  if (res.payment) return res.payment as AppPayment;
  return res.error === "not_found" || res.error === "bad_request" ? "missing" : null;
}

// Начатая оплата помнится на телефоне: страница KEEPZ может открыться поверх
// приложения или в браузере, и клиент вернётся сам, без адреса возврата.
const PENDING_KEY = "base40.appPayment";
const PENDING_TTL = 24 * 60 * 60_000;

export type PendingPayment = { id: string; url: string | null; at: number };

export function rememberPayment(p: { id: string; url: string | null }) {
  try {
    window.localStorage.setItem(PENDING_KEY, JSON.stringify({ ...p, at: Date.now() }));
  } catch {
    // приватный режим — останется адрес возврата
  }
}

export function pendingPayment(): PendingPayment | null {
  try {
    const p = JSON.parse(
      window.localStorage.getItem(PENDING_KEY) ?? "null",
    ) as PendingPayment | null;
    return p && typeof p.id === "string" && Date.now() - p.at < PENDING_TTL ? p : null;
  } catch {
    return null;
  }
}

export function forgetPayment() {
  try {
    window.localStorage.removeItem(PENDING_KEY);
  } catch {
    // нечего забывать
  }
}
