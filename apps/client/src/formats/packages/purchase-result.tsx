import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle, ClockCircle, CloseCircle } from "@solar-icons/react";

import { BottomDrawer } from "@/components/bottom-drawer";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import {
  fetchAppPayment,
  forgetPayment,
  pendingPayment,
  type AppPayment,
} from "@/lib/app-payments";
import { fireConfetti } from "@/lib/confetti";

/**
 * Результат оплаты абонемента: шторка сама открывается, когда клиент вернулся
 * со страницы KEEPZ (адресом возврата или просто снова открыл приложение), и
 * спрашивает сервер, пока оплата не подтвердится. Закрыл раньше — абонемент
 * всё равно выдаст сервер.
 */

const POLL_MS = 3_000;
/** Первые секунды «Проверяем…», дальше — «ещё не подтверждена». */
const CHECKING_MS = 12_000;
/** Сколько спрашиваем подряд; потом — при следующем возвращении. */
const POLL_LIMIT_MS = 3 * 60_000;

export function PurchaseResult({ shown }: { shown?: AppPayment | null }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [payment, setPayment] = useState<AppPayment | null>(null);
  const [slow, setSlow] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const active = useRef<string | null>(null);

  const stop = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    active.current = null;
  }, []);

  const finish = useCallback(
    (p: AppPayment) => {
      stop();
      forgetPayment();
      setPayment(p);
      setOpen(true);
      if (p.status === "paid") {
        fireConfetti();
        void queryClient.invalidateQueries({ queryKey: ["pack-my-memberships"] });
      }
    },
    [queryClient, stop],
  );

  const check = useCallback(() => {
    const pending = pendingPayment();
    if (!pending || active.current === pending.id) return;
    stop();
    active.current = pending.id;
    const since = Date.now();
    setUrl(pending.url);
    setPayment(null);
    setSlow(false);
    setOpen(true);
    const ask = async () => {
      const p = await fetchAppPayment(pending.id);
      if (active.current !== pending.id) return;
      if (p === "missing") {
        stop();
        forgetPayment();
        setOpen(false);
        return;
      }
      if (p && p.status !== "pending") return finish(p);
      if (p) setPayment(p);
      const waited = Date.now() - since;
      if (waited > CHECKING_MS) setSlow(true);
      if (waited < POLL_LIMIT_MS) timer.current = window.setTimeout(() => void ask(), POLL_MS);
      else active.current = null;
    };
    void ask();
  }, [finish, stop]);

  useEffect(() => {
    check();
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    // pageshow — страница KEEPZ открылась вместо приложения и нажали «Назад».
    window.addEventListener("pageshow", check);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("pageshow", check);
      document.removeEventListener("visibilitychange", onVisible);
      stop();
    };
  }, [check, stop]);

  // Прежняя попытка оказалась оплаченной — сервер сказал это вместо новой.
  useEffect(() => {
    if (shown) finish(shown);
  }, [shown, finish]);

  const close = (next: boolean) => {
    if (next) return;
    setOpen(false);
    // Итог узнан или клиент закрыл сам — больше не открываем. Абонемент
    // после подтверждения всё равно появится в списке.
    stop();
    forgetPayment();
  };

  const status = payment?.status ?? "pending";
  const Icon = status === "paid" ? CheckCircle : status === "failed" ? CloseCircle : ClockCircle;
  const title =
    status === "paid"
      ? t("Абонемент оформлен")
      : status === "failed"
        ? t("Оплата не прошла")
        : slow
          ? t("Оплата ещё не подтверждена")
          : t("Проверяем оплату…");
  const text =
    status === "paid"
      ? t("«{name}» уже у вас. Срок пойдёт с первого посещения.", {
          name: payment?.membership ?? "",
        })
      : status === "failed"
        ? t("Абонемент не оформлен. Попробуйте ещё раз или обратитесь к администратору.")
        : slow
          ? t(
              "Если вы уже оплатили, абонемент появится здесь сам — обычно в течение нескольких минут. Платить второй раз не нужно.",
            )
          : t("Это займёт несколько секунд.");

  return (
    <BottomDrawer
      open={open}
      onOpenChange={close}
      title={title}
      hideTitle
      footer={
        <div className="space-y-2">
          {status === "pending" && slow && url && (
            <Button className="w-full" onClick={() => window.location.assign(url)}>
              {t("Вернуться к оплате")}
            </Button>
          )}
          <Button
            variant={status === "pending" ? "outline" : "default"}
            className="w-full"
            onClick={() => close(false)}
          >
            {status === "paid" ? t("Отлично") : t("Закрыть")}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col items-center px-2 pt-4 pb-6 text-center" role="status">
        <Icon
          className={`h-16 w-16 ${
            status === "paid"
              ? "text-emerald-500"
              : status === "failed"
                ? "text-destructive"
                : `text-primary ${slow ? "" : "animate-pulse"}`
          }`}
          weight="BoldDuotone"
        />
        <h2 className="mt-4 text-2xl font-semibold leading-tight">{title}</h2>
        <p className="mt-2 text-base text-muted-foreground">{text}</p>
      </div>
    </BottomDrawer>
  );
}
