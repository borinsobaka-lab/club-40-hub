import { createFileRoute, Navigate } from "@tanstack/react-router";
import { CheckCircle } from "@solar-icons/react";
import { useEffect, useState } from "react";

import { PageShell } from "@/components/page-shell";
import { useAuth } from "@/hooks/use-auth";
import { useInstalledDisplay } from "@/hooks/use-pwa-install";
import { getTranslator, useT } from "@/i18n";
import { pendingPayment, rememberPayment } from "@/lib/app-payments";
import { APP_BRAND } from "@/lib/terms";

/**
 * Сюда KEEPZ возвращает после оплаты. В приложении — сразу в «Абонементы»,
 * там проверка оплаты (formats/packages/purchase-result.tsx). Телефон мог
 * открыть страницу в обычном браузере, где клиент не вошёл, — тогда просим
 * вернуться в приложение (страница публичная: PUBLIC_ROUTES в __root.tsx).
 * Прошла ли оплата, здесь неизвестно, и мы этого не обещаем.
 */
export const Route = createFileRoute("/payment")({
  validateSearch: (s: Record<string, unknown>): { id?: string } =>
    typeof s.id === "string" ? { id: s.id } : {},
  head: ({ match }) => ({
    meta: [
      { title: `${getTranslator(match.context.locale)("Оплата")} — ${APP_BRAND}` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PaymentReturnPage,
});

function PaymentReturnPage() {
  const t = useT();
  const { id } = Route.useSearch();
  const { session, loading } = useAuth();
  const installed = useInstalledDisplay();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (id && pendingPayment()?.id !== id) rememberPayment({ id, url: null });
    setReady(true);
  }, [id]);

  if (!ready || loading || installed === null) return null;
  // В разработке заслона установки нет — ведём себя как в приложении.
  if (session && (installed || import.meta.env.DEV)) return <Navigate to="/memberships" replace />;

  return (
    <PageShell
      header={
        <div className="px-4 pt-4 pb-8">
          <h1 className="text-3xl font-semibold">{t("Оплата")}</h1>
        </div>
      }
    >
      <div className="flex flex-col items-center px-6 pt-12 text-center">
        <CheckCircle className="h-16 w-16 text-primary" weight="BoldDuotone" />
        <h2 className="mt-4 text-xl font-semibold">{t("Вернитесь в приложение")}</h2>
        <p className="mt-2 text-muted-foreground">
          {t(
            "Закройте эту страницу и откройте приложение студии: там, в разделе «Абонементы», мы покажем результат оплаты.",
          )}
        </p>
      </div>
    </PageShell>
  );
}
