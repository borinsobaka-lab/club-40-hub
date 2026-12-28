import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogForm,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormField, InfoNote } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { formatDate } from "@/lib/format";
import {
  PAY_FORMATS,
  payDateChange,
  payDateLimits,
  plannedPayDate,
  type MovedPayDates,
  type PayFormat,
  type PayoutKey,
} from "@/lib/payroll";

/**
 * «Перенести выплату» («Зарплаты»; решение владельца 2026-12-28): новый день
 * одной выплаты одного формата. День выплаты — граница периодов, поэтому
 * вместе с ним меняются конец этого периода и начало следующего: окно
 * показывает «было — стало» по обоим и просит согласиться. Для всех
 * сотрудников формата во всех клубах, в админке и в приложении; остальные
 * выплаты — по графику. Проверяет и пишет RPC payroll_set_pay_date.
 */
export function PayDateDialog({
  open,
  onOpenChange,
  ...form
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
} & FormProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        {open && <PayDateForm {...form} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

type FormProps = { payout: PayoutKey; format: PayFormat; moves: MovedPayDates };

function PayDateForm({ payout, format, moves, onDone }: FormProps & { onDone: () => void }) {
  const queryClient = useQueryClient();
  const planned = plannedPayDate(payout, format);
  const before = payDateChange(payout, format, moves);
  const { min, max } = payDateLimits(payout, format, moves);
  const [date, setDate] = useState(before.payOn);
  const [saving, setSaving] = useState(false);

  const outside = !!date && (date < min || date > max);
  const changed = !!date && !outside && date !== before.payOn;
  const after = changed ? payDateChange(payout, format, moves, date) : null;

  const save = async () => {
    if (!changed || saving) return;
    setSaving(true);
    const { error } = await supabase.rpc("payroll_set_pay_date", {
      p_format: format,
      p_planned: planned,
      p_pay_on: date,
    });
    setSaving(false);
    if (error) {
      toast.error("Выплата не перенесена: " + error.message);
      return;
    }
    toast.success(`День выплаты — ${formatDate(date)}`);
    void queryClient.invalidateQueries({ queryKey: ["payroll_pay_dates"] });
    onDone();
  };

  return (
    <DialogForm onSubmit={() => void save()}>
      <DialogHeader>
        <DialogTitle>Перенести выплату</DialogTitle>
        <DialogDescription>
          {PAY_FORMATS[format].label} ставка · выплата {formatDate(before.payOn)}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <FormField
          label="Новый день выплаты"
          error={
            outside
              ? `Выберите день с ${formatDate(min)} по ${formatDate(max)} — между соседними выплатами.`
              : undefined
          }
          hint={
            before.payOn === planned
              ? `Можно выбрать с ${formatDate(min)} по ${formatDate(max)}.`
              : `По графику — ${formatDate(planned)}. Можно выбрать с ${formatDate(min)} по ${formatDate(max)}.`
          }
        >
          <Input
            type="date"
            min={min}
            max={max}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </FormField>
        {before.payOn !== planned && date !== planned && (
          <Button type="button" variant="outline" size="sm" onClick={() => setDate(planned)}>
            Вернуть по графику — {formatDate(planned)}
          </Button>
        )}

        {after && (
          <InfoNote variant="warning" className="space-y-3 text-sm" role="status">
            <p className="font-semibold">Изменятся периоды двух выплат</p>
            <ChangeRow title="Эта выплата" before={before} after={after} />
            <ChangeRow title="Следующая выплата" before={before.next} after={after.next} />
            <p className="text-xs">
              Даты и суммы изменятся у всех сотрудников на этой ставке, во всех клубах — на портале
              и в мобильном приложении. Остальные выплаты — по обычному графику.
            </p>
          </InfoNote>
        )}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Отмена
        </Button>
        <Button type="submit" disabled={!changed || saving}>
          {saving && <Loader2 className="animate-spin" />}
          Согласен, перенести
        </Button>
      </DialogFooter>
    </DialogForm>
  );
}

type Side = { payOn: string; range: { from: string; to: string } };

const period = (r: Side["range"]) => `${formatDate(r.from)} – ${formatDate(r.to)}`;

/** «Период 11.12 – 25.12 → 11.12 – 28.12», «День выплаты 26.12 → 29.12». */
function ChangeRow({ title, before, after }: { title: string; before: Side; after: Side }) {
  return (
    <div>
      <div className="font-medium">{title}</div>
      <dl className="mt-0.5 space-y-0.5 text-xs tabular-nums">
        <Diff label="Период" before={period(before.range)} after={period(after.range)} />
        <Diff
          label="День выплаты"
          before={formatDate(before.payOn)}
          after={formatDate(after.payOn)}
        />
      </dl>
    </div>
  );
}

function Diff({ label, before, after }: { label: string; before: string; after: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-1.5">
      <dt>{label}:</dt>
      {before === after ? (
        <dd>{after} — без изменений</dd>
      ) : (
        <dd className="flex flex-wrap items-center gap-x-1.5">
          <span className="line-through opacity-70">{before}</span>
          <ArrowRight className="size-3" aria-label="станет" />
          <b>{after}</b>
        </dd>
      )}
    </div>
  );
}
