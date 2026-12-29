import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useT, type Translator } from "@/i18n";
import {
  rememberPayment,
  startAppPayment,
  type AppPayment,
  type AppPaymentError,
} from "@/lib/app-payments";
import type { Pack } from "./queries";

function errorText(error: AppPaymentError, t: Translator) {
  switch (error) {
    case "has_membership":
      return t("У вас уже есть абонемент — следующий оформит администратор.");
    case "not_available":
    case "not_configured":
    case "no_client":
      return t("Этот абонемент сейчас нельзя оплатить в приложении — обратитесь к администратору.");
    case "payment_pending":
      return t(
        "Предыдущая оплата ещё обрабатывается. Подождите пару минут — платить второй раз не нужно.",
      );
    case "too_many_requests":
      return t("Слишком много попыток. Попробуйте позже.");
    default:
      return t("Не удалось открыть оплату. Попробуйте ещё раз или обратитесь к администратору.");
  }
}

/** «Оплатить N ₾» — на страницу KEEPZ; сумму ещё раз проверяет сервер. */
export function PayButton({
  pack,
  onAlreadyPaid,
}: {
  pack: Pack;
  onAlreadyPaid: (payment: AppPayment) => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  // Вернулись «Назад» со страницы оплаты: браузер показывает прежний экран.
  useEffect(() => {
    const reset = () => {
      if (document.visibilityState === "visible") setBusy(false);
    };
    window.addEventListener("pageshow", reset);
    document.addEventListener("visibilitychange", reset);
    return () => {
      window.removeEventListener("pageshow", reset);
      document.removeEventListener("visibilitychange", reset);
    };
  }, []);

  const pay = async () => {
    if (busy) return;
    setBusy(true);
    const res = await startAppPayment(pack.id);
    if ("url" in res) {
      rememberPayment(res);
      window.location.assign(res.url);
      return;
    }
    setBusy(false);
    if ("payment" in res) {
      onAlreadyPaid(res.payment);
      return;
    }
    toast.error(errorText(res.error, t));
    // Витрина или свои абонементы устарели — показать как есть.
    if (res.error === "has_membership" || res.error === "not_available") {
      void queryClient.invalidateQueries({ queryKey: ["pack-my-memberships"] });
      void queryClient.invalidateQueries({ queryKey: ["pack-memberships"] });
    }
  };

  return (
    <Button className="mt-4 w-full" onClick={() => void pay()} disabled={busy}>
      {busy
        ? t("Открываем оплату…")
        : t("Оплатить {amount} ₾", { amount: t.number(Number(pack.price)) })}
    </Button>
  );
}
