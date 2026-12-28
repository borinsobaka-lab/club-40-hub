import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AltArrowLeft, AltArrowRight, CalendarMinimalistic, WalletMoney } from "@solar-icons/react";

import { BottomDrawer } from "@/components/bottom-drawer";
import { SegmentedSwitch } from "@/components/segmented-switch";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/use-auth";
import { useI18n, useT } from "@/i18n";
import {
  daysBetween,
  localDay,
  massagePay,
  massagePayoutDays,
  massageText,
  needsPayment,
  payoutMoney,
  workHours,
} from "./format";
import { PaymentForm } from "./masseur-payment";
import {
  MASSEUR_DAYS,
  masseurMeQuery,
  masseurPayoutsQuery,
  masseurScheduleQuery,
  type MasseurBooking,
  type MasseurDay,
} from "./queries";

/** Сколько рабочих дней видно сразу и сколько добавляет «Показать ещё». */
const DAYS_STEP = 3;
/** Сколько последних дней «Выплат» видно сразу. */
const PAYOUT_DAYS_SHOWN = 3;

/**
 * Блок массажиста на главной (решение владельца 2026-12-28) — тому, кому в
 * карточке клиента в админке указан массажист (app_masseur_links). «Мои
 * записи» — ближайшие рабочие дни из «Расписания массажа» с часами и
 * клиентами (по нажатию — телефон, комментарий, чем оплачен сеанс);
 * «Выплаты» — проведённые сеансы месяца: за что, сколько и выплачено ли.
 * Начавшийся сеанс без отметки горит жёлтым «Внести платёж» — массажист
 * вписывает, сколько и как заплатил клиент (masseur-payment.tsx); из этих
 * отметок складываются «Выплаты» и «Финансы» массажа. Не массажист — блока нет.
 */
export function MasseurHome() {
  const { user } = useAuth();
  const t = useT();
  const { data: me } = useQuery(masseurMeQuery(user?.id ?? null));
  const [tab, setTab] = useState<"bookings" | "payouts">("bookings");
  const [open, setOpen] = useState<MasseurBooking | null>(null);

  if (!me) return null;

  return (
    <>
      <section className="bg-background rounded-b-[14px] pb-5">
        <SegmentedSwitch
          aria-label={t("Раздел массажиста")}
          options={[
            { key: "bookings", label: t("Мои записи"), icon: CalendarMinimalistic },
            { key: "payouts", label: t("Выплаты"), icon: WalletMoney },
          ]}
          value={tab}
          onChange={setTab}
          className="mx-4 mb-4"
        />
        <div
          key={tab}
          className={`animate-in fade-in-0 duration-300 ease-out motion-reduce:animate-none ${
            tab === "payouts" ? "slide-in-from-right-4" : "slide-in-from-left-4"
          }`}
        >
          {tab === "payouts" ? (
            <Payouts specialistId={me.specialist_id} onOpen={setOpen} />
          ) : (
            <Schedule specialistId={me.specialist_id} onOpen={setOpen} />
          )}
        </div>
      </section>
      <div className="h-3 bg-muted" />
      <BookingDrawer booking={open} onClose={() => setOpen(null)} />
    </>
  );
}

function LoadError({ text }: { text: string }) {
  return <Card className="mx-4 p-4 text-sm text-destructive">{text}</Card>;
}

function Loading() {
  return (
    <div className="px-4 space-y-2">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-16 animate-pulse rounded-2xl bg-muted" />
      ))}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="mx-4 rounded-2xl border border-border bg-card p-5 text-center text-sm text-muted-foreground">
      {text}
    </div>
  );
}

/** Ближайшие рабочие дни: часы и записи клиентов. */
function Schedule({
  specialistId,
  onOpen,
}: {
  specialistId: string;
  onOpen: (b: MasseurBooking) => void;
}) {
  const t = useT();
  const { data, isLoading, isError } = useQuery(masseurScheduleQuery(specialistId));
  const [limit, setLimit] = useState(DAYS_STEP);

  if (isError)
    return <LoadError text={t("Не удалось загрузить ваши записи. Обновите страницу.")} />;
  if (isLoading || !data) return <Loading />;
  // Сегодняшние горят в карточке дня, прошлые дни — отдельным списком сверху.
  const overdue = data.pending.filter((b) => b.date < data.today);
  if (data.days.length === 0 && overdue.length === 0)
    return (
      <Empty text={t("На ближайшие {n} дней рабочих дней и записей нет", { n: MASSEUR_DAYS })} />
    );

  return (
    <div className="px-4 space-y-3">
      {overdue.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-amber-300 bg-card dark:border-amber-800">
          <header className="bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
            {t("Внесите платежи за прошедшие сеансы")}
          </header>
          <ul className="divide-y divide-border">
            {overdue.map((b) => (
              <li key={b.id}>
                <BookingRow booking={b} withDate onOpen={() => onOpen(b)} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {data.days.slice(0, limit).map((d) => (
        <DayCard key={d.date} day={d} today={data.today} onOpen={onOpen} />
      ))}
      {data.days.length > limit && (
        <Button
          className="w-full bg-muted text-foreground hover:bg-muted/80"
          onClick={() => setLimit((n) => n + DAYS_STEP)}
        >
          {t("Показать ещё")}
        </Button>
      )}
    </div>
  );
}

function DayCard({
  day: d,
  today,
  onOpen,
}: {
  day: MasseurDay;
  today: string;
  onOpen: (b: MasseurBooking) => void;
}) {
  const t = useT();
  const inDays = daysBetween(today, d.date);
  const when = inDays === 0 ? t("Сегодня") : inDays === 1 ? t("Завтра") : null;
  const hours = workHours(d);
  return (
    <section
      className={`overflow-hidden rounded-2xl border bg-card ${inDays === 0 ? "border-primary" : "border-border"}`}
    >
      <header className="bg-muted px-3 py-2">
        <div className="text-sm font-semibold">
          {t.capitalize(
            t.date(localDay(d.date), { weekday: "long", day: "numeric", month: "long" }),
          )}
          {when && <span className="font-normal text-primary"> · {when}</span>}
        </div>
        <div className="text-xs text-muted-foreground tabular-nums">
          {hours || t("Часы работы не указаны")}
        </div>
      </header>
      {d.bookings.length === 0 ? (
        <div className="px-3 py-3 text-sm text-muted-foreground">{t("Записей пока нет")}</div>
      ) : (
        <ul className="divide-y divide-border">
          {d.bookings.map((b) => (
            <li key={b.id}>
              <BookingRow booking={b} onOpen={() => onOpen(b)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Строка сеанса: время, клиент, услуга и оплата; у «Выплат» справа — сумма массажисту. */
function BookingRow({
  booking: b,
  onOpen,
  payout = false,
  withDate = false,
}: {
  booking: MasseurBooking;
  onOpen: () => void;
  payout?: boolean;
  withDate?: boolean;
}) {
  const { t, locale } = useI18n();
  const due = needsPayment(b);
  const note = [
    withDate && t.date(localDay(b.date), { day: "numeric", month: "long" }),
    massageText(b.service, locale),
    massagePay(b, t),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition ${
        due
          ? "bg-amber-50 active:bg-amber-100 dark:bg-amber-950/30 dark:active:bg-amber-950/60"
          : "active:bg-muted"
      }`}
    >
      <div className="w-11 shrink-0 tabular-nums">
        <div className="text-sm font-semibold">{b.start_time}</div>
        <div className="text-xs text-muted-foreground">{b.end_time}</div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">
          {b.client_name ?? t("Клиент не указан")}
        </div>
        <div className="text-xs text-muted-foreground">{note}</div>
        {due ? (
          <span className="mt-1.5 inline-flex h-8 items-center rounded-full bg-amber-400 px-3 text-sm font-semibold text-amber-950">
            {t("Внести платёж")}
          </span>
        ) : (
          <NoShow booking={b} />
        )}
      </div>
      {payout && !due && (
        <div className="shrink-0 text-right">
          <div className="font-semibold tabular-nums">
            {b.outcome === "done" ? payoutMoney(b.payout, t) : "—"}
          </div>
          {b.outcome === "done" && (
            <div
              className={`text-xs ${b.paid ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground"}`}
            >
              {b.paid ? t("Выплачено") : t("К выплате")}
            </div>
          )}
        </div>
      )}
      <AltArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

function NoShow({ booking: b }: { booking: MasseurBooking }) {
  const t = useT();
  if (b.outcome !== "no_show") return null;
  return <div className="text-xs text-red-600 dark:text-red-400">{t("Клиент не пришёл")}</div>;
}

/** Сеансы месяца: за что, сколько начислено и выплачено ли. */
function Payouts({
  specialistId,
  onOpen,
}: {
  specialistId: string;
  onOpen: (b: MasseurBooking) => void;
}) {
  const t = useT();
  const [shift, setShift] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const { data, isLoading, isError, isFetching } = useQuery(
    masseurPayoutsQuery(specialistId, shift),
  );

  if (isError) return <LoadError text={t("Не удалось загрузить выплаты. Обновите страницу.")} />;
  if (isLoading || !data) return <Loading />;

  const move = (next: number) => {
    setShift(next);
    setShowAll(false);
  };
  const allDays = massagePayoutDays(data.sessions);
  const days = showAll ? allDays : allDays.slice(0, PAYOUT_DAYS_SHOWN);
  const due = data.total - data.paid;
  const arrow =
    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted disabled:opacity-40";
  const rows = [
    {
      label: t.plural(
        data.done_count,
        "{n} проведённый сеанс|{n} проведённых сеанса|{n} проведённых сеансов",
      ),
      amount: data.total,
    },
    { label: t("Выплачено"), amount: data.paid },
    { label: t("К выплате"), amount: due },
  ];
  // Долг за прошлые месяцы из итога месяца не виден.
  if (data.due_all !== due) rows.push({ label: t("К выплате за всё время"), amount: data.due_all });

  return (
    <div className={`px-4 space-y-3 ${isFetching ? "opacity-70" : ""}`}>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label={t("Предыдущий период")}
          onClick={() => move(shift - 1)}
          disabled={shift <= -24}
          className={arrow}
        >
          <AltArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 truncate text-center font-semibold">
          {t.capitalize(t.date(localDay(data.period_from), { month: "long", year: "numeric" }))}
        </div>
        <button
          type="button"
          aria-label={t("Следующий период")}
          onClick={() => move(shift + 1)}
          disabled={shift >= 0}
          className={arrow}
        >
          <AltArrowRight className="h-5 w-5" />
        </button>
      </div>

      <div className="rounded-2xl bg-muted p-4">
        <div className="text-xs text-muted-foreground">{t("Начислено за период")}</div>
        <div className="text-3xl font-semibold tabular-nums leading-tight">
          {payoutMoney(data.total, t)}
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          {t("За сеанс — {amount}", { amount: payoutMoney(data.rate, t) })}
        </div>
        <ul className="mt-3 space-y-1 border-t border-border pt-3 text-sm">
          {rows.map((r) => (
            <li key={r.label} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-muted-foreground">{r.label}</span>
              <span className="shrink-0 tabular-nums">{payoutMoney(r.amount, t)}</span>
            </li>
          ))}
        </ul>
        {data.upcoming_count > 0 && (
          <div className="mt-3 border-t border-border pt-3 text-sm">
            {t.plural(
              data.upcoming_count,
              "Впереди в этом месяце {n} запись|Впереди в этом месяце {n} записи|Впереди в этом месяце {n} записей",
            )}
          </div>
        )}
      </div>

      {data.waiting_count > 0 && (
        <div className="rounded-2xl bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          {t.plural(
            data.waiting_count,
            "{n} сеанс ждёт платежа: внесите, сколько заплатил клиент, — и сеанс попадёт в выплаты|{n} сеанса ждут платежа: внесите, сколько заплатил клиент, — и сеансы попадут в выплаты|{n} сеансов ждут платежа: внесите, сколько заплатил клиент, — и сеансы попадут в выплаты",
          )}
        </div>
      )}

      {allDays.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-5 text-center text-sm text-muted-foreground">
          {t("В этом месяце сеансов пока не было")}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="text-xs font-semibold text-muted-foreground">{t("По дням")}</div>
          {days.map((d) => (
            <section
              key={d.date}
              className="overflow-hidden rounded-2xl border border-border bg-card"
            >
              <header className="flex items-baseline justify-between gap-3 bg-muted px-3 py-2 text-sm font-semibold">
                <span className="min-w-0 truncate">
                  {t.capitalize(
                    t.date(localDay(d.date), { weekday: "long", day: "numeric", month: "long" }),
                  )}
                </span>
                <span className="shrink-0 tabular-nums">{payoutMoney(d.total, t)}</span>
              </header>
              <ul className="divide-y divide-border">
                {d.sessions.map((b) => (
                  <li key={b.id}>
                    <BookingRow booking={b} payout onOpen={() => onOpen(b)} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {allDays.length > days.length && (
            <Button
              className="w-full bg-muted text-foreground hover:bg-muted/80"
              onClick={() => setShowAll(true)}
            >
              {t("Показать весь период (дней: {n})", { n: allDays.length })}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Запись целиком: клиент и как с ним связаться, услуга, оплата, сколько за
 * сеанс. Ждёт платежа — форма сразу сверху; внесённое можно исправить, пока
 * сеанс не выплачен массажисту (проверяет база).
 */
function BookingDrawer({
  booking,
  onClose,
}: {
  booking: MasseurBooking | null;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  // При закрытии шторка уезжает с прежним содержимым.
  const [last, setLast] = useState(booking);
  const [editing, setEditing] = useState(false);
  if (booking && booking !== last) {
    setLast(booking);
    setEditing(false);
  }
  const b = booking ?? last;
  if (!b) return null;
  const rows: { label: string; value: string | null; href?: string }[] = [
    {
      label: t("Телефон"),
      value: b.client_phone,
      href: `tel:${b.client_phone?.replace(/[^\d+]/g, "")}`,
    },
    { label: t("Почта"), value: b.client_email, href: `mailto:${b.client_email}` },
    { label: t("Услуга"), value: massageText(b.service, locale) },
    { label: t("Цена"), value: payoutMoney(b.price, t) },
    { label: t("Оплата"), value: massagePay(b, t) },
    { label: t("Вам за сеанс"), value: b.outcome === "no_show" ? null : payoutMoney(b.payout, t) },
    { label: t("Комментарий"), value: b.comment },
  ];
  return (
    <BottomDrawer
      open={!!booking}
      onOpenChange={(o) => !o && onClose()}
      title={b.client_name ?? t("Клиент не указан")}
      description={`${t.capitalize(
        t.date(localDay(b.date), { weekday: "long", day: "numeric", month: "long" }),
      )}, ${b.start_time}–${b.end_time}`}
    >
      <div className="space-y-2">
        {needsPayment(b) || editing ? (
          <PaymentForm key={b.id} booking={b} onDone={onClose} />
        ) : (
          <NoShow booking={b} />
        )}
        <dl className="divide-y divide-border rounded-2xl border border-border bg-card text-sm">
          {rows
            .filter((r) => r.value)
            .map((r) => (
              <div key={r.label} className="flex items-baseline justify-between gap-4 px-3 py-2.5">
                <dt className="shrink-0 text-muted-foreground">{r.label}</dt>
                <dd className="min-w-0 break-words text-right font-medium">
                  {r.href ? (
                    <a href={r.href} className="text-primary">
                      {r.value}
                    </a>
                  ) : (
                    r.value
                  )}
                </dd>
              </div>
            ))}
        </dl>
        {b.outcome && !b.legacy && !b.paid && !editing && (
          <Button
            className="w-full bg-muted text-foreground hover:bg-muted/80"
            onClick={() => setEditing(true)}
          >
            {t("Исправить платёж")}
          </Button>
        )}
      </div>
    </BottomDrawer>
  );
}
