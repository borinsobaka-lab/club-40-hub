import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

import { AdminShell } from "@/components/admin-shell";
import { useConfirm } from "@/components/confirm-dialog";
import { MasterName, MassageGate } from "@/components/massage/parts";
import { MassageFinancePageSkeleton } from "@/components/page-skeletons";
import { PeriodStepper } from "@/components/period-stepper";
import { TableSkeletonRows } from "@/components/skeletons";
import { TableToolbar } from "@/components/table-toolbar";
import { Button } from "@/components/ui/button";
import { InfoNote } from "@/components/ui/form-field";
import { StatTile } from "@/components/ui/stat-tile";
import { StatusChip } from "@/components/ui/status-chip";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatMoney } from "@/lib/format";
import {
  massageBookingsQuery,
  massageMembershipsQuery,
  useMassageAction,
  useMassageCatalog,
} from "@/lib/massage/data";
import {
  lt,
  massageFinance,
  masterName,
  PAY_LABEL,
  PAY_METHODS,
  tbilisiNow,
} from "@/lib/massage/logic";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/massage/finance")({
  head: () => ({ meta: [{ title: "Финансы массажа — Base40 Admin" }] }),
  pendingComponent: MassageFinancePageSkeleton,
  component: MassageFinancePage,
});

const RIGHT = "text-right [&>span]:justify-end";
const MONTHS =
  "Январь Февраль Март Апрель Май Июнь Июль Август Сентябрь Октябрь Ноябрь Декабрь".split(" ");
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
/** «2027-01» ± месяцы. */
function shiftMonth(m: string, n: number): string {
  const i = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

function MassageFinancePage() {
  return (
    <AdminShell title="Финансы массажа">
      <MassageGate>
        <Finance />
      </MassageGate>
    </AdminShell>
  );
}

function Finance() {
  const { data: bookings = [], isLoading: l1 } = useQuery(massageBookingsQuery);
  const { data: memberships = [], isLoading: l2 } = useQuery(massageMembershipsQuery);
  const { specialist, service } = useMassageCatalog();
  const { run, busy } = useMassageAction();
  const { confirm, confirmDialog } = useConfirm();
  const { date: today, minutes } = tbilisiNow();
  const current = today.slice(0, 7);
  const [month, setMonth] = useState(current);
  const loading = l1 || l2;

  const { f, history } = useMemo(() => {
    const of = (m: string) =>
      massageFinance(bookings, memberships, `${m}-01`, `${m}-31`, { date: today, minutes });
    const first = [...bookings.map((b) => b.date), ...memberships.map((m) => m.sold_on ?? "")]
      .filter(Boolean)
      .sort()[0];
    const from = (first ?? today).slice(0, 7);
    const months: string[] = [];
    for (let m = today.slice(0, 7); m >= from && months.length < 12; m = shiftMonth(m, -1))
      months.push(m);
    return { f: of(month), history: months.map((m) => ({ m, f: of(m) })) };
  }, [bookings, memberships, month, today, minutes]);

  const payOut = async (row: (typeof f.masters)[number]) => {
    const ok = await confirm({
      title: `Отметить выплату ${formatMoney(row.due)}?`,
      description: `${masterName(specialist(row.id))}: проведённые сеансы за ${monthLabel(month).toLowerCase()} без отметки — ${row.dueIds.length}. Снять отметку можно в карточке записи.`,
      confirmLabel: "Выплачено",
      destructive: false,
    });
    if (ok)
      await run("massage_bookings_payout", { p_ids: row.dueIds, p_paid: true }, "Выплата отмечена");
  };

  const k = f.byKind;
  const extra = k.membership.total + k.gift.total;
  const incomeRows: { label: string; hint?: string; value: number; strong?: boolean }[] = [
    {
      label: "Клиент платит",
      hint: [
        `сеансов: ${k.self.count}`,
        f.discount > 0 && `дешевле прайса на ${formatMoney(f.discount)}`,
        f.legacy.count > 0 &&
          `${f.legacy.count} прошли до появления отметок — по прайсу ${formatMoney(f.legacy.total)}`,
      ]
        .filter(Boolean)
        .join(", "),
      value: k.self.total,
      strong: true,
    },
    { label: "Пробные", hint: `сеансов: ${k.trial.count}`, value: k.trial.total, strong: true },
    {
      label: "По абонементам и подарочные — доплаты",
      hint: `по абонементам на массаж: ${k.membership.count}, подарочных от клуба: ${k.gift.count} (по прайсу ${formatMoney(f.giftValue)})`,
      value: extra,
      strong: true,
    },
    ...(f.noShow.count > 0
      ? [
          {
            label: "Не пришли — осталась предоплата",
            hint: `записей: ${f.noShow.count}`,
            value: f.noShow.total,
            strong: true,
          },
        ]
      : []),
    {
      label: "Продажи абонементов на массаж",
      hint: `${f.membershipsCount} шт.${f.membershipsNoPrice ? `, без суммы — ${f.membershipsNoPrice}` : ""}`,
      value: f.membershipsTotal,
      strong: true,
    },
    ...PAY_METHODS.map((m) => ({ label: `За сеансы: ${PAY_LABEL[m]}`, value: f.byMethod[m] })),
  ];

  return (
    <div className="space-y-3">
      <TableToolbar>
        <PeriodStepper
          unit="month"
          label={monthLabel(month)}
          isCurrent={month === current}
          onPrev={() => setMonth(shiftMonth(month, -1))}
          onNext={() => setMonth(shiftMonth(month, 1))}
          onCurrent={() => setMonth(current)}
        />
      </TableToolbar>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile label="Доход" value={formatMoney(f.income)} loading={loading} />
        <StatTile label="Массажистам" value={formatMoney(f.payout)} loading={loading} />
        <StatTile
          label="Осталось выплатить"
          value={formatMoney(f.payoutDue)}
          tone={f.payoutDue > 0 ? "warning" : "default"}
          loading={loading}
        />
        <StatTile
          label="Прибыль"
          value={formatMoney(f.profit)}
          tone={f.profit < 0 ? "negative" : "default"}
          loading={loading}
        />
        <StatTile label="Состоялось сеансов" value={f.sessions} loading={loading} />
      </div>
      <InfoNote>
        Считаются состоявшиеся сеансы — сколько внёс клиент, по дате сеанса — и абонементы на массаж
        по дате продажи. Прибыль — доход минус оплата массажистов; аренда и расходники не учтены. С
        продажами и кассой клуба не смешивается.
      </InfoNote>
      {f.waiting.count > 0 && (
        <InfoNote variant="warning">
          Прошли, но не отмечены: {f.waiting.count}, ожидаемая сумма {formatMoney(f.waiting.total)}.
          В доход и выплаты они попадут после отметки — «Записи» → «Ждут отметки».
        </InfoNote>
      )}
      {f.noAmount > 0 && (
        <InfoNote variant="warning">
          Состоялись, но не указано, сколько заплатил клиент: {f.noAmount}. Откройте запись и
          впишите сумму.
        </InfoNote>
      )}
      {f.membershipsNoPrice > 0 && (
        <InfoNote variant="warning">
          У проданных в этом месяце абонементов без суммы: {f.membershipsNoPrice}. Укажите её в
          «Абонементах», чтобы доход был полным.
        </InfoNote>
      )}
      <div className="grid items-start gap-3 xl:grid-cols-2">
        <section className="rounded-lg border bg-background">
          <h2 className="border-b px-4 py-3 text-sm font-semibold">Из чего сложился доход</h2>
          <dl className="divide-y text-sm">
            {incomeRows.map((r) => (
              <div
                key={r.label}
                className={cn("flex items-baseline justify-between gap-3 px-4 py-2", {
                  "pl-8 text-muted-foreground": !r.strong,
                })}
              >
                <dt className={cn(r.strong && "font-medium")}>
                  {r.label}
                  {r.hint && (
                    <span className="block text-xs font-normal text-muted-foreground">
                      {r.hint}
                    </span>
                  )}
                </dt>
                <dd className={cn("tabular-nums", r.strong && "font-semibold")}>
                  {formatMoney(r.value)}
                </dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="rounded-lg border bg-background">
          <h2 className="border-b px-4 py-3 text-sm font-semibold">Массажисты</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Массажист</TableHead>
                <TableHead className={RIGHT}>Сеансов</TableHead>
                <TableHead className={RIGHT}>Начислено</TableHead>
                <TableHead className={RIGHT}>Выплачено</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableSkeletonRows columns={5} rows={3} />
              ) : f.masters.length === 0 ? (
                <Empty columns={5} />
              ) : (
                f.masters.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>
                      <MasterName master={specialist(m.id)} />
                    </TableCell>
                    <TableCell className="text-right">{m.sessions}</TableCell>
                    <TableCell className="text-right">{formatMoney(m.payout)}</TableCell>
                    <TableCell className="text-right">{formatMoney(m.paid)}</TableCell>
                    <TableCell className="text-right">
                      {m.dueIds.length > 0 ? (
                        <Button size="sm" disabled={busy} onClick={() => void payOut(m)}>
                          {busy && <Loader2 className="animate-spin" />}
                          Выплатить {formatMoney(m.due)}
                        </Button>
                      ) : (
                        <StatusChip tone="positive">Выплачено</StatusChip>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </section>
        <section className="rounded-lg border bg-background">
          <h2 className="border-b px-4 py-3 text-sm font-semibold">По месяцам</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Месяц</TableHead>
                <TableHead className={RIGHT}>Сеансов</TableHead>
                <TableHead className={RIGHT}>Доход</TableHead>
                <TableHead className={RIGHT}>Массажистам</TableHead>
                <TableHead className={RIGHT}>Прибыль</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableSkeletonRows columns={5} rows={4} />
              ) : (
                history.map((h) => (
                  <TableRow key={h.m} data-state={h.m === month ? "selected" : undefined}>
                    <TableCell>
                      <Button variant="link" size="inline" onClick={() => setMonth(h.m)}>
                        {monthLabel(h.m)}
                      </Button>
                    </TableCell>
                    <TableCell className="text-right">{h.f.sessions}</TableCell>
                    <TableCell className="text-right">{formatMoney(h.f.income)}</TableCell>
                    <TableCell className="text-right">{formatMoney(h.f.payout)}</TableCell>
                    <TableCell className="text-right font-medium">
                      {formatMoney(h.f.profit)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </section>
        <section className="rounded-lg border bg-background">
          <h2 className="border-b px-4 py-3 text-sm font-semibold">Услуги</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Услуга</TableHead>
                <TableHead className={RIGHT}>Сеансов</TableHead>
                <TableHead
                  className={RIGHT}
                  tip="Сколько внесли клиенты: сеансы по абонементам и подарочные — только доплаты"
                >
                  Доход
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableSkeletonRows columns={3} rows={3} />
              ) : f.services.length === 0 ? (
                <Empty columns={3} />
              ) : (
                f.services.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>{lt(service(s.id)?.name) || "Удалена"}</TableCell>
                    <TableCell className="text-right">{s.sessions}</TableCell>
                    <TableCell className="text-right">{formatMoney(s.income)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </section>
      </div>
      {confirmDialog}
    </div>
  );
}

function Empty({ columns }: { columns: number }) {
  return (
    <TableRow>
      <TableCell colSpan={columns} className="py-6 text-center text-sm text-muted-foreground">
        Состоявшихся сеансов нет
      </TableCell>
    </TableRow>
  );
}
