import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n";
import { parseAmount, payoutMoney } from "./format";
import { saveMasseurSession, type MassageMethod, type MasseurBooking } from "./queries";

/**
 * «Внести платёж» (решение владельца 2026-12-28): массажист видит, сколько
 * должен был заплатить клиент, вписывает, сколько заплатил, и как — наличными
 * администратору или по QR. Этой же отметкой сеанс становится состоявшимся: по
 * ней база считает доход массажа и выплату массажисту. Абонемент, подарочный
 * и пробный — ноль, но доплату вписать можно. «Клиент не пришёл» — без денег.
 */
export function PaymentForm({
  booking: b,
  onDone,
}: {
  booking: MasseurBooking;
  onDone: () => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const expected = b.kind === "self" ? b.price : 0;
  const [text, setText] = useState(String(b.client_paid ?? expected));
  const [method, setMethod] = useState<MassageMethod | null>(b.client_method);
  const [saving, setSaving] = useState(false);
  const amount = parseAmount(text);

  const methods: { key: MassageMethod; label: string }[] = [
    { key: "cash", label: t("Наличными администратору") },
    { key: "qr", label: t("Безналично по QR") },
  ];
  // Предоплату картой или переводом внёс администратор — её не теряем.
  if (b.client_method === "card") methods.push({ key: "card", label: t("Картой") });
  if (b.client_method === "transfer") methods.push({ key: "transfer", label: t("Переводом") });

  const save = async (outcome: "done" | "no_show") => {
    setSaving(true);
    try {
      if (outcome === "done")
        await saveMasseurSession(b.id, "done", amount, amount ? method : null);
      else await saveMasseurSession(b.id, "no_show");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["masseur-schedule"] }),
        queryClient.invalidateQueries({ queryKey: ["masseur-payouts"] }),
      ]);
      toast.success(outcome === "done" ? t("Платёж сохранён") : t("Отмечено: клиент не пришёл"));
      onDone();
    } catch (e) {
      toast.error(t("Не удалось сохранить: {error}", { error: (e as Error).message }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40"
      onSubmit={(e) => {
        e.preventDefault();
        void save("done");
      }}
    >
      <div>
        <div className="text-xs text-muted-foreground">{t("Клиент должен заплатить")}</div>
        <div className="text-2xl font-semibold tabular-nums">{payoutMoney(expected, t)}</div>
        {b.kind !== "self" && (
          <div className="text-xs text-muted-foreground">
            {b.kind === "membership"
              ? t("Сеанс по абонементу — клиент уже заплатил")
              : b.kind === "gift"
                ? t("Подарочный массаж — клиент не платит")
                : t("Пробный сеанс — клиент не платит")}
          </div>
        )}
      </div>
      <label className="block space-y-1">
        <span className="text-sm font-medium">{t("Сколько заплатил клиент")}</span>
        <Input
          inputMode="decimal"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-invalid={amount === null}
          className="h-12 bg-background text-lg font-semibold tabular-nums"
        />
        {amount === null && <span className="text-xs text-destructive">{t("Впишите сумму")}</span>}
      </label>
      {!!amount && (
        <div role="radiogroup" aria-label={t("Как заплатил клиент")} className="grid gap-2">
          {methods.map((m) => (
            <button
              key={m.key}
              type="button"
              role="radio"
              aria-checked={method === m.key}
              onClick={() => setMethod(m.key)}
              className={`flex h-12 items-center gap-3 rounded-xl border bg-background px-3 text-left text-[15px] font-medium transition active:scale-[0.99] ${
                method === m.key ? "border-primary ring-1 ring-primary" : "border-border"
              }`}
            >
              <span
                className={`h-5 w-5 shrink-0 rounded-full border-2 ${
                  method === m.key ? "border-[6px] border-primary" : "border-muted-foreground/40"
                }`}
              />
              {m.label}
            </button>
          ))}
        </div>
      )}
      <Button
        type="submit"
        className="h-12 w-full"
        disabled={saving || amount === null || (amount > 0 && !method)}
      >
        {amount
          ? t("Внести {amount}", { amount: payoutMoney(amount, t) })
          : t("Сеанс состоялся, без оплаты")}
      </Button>
      {b.outcome !== "no_show" && (
        <Button
          type="button"
          variant="ghost"
          className="w-full text-muted-foreground"
          disabled={saving}
          onClick={() => void save("no_show")}
        >
          {t("Клиент не пришёл")}
        </Button>
      )}
    </form>
  );
}
