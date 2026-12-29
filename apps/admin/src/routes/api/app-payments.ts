import { createFileRoute } from "@tanstack/react-router";

import { hasSupabaseAdmin } from "@/integrations/supabase/client.server";
import {
  checkPayment,
  paymentsEnabled,
  startPayment,
  type PaymentError,
} from "@/lib/app-payments/service.server";
import { isUuid } from "@/lib/app-payments/keepz";
import { isAllowedOrigin } from "@/lib/phone-login";
import { authenticate, bearerToken } from "@/lib/staff-auth.server";

// Оплата абонемента в мобильном приложении (решение владельца 2026-12-29):
// приложение зовёт этот роут из браузера с токеном клиента — ключи KEEPZ есть
// только здесь. POST { action: "available" } → { enabled };
// { action: "start", membershipId, locale } → { url, id } — страница KEEPZ, или
// { payment } — прежняя попытка уже оплачена; { action: "status", id } →
// { payment }. Ошибка — { error }. Логика — lib/app-payments/service.server.ts.

const MAX_BODY_BYTES = 4 * 1024;

export const KEEPZ_CALLBACK_PATH = "/api/keepz-callback";

function corsHeaders(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

const allowed = (request: Request) => {
  const origin = request.headers.get("origin");
  return isAllowedOrigin(origin, process.env.PHONE_LOGIN_ORIGINS) ? origin : null;
};

export const Route = createFileRoute("/api/app-payments")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => {
        const origin = allowed(request);
        return new Response(null, { status: 204, headers: origin ? corsHeaders(origin) : {} });
      },

      POST: async ({ request }) => {
        const origin = allowed(request);
        if (!origin) return new Response("forbidden origin", { status: 403 });
        const reply = (body: unknown, status = 200) =>
          Response.json(body, {
            status,
            headers: { ...corsHeaders(origin), "Cache-Control": "no-store" },
          });
        const fail = (error: PaymentError | "bad_request" | "unauthorized", status: number) =>
          reply({ error }, status);

        if (!hasSupabaseAdmin()) return fail("not_configured", 503);
        const token = bearerToken(request.headers.get("authorization"));
        const auth = token ? await authenticate(token) : null;
        if (!auth) return fail("unauthorized", 401);

        const text = await request.text();
        if (text.length > MAX_BODY_BYTES) return fail("bad_request", 400);
        let body: Record<string, unknown>;
        try {
          body = JSON.parse(text) as Record<string, unknown>;
        } catch {
          return fail("bad_request", 400);
        }

        try {
          if (body.action === "available")
            return reply({ enabled: await paymentsEnabled(auth.user.id) });
          if (body.action === "start" && isUuid(body.membershipId)) {
            const adminUrl = process.env.ADMIN_APP_URL ?? "https://admin.base40.fit";
            const res = await startPayment({
              userId: auth.user.id,
              membershipId: body.membershipId,
              locale: body.locale,
              appOrigin: origin,
              callbackUrl: adminUrl.replace(/\/+$/, "") + KEEPZ_CALLBACK_PATH,
            });
            return reply(res, "error" in res ? 409 : 200);
          }
          if (body.action === "status" && isUuid(body.id)) {
            const res = await checkPayment(auth.user.id, body.id);
            return reply(res, "error" in res ? 404 : 200);
          }
        } catch (e) {
          console.error("[app-payments]", (e as Error).message);
          return fail("server_error", 500);
        }
        return fail("bad_request", 400);
      },
    },
  },
});
