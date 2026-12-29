import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AltArrowLeft,
  AltArrowRight,
  Calendar,
  CalendarMinimalistic,
  CheckCircle,
  Gift,
  HandHeart,
  InfoCircle,
  Star,
  UserHeart,
  WalletMoney,
} from "@solar-icons/react";
import { toast } from "sonner";

import { CalendarPicker } from "@/components/calendar-picker";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { msg, useT } from "@/i18n";
import { clientCardQuery, type ClientCard } from "@/lib/client-card";
import { resetPageScrollPosition } from "@/lib/page-scroll";
import { isValidPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { TrainerDrawer } from "../trainer-drawer";
import { formatRating } from "../trainer-rating";
import { localDay, massageText, payoutMoney } from "../trainer/format";
import {
  addMinutes,
  freeDates,
  isEmail,
  masterFree,
  mastersFor,
  monthCells,
  nearestSlots,
  nextStep,
  servicesFor,
  shiftMonth,
  startsFor,
  stepNumber,
  type Flow,
  type MassageBooking,
  type MassageCatalog,
  type MassageMaster,
  type MassageSlots,
  type Selection,
  type Step,
} from "./logic";
import {
  MassageAvatar,
  MassageBookingDrawer,
  MassageCard,
  massageCalendarEvent,
  massageDay,
  massagePayment,
  massagePerson,
} from "./my-booking";
import {
  bookMassage,
  massageCatalogQuery,
  massageSlotsQuery,
  myMassageQuery,
  refreshMassage,
} from "./queries";

/**
 * «Запись» → «Массаж» (решение владельца 2026-12-28): шаги — как на сайте
 * записи booking.neba.space (начать с массажиста, даты или услуги), данные
 * клиента подставлены из карточки. Выбор сразу ведёт на следующий шаг.
 * `master` — массажист из ссылки (сотрудник клуба): кнопка «Записаться на
 * массаж» в его карточке открывает запись уже к нему.
 */

const PRIVACY_URL = "https://neba.space/privacy";

const chip =
  "min-h-10 rounded-full border border-border bg-card px-3.5 text-sm font-semibold tabular-nums transition active:scale-95 active:bg-primary/10";

export function MassageTab({ master }: { master?: string }) {
  const t = useT();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const catalog = useQuery(massageCatalogQuery(userId));
  const slots = useQuery(massageSlotsQuery(userId));
  const card = useQuery(clientCardQuery(userId));
  // Вкладка остаётся собранной (tab-panels.tsx), а запись каждый раз — сначала:
  // ушли с вкладки — шаги сбрасываются.
  const [visit, setVisit] = useState(0);
  useEffect(() => () => setVisit((n) => n + 1), []);

  if (!userId) return <Note>{t("Войдите в аккаунт, чтобы записаться")}</Note>;
  if ((catalog.isError && !catalog.data) || (slots.isError && !slots.data))
    return (
      <Note>
        <p>{t("Не удалось загрузить запись на массаж.")}</p>
        <Button
          className="mt-4"
          onClick={() => {
            void catalog.refetch();
            void slots.refetch();
          }}
        >
          {t("Повторить")}
        </Button>
      </Note>
    );
  if (catalog.isPending || slots.isPending || card.isPending) return <TabSkeleton />;
  if (!catalog.data || !slots.data || catalog.data.specialists.length === 0)
    return <Note>{t("Салон ещё настраивается. Загляните чуть позже.")}</Note>;
  return (
    <Wizard
      key={`${master ?? ""}:${visit}`}
      cat={catalog.data}
      slots={slots.data}
      card={card.data ?? null}
      userId={userId}
      userEmail={user?.email ?? ""}
      master={master}
    />
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <div className="p-4 pb-24">
      <Card className="flex flex-col items-center rounded-2xl p-6 text-center text-sm text-muted-foreground">
        {children}
      </Card>
    </div>
  );
}

function TabSkeleton() {
  return (
    <div className="space-y-3 p-4 pb-24" aria-hidden="true">
      <Skeleton className="h-7 w-52" />
      <Skeleton className="h-4 w-64" />
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-[84px] w-full rounded-2xl" />
      ))}
    </div>
  );
}

type Screen =
  | { kind: "start" }
  | { kind: "step"; flow: Flow; step: Step | "confirm"; sel: Selection }
  | { kind: "done"; booking: MassageBooking };

const FLOWS = [
  {
    flow: "master",
    Icon: UserHeart,
    title: msg("Выбрать массажиста"),
    text: msg("Массажист → услуга → дата и время"),
  },
  {
    flow: "date",
    Icon: CalendarMinimalistic,
    title: msg("Выбрать дату"),
    text: msg("Дата и время → услуга → массажист"),
  },
  {
    flow: "service",
    Icon: HandHeart,
    title: msg("Выбрать услугу"),
    text: msg("Услуга → массажист → дата и время"),
  },
] as const;

const STEP_TITLE: Record<Step | "confirm", string> = {
  master: msg("Выберите массажиста"),
  service: msg("Выберите услугу"),
  date: msg("Выберите дату и время"),
  confirm: msg("Подтверждение"),
};

function Wizard({
  cat,
  slots,
  card,
  userId,
  userEmail,
  master,
}: {
  cat: MassageCatalog;
  slots: MassageSlots;
  card: ClientCard | null;
  userId: string;
  userEmail: string;
  master?: string;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const mine = useQuery(myMassageQuery(userId));
  const [openBooking, setOpenBooking] = useState<MassageBooking | null>(null);
  // Пройденные экраны: «Назад» возвращает выбор, каким он был на прошлом шаге.
  const [stack, setStack] = useState<Screen[]>(() => {
    const m = master
      ? cat.specialists.find((x) => x.trainerId === master || x.id === master)
      : undefined;
    if (!m) return [{ kind: "start" }];
    const sel = { specialistId: m.id };
    return [{ kind: "start" }, { kind: "step", flow: "master", step: "service", sel }];
  });
  const screen = stack[stack.length - 1];

  const push = (s: Screen) => {
    setStack((prev) => [...prev, s]);
    resetPageScrollPosition();
  };
  const back = () => {
    setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
    resetPageScrollPosition();
  };
  const restart = () => {
    setStack([{ kind: "start" }]);
    resetPageScrollPosition();
  };
  const go = (flow: Flow, sel: Selection) =>
    push({ kind: "step", flow, step: nextStep(flow, sel), sel });

  if (screen.kind === "done") return <Done booking={screen.booking} onAgain={restart} />;

  if (screen.kind === "start") {
    const now = Date.now();
    const bookings = (mine.data?.bookings ?? []).filter((b) => new Date(b.endsAt).getTime() > now);
    const gifts = mine.data?.gifts ?? 0;
    return (
      <div className="space-y-6 p-4 pb-24">
        {bookings.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-xl font-semibold">{t("Ваши записи на массаж")}</h2>
            {bookings.map((b) => (
              <div key={b.id} className="space-y-1.5">
                <div className="text-xs font-semibold text-muted-foreground">
                  {massageDay(b.date, t)}
                </div>
                <MassageCard booking={b} onOpen={() => setOpenBooking(b)} />
              </div>
            ))}
          </section>
        )}
        <section>
          <h2 className="text-xl font-semibold">{t("Запись на массаж")}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t("Онлайн-запись за минуту. С чего начнём?")}
          </p>
          {gifts > 0 && (
            <div className="mt-3 flex items-center gap-2 rounded-2xl bg-primary/10 px-4 py-3 text-sm font-medium">
              <Gift className="h-5 w-5 shrink-0 text-primary" weight="BoldDuotone" />
              {t.plural(
                gifts,
                "У вас {n} подарочный массаж|У вас {n} подарочных массажа|У вас {n} подарочных массажей",
              )}
            </div>
          )}
          <div className="mt-3 space-y-3">
            {FLOWS.map(({ flow, Icon, title, text }) => (
              <button
                key={flow}
                type="button"
                onClick={() => go(flow, {})}
                className="flex w-full items-center gap-3 rounded-2xl border border-border bg-card p-4 text-left transition active:scale-[0.99] active:opacity-80"
              >
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/15">
                  <Icon className="h-7 w-7 text-primary" weight="BoldDuotone" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold leading-tight">{t(title)}</span>
                  <span className="mt-0.5 block text-sm leading-snug text-muted-foreground">
                    {t(text)}
                  </span>
                </span>
                <AltArrowRight className="h-5 w-5 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
        </section>
        <MassageBookingDrawer booking={openBooking} onClose={() => setOpenBooking(null)} />
      </div>
    );
  }

  const { flow, step, sel } = screen;
  const n = stepNumber(flow, step);
  const select = (patch: Selection) => go(flow, { ...sel, ...patch });
  /** Время успели занять: обратно к выбору времени со свежими данными. */
  const taken = () => {
    void refreshMassage(queryClient);
    const rest: Selection = { specialistId: sel.specialistId, serviceId: sel.serviceId };
    setStack([{ kind: "start" }, { kind: "step", flow: "service", step: "date", sel: rest }]);
    resetPageScrollPosition();
  };

  return (
    <div className="space-y-4 p-4 pb-24">
      <div>
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={back}
            className="-ml-2 inline-flex h-10 items-center gap-1 rounded-full px-2 text-sm font-semibold text-muted-foreground active:opacity-70"
          >
            <AltArrowLeft className="h-5 w-5" />
            {t("Назад")}
          </button>
          <span className="text-sm font-semibold tabular-nums text-muted-foreground">{n}/4</span>
        </div>
        <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-300"
            style={{ width: `${n * 25}%` }}
          />
        </div>
        <h2 className="mt-4 text-xl font-semibold">{t(STEP_TITLE[step])}</h2>
        {step !== "confirm" && <Chosen cat={cat} sel={sel} />}
      </div>
      <div key={`${step}-${n}`} className="content-enter">
        {step === "master" ? (
          <MasterStep
            cat={cat}
            slots={slots}
            sel={sel}
            onSelect={select}
            onOtherTime={(m) =>
              push({ kind: "step", flow, step: "date", sel: { ...sel, specialistId: m.id } })
            }
          />
        ) : step === "service" ? (
          <ServiceStep cat={cat} slots={slots} sel={sel} onSelect={select} />
        ) : step === "date" ? (
          <DateStep cat={cat} slots={slots} sel={sel} onSelect={select} />
        ) : (
          <Confirm
            cat={cat}
            sel={sel as Required<Selection>}
            card={card}
            userEmail={userEmail}
            gifts={mine.data?.gifts ?? 0}
            onTaken={taken}
            onDone={(booking) => {
              void refreshMassage(queryClient);
              setStack([{ kind: "done", booking }]);
              resetPageScrollPosition();
            }}
          />
        )}
      </div>
    </div>
  );
}

/** Уже выбранное — строкой под заголовком шага. */
function Chosen({ cat, sel }: { cat: MassageCatalog; sel: Selection }) {
  const t = useT();
  const m = cat.specialists.find((x) => x.id === sel.specialistId);
  const s = cat.services.find((x) => x.id === sel.serviceId);
  const parts = [
    m && massagePerson(m, t),
    s && massageText(s.name, t.locale),
    sel.date && sel.start && `${massageDay(sel.date, t)}, ${sel.start}`,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return <p className="mt-0.5 text-sm text-muted-foreground">{parts.join(" · ")}</p>;
}

type StepProps = {
  cat: MassageCatalog;
  slots: MassageSlots;
  sel: Selection;
  onSelect: (patch: Selection) => void;
};

function MasterStep({
  cat,
  slots,
  sel,
  onSelect,
  onOtherTime,
}: StepProps & { onOtherTime: (m: MassageMaster) => void }) {
  const t = useT();
  const [infoId, setInfoId] = useState<string | null>(null);
  const masters = mastersFor(cat, sel);
  const infoMaster = masters.find((m) => m.trainerId === infoId);
  const timeChosen = !!sel.date && !!sel.start;

  if (masters.length === 0) return <Empty>{t("Пока нет массажистов для этой услуги.")}</Empty>;
  return (
    <div className="space-y-3">
      {masters.map((m) => {
        const name = massagePerson(m, t);
        const free = masterFree(slots.slots, m, sel);
        const near = timeChosen ? null : nearestSlots(cat, slots.slots, m, sel.serviceId);
        const role = massageText(m.role, t.locale);
        return (
          <Card key={m.id} className={cn("overflow-hidden rounded-2xl", !free && "opacity-60")}>
            <div className="flex items-center">
              <button
                type="button"
                disabled={!free}
                onClick={() => onSelect({ specialistId: m.id })}
                className="flex min-w-0 flex-1 items-center gap-3 p-4 text-left transition active:opacity-70"
              >
                <MassageAvatar src={m.avatar} name={name} size={56} />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold leading-tight">{name}</span>
                  {role && (
                    <span className="mt-0.5 block text-sm text-muted-foreground">{role}</span>
                  )}
                  {m.ratingCount > 0 && m.ratingAvg != null && (
                    <span className="mt-1 flex items-center gap-1 text-sm">
                      <Star className="h-4 w-4 text-amber-400" weight="Bold" />
                      <span className="font-semibold tabular-nums">
                        {formatRating(m.ratingAvg, t)}
                      </span>
                      <span className="text-muted-foreground">
                        {t.plural(m.ratingCount, "{n} отзыв|{n} отзыва|{n} отзывов")}
                      </span>
                    </span>
                  )}
                  {!free && (
                    <span className="mt-1 block text-sm font-medium text-muted-foreground">
                      {t("занят(а) в это время")}
                    </span>
                  )}
                </span>
                {free && <AltArrowRight className="h-5 w-5 shrink-0 text-muted-foreground" />}
              </button>
              {m.trainerId && (
                <button
                  type="button"
                  aria-label={t("О массажисте и отзывы")}
                  onClick={() => setInfoId(m.trainerId)}
                  className="mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-primary active:bg-muted"
                >
                  <InfoCircle className="h-6 w-6" weight="BoldDuotone" />
                </button>
              )}
            </div>
            {free && !timeChosen && (
              <div className="border-t border-border/60 px-4 py-3">
                {near ? (
                  <>
                    <div className="text-xs text-muted-foreground">
                      {t("Ближайшее время: {date}", {
                        date: t.date(localDay(near.date), {
                          weekday: "short",
                          day: "numeric",
                          month: "long",
                        }),
                      })}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {near.starts.map((start) => (
                        <button
                          key={start}
                          type="button"
                          onClick={() => onSelect({ specialistId: m.id, date: near.date, start })}
                          className={chip}
                        >
                          {start}
                        </button>
                      ))}
                      <button type="button" onClick={() => onOtherTime(m)} className={chip}>
                        {t("Другое время")}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="text-sm text-muted-foreground">
                    {t("Свободного времени пока нет")}
                  </div>
                )}
              </div>
            )}
          </Card>
        );
      })}
      <TrainerDrawer
        trainerId={infoId}
        onClose={() => setInfoId(null)}
        onBookMassage={
          infoMaster && masterFree(slots.slots, infoMaster, sel)
            ? () => {
                setInfoId(null);
                onSelect({ specialistId: infoMaster.id });
              }
            : null
        }
      />
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <Card className="rounded-2xl p-6 text-center text-sm text-muted-foreground">{children}</Card>
  );
}

function ServiceStep({ cat, slots, sel, onSelect }: StepProps) {
  const t = useT();
  const [openId, setOpenId] = useState<string | null>(null);
  const services = servicesFor(cat, slots.slots, sel);
  if (services.length === 0) return <Empty>{t("Нет доступных услуг для этого выбора.")}</Empty>;
  return (
    <div className="space-y-3">
      {services.map((s) => {
        const text = massageText(s.description, t.locale) ?? "";
        const open = openId === s.id;
        return (
          <Card key={s.id} className="overflow-hidden rounded-2xl">
            <button
              type="button"
              onClick={() => onSelect({ serviceId: s.id })}
              className="block w-full text-left transition active:opacity-70"
            >
              {s.image && (
                <img src={s.image} alt="" className="aspect-[21/8] w-full object-cover" />
              )}
              <span className="flex items-center gap-3 px-4 pt-4">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold leading-tight">
                    {massageText(s.name, t.locale)}
                  </span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">
                    {t("{n} мин", { n: s.durationMin })}
                  </span>
                </span>
                <span className="shrink-0 text-lg font-semibold tabular-nums">
                  {payoutMoney(s.price, t)}
                </span>
                <AltArrowRight className="h-5 w-5 shrink-0 text-muted-foreground" />
              </span>
              {text && (
                <span
                  className={cn(
                    "mt-2 block whitespace-pre-line px-4 text-sm leading-relaxed text-foreground/80",
                    !open && "line-clamp-2",
                  )}
                >
                  {text}
                </span>
              )}
            </button>
            {text.length > 80 ? (
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpenId(open ? null : s.id)}
                className="min-h-11 px-4 text-sm font-semibold text-primary"
              >
                {open ? t("Свернуть") : t("Развернуть")}
              </button>
            ) : (
              <div className="h-4" />
            )}
          </Card>
        );
      })}
    </div>
  );
}

function DateStep({ cat, slots, sel, onSelect }: StepProps) {
  const t = useT();
  const dates = useMemo(() => freeDates(cat, slots.slots, sel), [cat, slots, sel]);
  const free = useMemo(() => new Set(dates), [dates]);
  const [picked, setPicked] = useState<string | null>(null);
  // Время могли занять, пока экран открыт: выбранный день сбрасывается сам.
  const date = picked && free.has(picked) ? picked : (dates[0] ?? null);
  const [monthShown, setMonth] = useState<string | null>(null);
  const month = monthShown ?? (date ?? slots.today).slice(0, 7);
  const arrow =
    "flex h-10 w-10 items-center justify-center rounded-full bg-muted disabled:opacity-40";

  if (dates.length === 0)
    return (
      <Empty>{t("Свободного времени пока нет. Попробуйте выбрать другого массажиста.")}</Empty>
    );
  return (
    <div className="space-y-5">
      <Card className="rounded-2xl p-3">
        <div className="mb-2 flex items-center justify-between">
          <button
            type="button"
            aria-label={t("Предыдущий месяц")}
            disabled={month <= slots.today.slice(0, 7)}
            onClick={() => setMonth(shiftMonth(month, -1))}
            className={arrow}
          >
            <AltArrowLeft className="h-5 w-5" />
          </button>
          <div className="font-semibold">
            {t.capitalize(t.date(localDay(`${month}-01`), { month: "long", year: "numeric" }))}
          </div>
          <button
            type="button"
            aria-label={t("Следующий месяц")}
            disabled={month >= slots.to.slice(0, 7)}
            onClick={() => setMonth(shiftMonth(month, 1))}
            className={arrow}
          >
            <AltArrowRight className="h-5 w-5" />
          </button>
        </div>
        <div className="grid grid-cols-7 text-center text-xs font-medium text-muted-foreground">
          {/* 5 января 2026 — понедельник. */}
          {[5, 6, 7, 8, 9, 10, 11].map((d) => (
            <div key={d} className="py-1">
              {t.capitalize(t.date(new Date(2026, 0, d), { weekday: "short" }))}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {monthCells(month).map((d, i) =>
            d === null ? (
              <span key={`e${i}`} />
            ) : (
              <button
                key={d}
                type="button"
                disabled={!free.has(d)}
                aria-pressed={d === date}
                aria-label={massageDay(d, t)}
                onClick={() => setPicked(d)}
                className={cn(
                  "mx-auto flex h-11 w-11 items-center justify-center rounded-full text-base tabular-nums transition",
                  d === date
                    ? "bg-primary font-bold text-primary-foreground"
                    : free.has(d)
                      ? "font-semibold active:bg-muted"
                      : "text-muted-foreground/40",
                )}
              >
                {Number(d.slice(8))}
              </button>
            ),
          )}
        </div>
      </Card>
      {date && (
        <div>
          <h3 className="font-semibold">{massageDay(date, t)}</h3>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {startsFor(cat, slots.slots, date, sel).map((start) => (
              <button
                key={start}
                type="button"
                onClick={() => onSelect({ date, start })}
                className={cn(chip, "min-h-11 px-0")}
              >
                {start}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Confirm({
  cat,
  sel,
  card,
  userEmail,
  gifts,
  onTaken,
  onDone,
}: {
  cat: MassageCatalog;
  sel: Required<Selection>;
  card: ClientCard | null;
  userEmail: string;
  gifts: number;
  onTaken: () => void;
  onDone: (b: MassageBooking) => void;
}) {
  const t = useT();
  const [name, setName] = useState(
    () =>
      [card?.first_name, card?.last_name].filter(Boolean).join(" ").trim() ||
      (card?.full_name?.trim() ?? ""),
  );
  const [phone, setPhone] = useState(card?.phone ?? "");
  const [email, setEmail] = useState(card?.email || userEmail);
  const [comment, setComment] = useState("");
  const [consent, setConsent] = useState(false);
  const [useGift, setUseGift] = useState(true);
  const [sending, setSending] = useState(false);
  const m = cat.specialists.find((x) => x.id === sel.specialistId);
  const s = cat.services.find((x) => x.id === sel.serviceId);
  if (!m || !s) return null;

  const gift = gifts > 0 && useGift;
  const badEmail = email.trim() !== "" && !isEmail(email);
  const ready = !!name.trim() && isValidPhone(phone) && isEmail(email) && consent;
  const master = massagePerson(m, t);

  const submit = async () => {
    if (!ready || sending) return;
    setSending(true);
    try {
      const res = await bookMassage({
        ...sel,
        name,
        phone,
        email,
        comment,
        consent,
        lang: t.locale,
        gift,
      });
      if (res.ok) return onDone(res.booking);
      if (res.reason === "taken") {
        toast.error(t("Это время уже заняли. Выберите другое."));
        return onTaken();
      }
      if (res.reason === "no_gift") setUseGift(false);
      toast.error(
        res.reason === "limit"
          ? t("У вас уже 5 предстоящих записей на массаж — больше записаться нельзя.")
          : res.reason === "no_gift"
            ? t("На эту дату подарочный массаж не действует. Можно записаться с оплатой на месте.")
            : res.reason === "no_client"
              ? t("Профиль клиента не найден. Обратитесь к администратору.")
              : t("Проверьте имя, телефон и почту."),
      );
    } catch {
      toast.error(t("Не удалось создать запись. Проверьте интернет и попробуйте ещё раз."));
    } finally {
      setSending(false);
    }
  };

  const payOptions = [
    { on: true, Icon: Gift, title: t("Подарочный массаж"), text: t("Бесплатно — спишется один") },
    {
      on: false,
      Icon: WalletMoney,
      title: t("Оплатить на месте"),
      text: payoutMoney(s.price, t),
    },
  ];

  return (
    <div className="space-y-5">
      <Card className="space-y-4 rounded-2xl p-4">
        <div className="flex items-center gap-3">
          <MassageAvatar src={m.avatar} name={master} size={64} />
          <div className="min-w-0">
            <div className="text-xs text-muted-foreground">{t("Массажист")}</div>
            <div className="font-semibold">{master}</div>
          </div>
        </div>
        <Fact label={t("Услуга")}>{massageText(s.name, t.locale)}</Fact>
        <Fact label={t("Дата и время")}>
          {massageDay(sel.date, t)}, {sel.start}–{addMinutes(sel.start, s.durationMin)}
        </Fact>
        <div className="flex items-baseline justify-between border-t border-border pt-3">
          <span className="text-muted-foreground">{t("Итого к оплате")}</span>
          <span className="text-xl font-semibold tabular-nums">
            {payoutMoney(gift ? 0 : s.price, t)}
          </span>
        </div>
      </Card>

      {gifts > 0 && (
        <div className="grid gap-2" role="radiogroup" aria-label={t("Оплата")}>
          {payOptions.map(({ on, Icon, title, text }) => (
            <button
              key={title}
              type="button"
              role="radio"
              aria-checked={useGift === on}
              onClick={() => setUseGift(on)}
              className={cn(
                "flex items-center gap-3 rounded-2xl border p-3.5 text-left transition",
                useGift === on ? "border-primary bg-primary/10" : "border-border bg-card",
              )}
            >
              <Icon className="h-6 w-6 shrink-0 text-primary" weight="BoldDuotone" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold leading-tight">{title}</span>
                <span className="block text-sm text-muted-foreground">{text}</span>
              </span>
              {useGift === on && (
                <CheckCircle className="h-5 w-5 shrink-0 text-primary" weight="Bold" />
              )}
            </button>
          ))}
        </div>
      )}

      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h3 className="text-lg font-semibold">{t("Ваши данные")}</h3>
        <Field label={t("Имя")}>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            maxLength={200}
          />
        </Field>
        <PhoneInput
          id="massage-phone"
          label={t("Номер телефона")}
          value={phone}
          onChange={setPhone}
        />
        <Field
          label={t("Почта")}
          hint={badEmail ? t("Проверьте адрес почты") : t("Сюда придёт подтверждение записи")}
          bad={badEmail}
        >
          <Input
            type="email"
            inputMode="email"
            autoCapitalize="none"
            autoComplete="email"
            aria-invalid={badEmail}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            maxLength={200}
          />
        </Field>
        <Field label={t("Комментарий")}>
          <Textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={1000}
            rows={3}
            placeholder={t("Пожелания к записи (необязательно)")}
          />
        </Field>
        <label className="flex cursor-pointer items-start gap-3 py-1">
          <Checkbox
            checked={consent}
            onCheckedChange={(v) => setConsent(v === true)}
            className="mt-0.5 h-6 w-6 rounded-lg"
          />
          <span className="text-sm leading-snug text-muted-foreground">
            {t(
              "Я согласен(а) на обработку моих персональных данных, в том числе специальных категорий, для оформления записи.",
            )}{" "}
            <a
              href={PRIVACY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-foreground underline"
            >
              {t("Политика обработки данных")}
            </a>
          </span>
        </label>
        <Button type="submit" className="w-full" disabled={!ready || sending}>
          {sending ? <Spinner /> : t("Записаться")}
        </Button>
      </form>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-medium">{children}</div>
    </div>
  );
}

function Field({
  label,
  hint,
  bad = false,
  children,
}: {
  label: string;
  hint?: string;
  bad?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      {children}
      {hint && (
        <span
          className={cn("mt-1 block text-xs", bad ? "text-destructive" : "text-muted-foreground")}
        >
          {hint}
        </span>
      )}
    </label>
  );
}

function Done({ booking: b, onAgain }: { booking: MassageBooking; onAgain: () => void }) {
  const t = useT();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const address = massageText(b.address, t.locale);
  return (
    <div className="content-enter space-y-5 p-4 pb-24">
      <div className="flex flex-col items-center pt-4 text-center">
        <CheckCircle className="pop-in h-20 w-20 text-emerald-500" weight="BoldDuotone" />
        <h2 className="mt-3 text-2xl font-semibold">{t("Вы записаны на массаж!")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("Подтверждение отправили на почту. Запись видна на главной.")}
        </p>
      </div>
      <Card className="space-y-3 rounded-2xl p-4">
        <Fact label={t("Услуга")}>{massageText(b.service, t.locale)}</Fact>
        <Fact label={t("Массажист")}>{massagePerson(b, t)}</Fact>
        <Fact label={t("Дата и время")}>
          {massageDay(b.date, t)}, {b.start}–{b.end}
        </Fact>
        <Fact label={t("Оплата")}>{massagePayment(b, t)}</Fact>
        {address && <Fact label={t("Адрес")}>{address}</Fact>}
      </Card>
      <div className="space-y-2">
        <Button className="w-full" onClick={() => setCalendarOpen(true)}>
          <Calendar weight="BoldDuotone" />
          {t("В календарь")}
        </Button>
        <Button className="w-full bg-muted text-foreground hover:bg-muted/80" onClick={onAgain}>
          {t("Записаться ещё раз")}
        </Button>
      </div>
      <CalendarPicker
        event={massageCalendarEvent(b, t)}
        open={calendarOpen}
        onOpenChange={setCalendarOpen}
      />
    </div>
  );
}
