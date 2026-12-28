import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Copy, Loader2, Plus } from "lucide-react";

import { AdminShell } from "@/components/admin-shell";
import { useConfirm } from "@/components/confirm-dialog";
import { BookingDialog, type BookingTarget } from "@/components/massage/booking-dialog";
import { HoursDialog } from "@/components/massage/hours-dialog";
import { MasterName, MassageGate } from "@/components/massage/parts";
import { MassageSchedulePageSkeleton } from "@/components/page-skeletons";
import { PeriodStepper } from "@/components/period-stepper";
import { CardSkeleton } from "@/components/skeletons";
import { TableToolbar } from "@/components/table-toolbar";
import { Button } from "@/components/ui/button";
import { InfoNote } from "@/components/ui/form-field";
import {
  massageBookingsQuery,
  massageDaysQuery,
  useMassageAction,
  useMassageCatalog,
  useMassageOwn,
} from "@/lib/massage/data";
import {
  addDays,
  bookingKind,
  bookingPay,
  byTime,
  dayLabel,
  isPast,
  lt,
  outsideHours,
  tbilisiNow,
  weekDays,
  weekLabel,
  weekStart,
  type BookingPay,
  type MassageSpecialist,
} from "@/lib/massage/logic";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/massage/schedule")({
  head: () => ({ meta: [{ title: "Расписание массажа — Base40 Admin" }] }),
  pendingComponent: MassageSchedulePageSkeleton,
  component: MassageSchedulePage,
});

const PAY_TEXT: Record<BookingPay["tone"], string> = {
  neutral: "text-muted-foreground",
  positive: "text-emerald-700",
  warning: "text-amber-800",
  negative: "text-destructive",
  info: "text-blue-700",
  strong: "text-foreground",
};

function MassageSchedulePage() {
  const [target, setTarget] = useState<BookingTarget | null>(null);
  const own = useMassageOwn();
  return (
    <AdminShell
      title="Расписание массажа"
      actions={
        own ? undefined : (
          <Button onClick={() => setTarget({ mode: "new" })}>
            <Plus />
            Записать
          </Button>
        )
      }
    >
      <MassageGate>
        <Week onBooking={setTarget} />
      </MassageGate>
      <BookingDialog target={target} onClose={() => setTarget(null)} />
    </AdminShell>
  );
}

function Week({ onBooking }: { onBooking: (t: BookingTarget) => void }) {
  const own = useMassageOwn();
  const now = tbilisiNow();
  const thisWeek = weekStart(now.date);
  const [monday, setMonday] = useState(thisWeek);
  const [hours, setHours] = useState<{ master: MassageSpecialist; date: string } | null>(null);
  const { specialists, service, isLoading: loadingCatalog } = useMassageCatalog();
  const { data: bookings = [], isLoading: loadingBookings } = useQuery(massageBookingsQuery);
  const { data: days = [], isLoading: loadingDays } = useQuery({
    ...massageDaysQuery(monday),
    placeholderData: keepPreviousData,
  });
  const { run, busy } = useMassageAction();
  const { confirm, confirmDialog } = useConfirm();

  const dates = weekDays(monday);
  const week = bookings.filter((b) => b.status === "confirmed" && dates.includes(b.date));
  // Отключённый массажист виден, пока у него на этой неделе есть записи.
  const masters = specialists.filter(
    (s) => !s.inactive || week.some((b) => b.specialist_id === s.id),
  );

  const copyWeek = async () => {
    const source = days.filter((d) => dates.includes(d.date));
    const next = addDays(monday, 7);
    const active = masters.filter((m) => !m.inactive);
    const ok = await confirm({
      title: "Скопировать неделю?",
      description: `Часы работы на ${weekLabel(next)} станут такими же, как на ${weekLabel(monday)}. Записи клиентов не меняются.`,
      confirmLabel: "Скопировать",
      destructive: false,
    });
    if (!ok) return;
    const payload = active.flatMap((m) =>
      dates.map((d) => {
        const day = source.find((x) => x.specialist_id === m.id && x.date === d);
        return {
          specialist_id: m.id,
          date: addDays(d, 7),
          windows: day?.windows ?? [],
          breaks: day?.breaks ?? [],
        };
      }),
    );
    const r = await run<number>("massage_days_save", { p_days: payload }, "Неделя скопирована");
    if (!r) return;
    setMonday(next);
    if (r.data > 0)
      await confirm({
        title: "Есть записи вне часов работы",
        description: `Записей: ${r.data}. Они отмечены в расписании — перенесите их или поправьте часы.`,
        confirmLabel: "Понятно",
        destructive: false,
        hideCancel: true,
      });
  };

  const loading = loadingCatalog || loadingBookings || loadingDays;
  return (
    <div className="space-y-3">
      <TableToolbar>
        <PeriodStepper
          unit="week"
          label={weekLabel(monday)}
          isCurrent={monday === thisWeek}
          onPrev={() => setMonday(addDays(monday, -7))}
          onNext={() => setMonday(addDays(monday, 7))}
          onCurrent={() => setMonday(thisWeek)}
        />
        {!own && (
          <Button
            variant="outline"
            className="sm:ml-auto"
            disabled={busy || loading}
            onClick={() => void copyWeek()}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Copy />}
            Скопировать на следующую
          </Button>
        )}
      </TableToolbar>
      {loading ? (
        <CardSkeleton rows={8} />
      ) : masters.length === 0 ? (
        <InfoNote variant="empty">Массажистов пока нет — добавьте их в «Массажистах»</InfoNote>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-background">
          <table className="w-full min-w-[60rem] table-fixed border-collapse text-sm">
            <thead>
              <tr className="border-b">
                <th className="sticky left-0 z-10 w-36 bg-background p-2 text-left font-medium text-muted-foreground">
                  Массажист
                </th>
                {dates.map((d) => (
                  <th key={d} className="border-l p-2 text-left font-medium">
                    <span
                      className={cn(
                        d === now.date && "rounded-full bg-brand px-2 py-0.5 text-brand-foreground",
                      )}
                    >
                      {dayLabel(d)}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {masters.map((m) => (
                <tr key={m.id} className="border-b align-top last:border-b-0">
                  <th className="sticky left-0 z-10 bg-background p-2 text-left font-medium">
                    <MasterName master={m} />
                  </th>
                  {dates.map((d) => {
                    const day = days.find((x) => x.specialist_id === m.id && x.date === d);
                    const list = week
                      .filter((b) => b.specialist_id === m.id && b.date === d)
                      .sort(byTime);
                    const out = outsideHours(day?.windows ?? [], list);
                    return (
                      <td key={d} className={cn("border-l p-1.5", !day && "bg-muted/40")}>
                        <button
                          type="button"
                          className="w-full rounded-md px-1.5 py-1 text-left text-xs text-muted-foreground tabular-nums hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                          title={own ? undefined : "Изменить часы работы"}
                          disabled={own}
                          onClick={() => setHours({ master: m, date: d })}
                        >
                          {day ? (
                            <>
                              {day.windows.map((w) => (
                                <span key={w.start} className="block font-medium text-foreground">
                                  {w.start}–{w.end}
                                </span>
                              ))}
                              {day.breaks.map((w) => (
                                <span key={w.start} className="block">
                                  перерыв {w.start}–{w.end}
                                </span>
                              ))}
                            </>
                          ) : (
                            "Выходной"
                          )}
                        </button>
                        <div className="mt-1 space-y-1">
                          {list.map((b) => {
                            const pay = bookingPay(b, now);
                            return (
                              <button
                                key={b.id}
                                type="button"
                                onClick={() => onBooking({ mode: "view", id: b.id })}
                                className={cn(
                                  "block w-full rounded-md border-l-4 bg-blue-50 px-1.5 py-1 text-left text-xs hover:bg-blue-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                                  bookingKind(b) === "gift"
                                    ? "border-l-primary"
                                    : "border-l-blue-400",
                                  isPast(b, now) && "bg-muted hover:bg-accent",
                                  out.includes(b) && "border-l-amber-500 bg-amber-50",
                                )}
                              >
                                <span className="block font-semibold tabular-nums">
                                  {b.start_time}–{b.end_time}
                                </span>
                                <span className="block truncate">
                                  {b.client_name || "Без имени"}
                                </span>
                                <span className="block truncate text-muted-foreground">
                                  {lt(service(b.service_id)?.name)}
                                </span>
                                <span className={cn("block font-medium", PAY_TEXT[pay.tone])}>
                                  {b.outcome === "done" && "✓ "}
                                  {pay.text}
                                </span>
                                {out.includes(b) && (
                                  <span className="block text-amber-800">вне часов работы</span>
                                )}
                              </button>
                            );
                          })}
                          {!own && day && d >= now.date && !m.inactive && (
                            <Button
                              variant="ghost"
                              size="xs"
                              className="w-full text-muted-foreground"
                              aria-label={`Записать: ${dayLabel(d)}`}
                              onClick={() =>
                                onBooking({ mode: "new", date: d, specialistId: m.id })
                              }
                            >
                              <Plus />
                            </Button>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <HoursDialog target={hours} days={days} bookings={bookings} onClose={() => setHours(null)} />
      {confirmDialog}
    </div>
  );
}
