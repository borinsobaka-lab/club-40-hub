import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AltArrowRight,
  Calendar,
  CalendarMinimalistic,
  CheckCircle,
  Gift,
  MapPoint,
  Phone,
  WalletMoney,
} from "@solar-icons/react";
import { toast } from "sonner";

import { BottomDrawer } from "@/components/bottom-drawer";
import { CalendarPicker } from "@/components/calendar-picker";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import {
  SquircleAvatar,
  SquircleAvatarFallback,
  SquircleAvatarImage,
} from "@/components/ui/squircle-avatar";
import { useT, type Translator } from "@/i18n";
import type { CalendarEvent } from "@/lib/calendar";
import { mediaUrl } from "@/lib/media";
import { cn } from "@/lib/utils";
import { trainerInitials } from "../entries";
import { localDay, massageText, payoutMoney } from "../trainer/format";
import type { MassageText } from "../trainer/queries";
import { BookedLabel } from "../workout-card";
import type { MassageBooking } from "./logic";
import { cancelMassage, refreshMassage } from "./queries";

/** Своя запись на массаж: карточка («Записи» на главной, вкладка «Массаж») и окно. */

export function massagePerson(
  p: { firstName: MassageText; lastName: MassageText },
  t: Translator,
): string {
  return [massageText(p.firstName, t.locale), massageText(p.lastName, t.locale)]
    .filter(Boolean)
    .join(" ");
}

/** «Пятница, 16 октября». */
export function massageDay(date: string, t: Translator) {
  return t.capitalize(t.date(localDay(date), { weekday: "long", day: "numeric", month: "long" }));
}

export function MassageAvatar({
  src,
  name,
  size,
}: {
  src: string | null;
  name: string;
  size: number;
}) {
  return (
    <SquircleAvatar size={size} className="shrink-0">
      {src && <SquircleAvatarImage src={src} alt={name} />}
      <SquircleAvatarFallback className="bg-muted text-[10px] font-semibold text-muted-foreground">
        {trainerInitials(name)}
      </SquircleAvatarFallback>
    </SquircleAvatar>
  );
}

const bookingPhoto = (b: MassageBooking) => mediaUrl(b.photo, "trainer-photos") ?? b.avatar;

/** Чем оплачен сеанс. */
export function massagePayment(b: MassageBooking, t: Translator) {
  if (b.kind === "gift") return t("Подарочный массаж");
  if (b.kind === "membership") return t("По абонементу на массаж");
  if (b.kind === "trial") return t("Пробный сеанс");
  return t("Оплата на месте: {amount}", { amount: payoutMoney(b.price, t) });
}

export function massageCalendarEvent(b: MassageBooking, t: Translator): CalendarEvent {
  return {
    id: `massage-${b.id}`,
    title: `${massageText(b.service, t.locale) ?? t("Массаж")} — NEBA`,
    startsAt: b.startsAt,
    endsAt: b.endsAt,
    description: `${t("Массажист")}: ${massagePerson(b, t)}`,
    location: massageText(b.address, t.locale) || null,
  };
}

const minutesOf = (b: MassageBooking) =>
  Math.round((new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60_000);

export function MassageCard({
  booking: b,
  onOpen,
}: {
  booking: MassageBooking;
  onOpen: () => void;
}) {
  const t = useT();
  const name = massagePerson(b, t);
  return (
    <Card className="relative w-full overflow-hidden rounded-lg">
      <span className="absolute bottom-0 left-0 top-0 w-1.5 bg-teal-400" />
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-3 p-3 pl-4 text-left transition active:opacity-80"
      >
        <div className="flex w-12 shrink-0 flex-col items-center justify-center">
          <div className="text-center text-base font-black leading-tight tabular-nums">
            {b.start}
          </div>
          <div className="mt-0.5 text-xs font-medium tabular-nums text-muted-foreground">
            {t("{n} мин", { n: minutesOf(b) })}
          </div>
        </div>
        <div className="ml-1 min-w-0 flex-1">
          <div className="text-xs font-medium text-teal-700 dark:text-teal-300">{t("Массаж")}</div>
          <div className="break-words font-semibold leading-snug">
            {massageText(b.service, t.locale)}
          </div>
          <div className="mt-1.5 flex min-w-0 items-center gap-2">
            <MassageAvatar src={bookingPhoto(b)} name={name} size={26} />
            <span className="truncate text-sm font-medium text-muted-foreground">{name}</span>
          </div>
          <div className="mt-1.5 flex items-start gap-1 text-xs font-semibold leading-tight text-emerald-600 dark:text-emerald-400">
            <CheckCircle className="pop-in h-3.5 w-3.5 shrink-0" weight="Bold" />
            <BookedLabel startsAt={b.startsAt} />
          </div>
        </div>
        <AltArrowRight className="h-5 w-5 shrink-0 text-muted-foreground" />
      </button>
    </Card>
  );
}

function Row({ Icon, children }: { Icon: typeof Calendar; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-background">
        <Icon className="h-5 w-5 text-primary" weight="BoldDuotone" />
      </span>
      <div className="min-w-0 text-[15px] leading-snug">{children}</div>
    </div>
  );
}

export function MassageBookingDrawer({
  booking,
  onClose,
}: {
  booking: MassageBooking | null;
  onClose: () => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  // Пока шторка закрывается, в ней остаётся последняя запись.
  const [shown, setShown] = useState(booking);
  if (booking && booking !== shown) setShown(booking);
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const b = shown;
  if (!b) return null;

  const service = massageText(b.service, t.locale) ?? t("Массаж");
  const name = massagePerson(b, t);
  const address = massageText(b.address, t.locale);
  const when = `${massageDay(b.date, t)}, ${b.start}–${b.end}`;
  const started = new Date(b.startsAt).getTime() <= Date.now();

  const cancel = async () => {
    setPending(true);
    try {
      const res = await cancelMassage(b.id);
      if (!res.ok && res.reason === "started") {
        toast.error(t("Сеанс уже начался — запись не отменить"));
        return;
      }
      await refreshMassage(queryClient);
      toast.success(t("Запись отменена"));
      onClose();
    } catch (e) {
      toast.error(t("Не удалось отменить запись: {error}", { error: (e as Error).message ?? "" }));
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <BottomDrawer
        open={booking !== null}
        onOpenChange={(o) => {
          if (!o) onClose();
        }}
        title={service}
        description={t("Массаж")}
        footer={
          <div className="flex gap-2">
            {!started && (
              <button
                type="button"
                disabled={pending}
                onClick={() => setAsking(true)}
                className={cn(
                  buttonVariants(),
                  "flex-1 border border-foreground bg-white text-red-500 hover:bg-white/90 disabled:opacity-60",
                )}
              >
                {pending ? <Spinner /> : t("Отменить запись")}
              </button>
            )}
            <button
              type="button"
              onClick={() => setCalendarOpen(true)}
              className={cn(buttonVariants(), "flex-1")}
            >
              <Calendar weight="BoldDuotone" />
              {t("В календарь")}
            </button>
          </div>
        }
      >
        <div className="space-y-3 rounded-2xl bg-muted p-4">
          <div className="flex items-center gap-3">
            <MassageAvatar src={bookingPhoto(b)} name={name} size={40} />
            <div className="min-w-0">
              <div className="text-xs text-muted-foreground">{t("Массажист")}</div>
              <div className="truncate font-semibold">{name}</div>
            </div>
          </div>
          <Row Icon={CalendarMinimalistic}>{when}</Row>
          <Row Icon={b.kind === "gift" ? Gift : WalletMoney}>{massagePayment(b, t)}</Row>
          {address && <Row Icon={MapPoint}>{address}</Row>}
          {b.phone && (
            <Row Icon={Phone}>
              <a href={`tel:${b.phone.replace(/[^\d+]/g, "")}`} className="font-medium underline">
                {b.phone}
              </a>
            </Row>
          )}
        </div>
      </BottomDrawer>

      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle>{t("Отменить запись?")}</DialogTitle>
            <DialogDescription>
              <span className="block font-medium text-foreground">{service}</span>
              <span className="block">{when}</span>
              {b.kind === "gift" && (
                <span className="mt-1 block">{t("Подарочный массаж вернётся на баланс.")}</span>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => setAsking(false)}
              className={cn(buttonVariants(), "flex-1 bg-muted text-foreground hover:bg-muted/80")}
            >
              {t("Не отменять")}
            </button>
            <button
              type="button"
              onClick={() => {
                setAsking(false);
                void cancel();
              }}
              className={cn(buttonVariants(), "flex-1 bg-red-500 text-white hover:bg-red-500/90")}
            >
              {t("Отменить запись")}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <CalendarPicker
        event={massageCalendarEvent(b, t)}
        open={calendarOpen}
        onOpenChange={setCalendarOpen}
      />
    </>
  );
}
