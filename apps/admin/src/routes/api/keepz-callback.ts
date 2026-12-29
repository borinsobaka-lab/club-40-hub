import { createFileRoute } from "@tanstack/react-router";

import { paymentCallback } from "@/lib/app-payments/service.server";
import { callbackOrderId } from "@/lib/app-payments/keepz";

// Колбэк KEEPZ об оплате. Подписи у него нет, поэтому берём только номер заказа
// и сами спрашиваем статус у KEEPZ. Тело не логируем. 200 — принято; не
// удалось проверить сейчас — проверит фоновый проход.

const MAX_BODY_BYTES = 32 * 1024;

export const Route = createFileRoute("/api/keepz-callback")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const text = await request.text();
        let id: string | null = null;
        if (text.length <= MAX_BODY_BYTES) {
          try {
            id = callbackOrderId(JSON.parse(text), process.env.KEEPZ_PRIVATE_KEY ?? "");
          } catch {
            id = null;
          }
        }
        if (!id) return new Response("bad request", { status: 400 });
        try {
          await paymentCallback(id);
        } catch (e) {
          console.error(`[app-payments] ${id}: колбэк —`, (e as Error).message);
        }
        return new Response("ok");
      },
    },
  },
});
