import { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { PhoneInput, type PhoneValue } from "@/components/contact-inputs";
import { SearchableCombobox } from "@/components/searchable-combobox";
import {
  KindChip,
  MasterName,
  MassageClientName,
  parseAmount,
  PayMethodPicker,
  PhoneLink,
} from "@/components/massage/parts";
import { useConfirm } from "@/components/confirm-dialog";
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
import { FormField, InfoNote, SwitchRow } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusChip } from "@/components/ui/status-chip";
import { Textarea } from "@/components/ui/textarea";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { checkPhone, emailError, phoneForEditing } from "@/lib/contacts";
import type { ContentLang } from "@/lib/content-i18n";
import { formatDateTime, formatMoneyPrecise } from "@/lib/format";
import {
  massageBookingsQuery,
  massageDaysQuery,
  massageGiftsQuery,
  massageRpc,
  MASSAGE_KEY,
  useMassageAction,
  useMassageCatalog,
  type MassageClubClient,
} from "@/lib/massage/data";
import {
  bookingKind,
  dayLabel,
  freeSlots,
  isPast,
  KIND_LABEL,
  lt,
  masterName,
  SOURCE_LABEL,
  tbilisiNow,
  type BookingKind,
  type MassageBooking,
  type MassagePayMethod,
} from "@/lib/massage/logic";

export type BookingTarget =
  | { mode: "new"; date?: string; specialistId?: string; client?: Partial<MassageBooking> }
  | { mode: "view"; id: string };

/** Запись на массаж: новая или существующая (данные, перенос, оплата, отмена). */
export function BookingDialog({
  target,
  onClose,
}: {
  target: BookingTarget | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent anchor="top" className="max-w-xl">
        {target?.mode === "new" && <NewBooking target={target} onClose={onClose} />}
        {target?.mode === "view" && (
          <ViewBooking key={target.id} id={target.id} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

type Slot = { specialistId: string; serviceId: string; date: string; start: string };

/** Массажист, услуга, день и свободное время. */
function SlotFields({
  value,
  onChange,
  exceptId,
}: {
  value: Slot;
  onChange: (v: Slot) => void;
  exceptId?: string;
}) {
  const { specialists, services, settings } = useMassageCatalog();
  const { data: bookings = [] } = useQuery(massageBookingsQuery);
  const { data: days = [], isLoading } = useQuery({
    ...massageDaysQuery(value.date || tbilisiNow().date),
    placeholderData: keepPreviousData,
  });
  const masters = specialists.filter((s) => !s.inactive || s.id === value.specialistId);
  const master = specialists.find((s) => s.id === value.specialistId);
  const own = services.filter((s) => master?.service_ids.includes(s.id));
  const service = own.find((s) => s.id === value.serviceId);
  const slots =
    service && value.date
      ? freeSlots({
          date: value.date,
          specialistId: value.specialistId,
          durationMin: service.duration_min,
          rooms: settings?.rooms ?? 1,
          days,
          bookings,
          exceptId,
        })
      : [];
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Массажист" required>
          <Select
            value={value.specialistId}
            onValueChange={(id) => {
              const ids = specialists.find((s) => s.id === id)?.service_ids ?? [];
              onChange({
                ...value,
                specialistId: id,
                serviceId: ids.includes(value.serviceId)
                  ? value.serviceId
                  : (services.find((s) => ids.includes(s.id))?.id ?? ""),
                start: "",
              });
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Выберите" />
            </SelectTrigger>
            <SelectContent>
              {masters.map((m) => (
                <SelectItem key={m.id} value={m.id} textValue={masterName(m)}>
                  <MasterName master={m} />
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Дата" required>
          <Input
            type="date"
            value={value.date}
            onChange={(e) => onChange({ ...value, date: e.target.value, start: "" })}
          />
        </FormField>
      </div>
      <FormField label="Услуга" required>
        <Select
          value={value.serviceId}
          onValueChange={(serviceId) => onChange({ ...value, serviceId, start: "" })}
        >
          <SelectTrigger>
            <SelectValue placeholder={master ? "Выберите" : "Сначала массажист"} />
          </SelectTrigger>
          <SelectContent>
            {own.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {lt(s.name)} · {s.duration_min} мин · {formatMoneyPrecise(s.price)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <FormField label="Время" required htmlFor={null}>
        {slots.length > 0 ? (
          <div role="radiogroup" aria-label="Время" className="flex flex-wrap gap-2">
            {slots.map((s) => (
              <Button
                key={s}
                type="button"
                role="radio"
                aria-checked={s === value.start}
                size="sm"
                variant={s === value.start ? "default" : "outline"}
                className="tabular-nums"
                onClick={() => onChange({ ...value, start: s })}
              >
                {s}
              </Button>
            ))}
          </div>
        ) : (
          <InfoNote variant="empty">
            {isLoading
              ? "Загрузка…"
              : service && value.date
                ? "Свободного времени в этот день нет — выберите другой день или поправьте часы работы в расписании"
                : "Выберите массажиста, услугу и дату"}
          </InfoNote>
        )}
      </FormField>
    </>
  );
}

function useDefaultSlot(p: { date?: string; specialistId?: string }): Slot {
  const { specialists, services } = useMassageCatalog();
  const master =
    specialists.find((s) => s.id === p.specialistId) ?? specialists.find((s) => !s.inactive);
  return {
    specialistId: master?.id ?? "",
    serviceId: services.find((s) => master?.service_ids.includes(s.id))?.id ?? "",
    date: p.date ?? tbilisiNow().date,
    start: "",
  };
}

/** Клиент клуба: подставляет контакты и показывает подарочные массажи. */
function ClubClientPicker({
  value,
  onPick,
}: {
  value: MassageClubClient | null;
  onPick: (c: MassageClubClient | null) => void;
}) {
  const [search, setSearch] = useState("");
  const term = useDebouncedValue(search.trim(), 250);
  const { data = [], isFetching } = useQuery({
    queryKey: [MASSAGE_KEY, "club-clients", term],
    queryFn: () => massageRpc<MassageClubClient[]>("massage_client_search", { p_query: term }),
    enabled: term.length >= 3,
    placeholderData: keepPreviousData,
    meta: { errorMessage: "Не удалось найти клиента" },
  });
  return (
    <SearchableCombobox
      placeholder="Не выбран — внешний клиент"
      searchPlaceholder="Имя, телефон или почта"
      emptyText={
        term.length < 3 ? "Введите хотя бы 3 символа" : isFetching ? "Поиск…" : "Ничего не найдено"
      }
      value={value?.id ?? ""}
      selectedLabel={value?.name ?? undefined}
      onSearchChange={setSearch}
      onChange={(id) => onPick(data.find((c) => c.id === id) ?? null)}
      onClear={() => onPick(null)}
      options={(term.length >= 3 ? data : []).map((c) => ({
        value: c.id,
        label: c.name ?? "Без имени",
        hint: c.gifts > 0 ? `Подарочных массажей: ${c.gifts}` : (c.phone ?? c.email ?? ""),
        searchText: "",
      }))}
    />
  );
}

function NewBooking({
  target,
  onClose,
}: {
  target: Extract<BookingTarget, { mode: "new" }>;
  onClose: () => void;
}) {
  const { run, busy } = useMassageAction();
  const initial = useDefaultSlot(target);
  const [slot, setSlot] = useState<Slot>(initial);
  const [club, setClub] = useState<MassageClubClient | null>(null);
  const [name, setName] = useState(target.client?.client_name ?? "");
  const [phone, setPhone] = useState<PhoneValue>(() =>
    phoneForEditing(target.client?.client_phone),
  );
  const [email, setEmail] = useState(target.client?.client_email ?? "");
  const [lang, setLang] = useState<ContentLang>(target.client?.lang ?? "en");
  const [comment, setComment] = useState("");
  const [gift, setGift] = useState(false);

  const pick = (c: MassageClubClient | null) => {
    setClub(c);
    setGift(!!c && c.gifts > 0);
    if (!c) return;
    setName(c.name ?? "");
    setPhone(phoneForEditing(c.phone));
    setEmail(c.email ?? "");
  };

  const save = async () => {
    const p = checkPhone(phone.value, phone.country);
    if (!slot.start) return toast.error("Выберите время");
    if (!name.trim() && p.status === "empty") return toast.error("Укажите имя или телефон клиента");
    if (p.status === "invalid") return toast.error(p.error);
    if (email.trim() && emailError(email)) return toast.error("Проверьте почту клиента");
    const r = await run(
      "massage_booking_create",
      {
        p: {
          specialist_id: slot.specialistId,
          service_id: slot.serviceId,
          date: slot.date,
          start: slot.start,
          client_name: name,
          client_phone: p.status === "valid" ? p.e164 : "",
          client_email: email,
          client_id: club?.id ?? target.client?.client_id ?? null,
          comment,
          lang,
          gift,
        },
      },
      "Клиент записан",
    );
    if (r) onClose();
  };

  return (
    <DialogForm onSubmit={() => void save()}>
      <DialogHeader>
        <DialogTitle>Новая запись на массаж</DialogTitle>
        <DialogDescription>
          Время сразу закроется и на сайте записи. Клиенту с почтой уйдёт подтверждение, а за час —
          напоминание.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <SlotFields value={slot} onChange={setSlot} />
        <FormField
          label="Клиент клуба"
          tip="Найдите карточку, если массаж подарочный из абонемента клуба, — контакты подставятся сами. Внешнему клиенту карточка не нужна."
        >
          <ClubClientPicker value={club} onPick={pick} />
        </FormField>
        {club && club.gifts > 0 && (
          <SwitchRow
            title="Подарочный массаж"
            hint={`Осталось: ${club.gifts}. Спишется с абонемента клуба, вернётся при отмене.`}
            checked={gift}
            onCheckedChange={setGift}
          />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Имя">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField label="Почта" optional>
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Для подтверждения и напоминания"
            />
          </FormField>
        </div>
        <FormField label="Телефон">
          <PhoneInput value={phone} onChange={setPhone} />
        </FormField>
        <FormField label="Язык клиента" htmlFor={null}>
          <SegmentedControl
            aria-label="Язык клиента"
            value={lang}
            onChange={setLang}
            options={[
              { value: "ru", label: "Русский" },
              { value: "en", label: "Английский" },
              { value: "ka", label: "Грузинский" },
            ]}
          />
        </FormField>
        <FormField label="Комментарий" optional>
          <Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
        </FormField>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Отмена
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />}
          Записать
        </Button>
      </DialogFooter>
    </DialogForm>
  );
}

function ViewBooking({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: bookings } = useQuery(massageBookingsQuery);
  const { specialist, service } = useMassageCatalog();
  const b = bookings?.find((x) => x.id === id);
  const [mode, setMode] = useState<"view" | "move" | "edit">("view");
  if (!b) return null;
  if (mode === "move") return <MoveBooking b={b} onDone={() => setMode("view")} />;
  if (mode === "edit") return <EditClient b={b} onDone={() => setMode("view")} />;
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {dayLabel(b.date)}, {b.start_time}–{b.end_time}
        </DialogTitle>
        <DialogDescription>
          {lt(service(b.service_id)?.name) || "Услуга удалена"} ·{" "}
          {masterName(specialist(b.specialist_id))}
        </DialogDescription>
      </DialogHeader>
      <BookingBody b={b} onMode={setMode} onClose={onClose} />
    </>
  );
}

function BookingBody({
  b,
  onMode,
  onClose,
}: {
  b: MassageBooking;
  onMode: (m: "move" | "edit") => void;
  onClose: () => void;
}) {
  const { run, busy } = useMassageAction();
  const { confirm, confirmDialog } = useConfirm();
  const now = tbilisiNow();
  const past = isPast(b, now);
  const cancelled = b.status === "cancelled";
  const kind = bookingKind(b);
  const ids = useMemo(() => (b.client_id ? [b.client_id] : []), [b.client_id]);
  const { data: gifts } = useQuery({ ...massageGiftsQuery(ids), enabled: ids.length > 0 });
  const giftsLeft = gifts?.[0]?.left_count ?? 0;
  const [amount, setAmount] = useState(String(b.client_paid_amount ?? b.price));

  const pay = (method: MassagePayMethod | null) => {
    const value = parseAmount(amount);
    if (Number.isNaN(value)) return void toast.error("Сумма — неотрицательное число");
    void run(
      "massage_booking_client_paid",
      { p_id: b.id, p_method: method, p_amount: value },
      method ? "Оплата отмечена" : "Отметка снята",
    );
  };

  const cancel = async () => {
    const ok = await confirm({
      title: "Отменить запись?",
      description: past
        ? "Сеанс уже прошёл: запись уйдёт из финансов, письма не отправляются."
        : `Время освободится на сайте записи. ${b.client_email ? "Клиент и массажист получат письмо об отмене." : "Почты у клиента нет — предупредите его сами."}${b.gift ? " Подарочный массаж вернётся клиенту." : ""}`,
      confirmLabel: "Отменить запись",
      cancelLabel: "Не отменять",
    });
    if (!ok) return;
    if (await run("massage_booking_cancel", { p_id: b.id }, "Запись отменена")) onClose();
  };

  const facts: [string, React.ReactNode][] = [
    ["Телефон", <PhoneLink key="p" phone={b.client_phone} />],
    ["Почта", b.client_email || "—"],
    ["Откуда", `${SOURCE_LABEL[b.source]}${b.created_by_name ? ` · ${b.created_by_name}` : ""}`],
    ["Создана", formatDateTime(b.created_at)],
    [
      "Напоминание",
      b.reminder_sent_at
        ? `Отправлено ${formatDateTime(b.reminder_sent_at)}`
        : !b.client_email
          ? "Нет почты"
          : past || cancelled
            ? "Не отправлялось"
            : "Уйдёт за час до сеанса",
    ],
    ...(b.comment ? [["Комментарий", b.comment] as [string, React.ReactNode]] : []),
  ];

  return (
    <>
      <DialogBody className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-base">
          <MassageClientName name={b.client_name} clientId={b.client_id} />
          {cancelled ? (
            <StatusChip tone="negative">
              Отменена{b.cancelled_by_name ? `: ${b.cancelled_by_name}` : ""}
            </StatusChip>
          ) : (
            <KindChip kind={kind} />
          )}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="min-w-0 break-words">{v}</dd>
            </div>
          ))}
        </dl>
        {!cancelled && (
          <div className="space-y-4 rounded-lg border p-4">
            {kind !== "gift" && giftsLeft > 0 && (
              <InfoNote variant="info">
                У клиента есть подарочные массажи из абонемента клуба: {giftsLeft}. Выберите
                «Подарочный», чтобы списать один.
              </InfoNote>
            )}
            <FormField
              label="Чем оплачен сеанс"
              htmlFor={null}
              tip="По абонементу — визит спишется с абонемента на массаж по телефону клиента. Подарочный — с абонемента клуба."
            >
              <SegmentedControl
                aria-label="Чем оплачен сеанс"
                value={kind}
                onChange={(k: BookingKind) =>
                  void run(
                    "massage_booking_set_kind",
                    { p_id: b.id, p_kind: k },
                    `Оплата: ${KIND_LABEL[k].toLowerCase()}`,
                  )
                }
                options={(["self", "membership", "gift"] as BookingKind[]).map((k) => ({
                  value: k,
                  label: KIND_LABEL[k],
                }))}
              />
            </FormField>
            {kind === "self" && (
              <FormField
                label={
                  b.client_paid_at
                    ? `Оплачено ${formatDateTime(b.client_paid_at)}`
                    : `Оплата клиента — нажмите способ (цена ${formatMoneyPrecise(b.price)})`
                }
                htmlFor={null}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    inputMode="decimal"
                    aria-label="Сумма, ₾"
                    className="w-24"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                  <PayMethodPicker value={b.client_payment_method ?? ""} onChange={pay} />
                  {b.client_paid_at && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => pay(null)}
                    >
                      Снять отметку
                    </Button>
                  )}
                </div>
              </FormField>
            )}
            <SwitchRow
              title={`Выплачено массажисту: ${formatMoneyPrecise(b.payout)}`}
              hint={b.paid_at ? formatDateTime(b.paid_at) : undefined}
              checked={!!b.paid_at}
              disabled={busy}
              onCheckedChange={(on) =>
                void run("massage_bookings_payout", { p_ids: [b.id], p_paid: on })
              }
            />
          </div>
        )}
      </DialogBody>
      <DialogFooter>
        {!cancelled && (
          <Button
            variant="destructive"
            className="sm:mr-auto"
            disabled={busy}
            onClick={() => void cancel()}
          >
            Отменить запись
          </Button>
        )}
        <Button variant="outline" onClick={() => onMode("edit")}>
          Изменить клиента
        </Button>
        {!cancelled && !past && <Button onClick={() => onMode("move")}>Перенести</Button>}
      </DialogFooter>
      {confirmDialog}
    </>
  );
}

function MoveBooking({ b, onDone }: { b: MassageBooking; onDone: () => void }) {
  const { run, busy } = useMassageAction();
  const [slot, setSlot] = useState<Slot>({
    specialistId: b.specialist_id,
    serviceId: b.service_id,
    date: b.date,
    start: b.start_time,
  });
  const save = async () => {
    if (!slot.start) return toast.error("Выберите время");
    const r = await run(
      "massage_booking_move",
      {
        p_id: b.id,
        p_specialist: slot.specialistId,
        p_service: slot.serviceId,
        p_date: slot.date,
        p_start: slot.start,
      },
      "Запись перенесена",
    );
    if (r) onDone();
  };
  return (
    <DialogForm onSubmit={() => void save()}>
      <DialogHeader>
        <DialogTitle>Перенести запись</DialogTitle>
        <DialogDescription>
          Сейчас: {dayLabel(b.date)}, {b.start_time}. Клиенту с почтой и массажисту уйдёт письмо.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <SlotFields value={slot} onChange={setSlot} exceptId={b.id} />
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Назад
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />}
          Перенести
        </Button>
      </DialogFooter>
    </DialogForm>
  );
}

function EditClient({ b, onDone }: { b: MassageBooking; onDone: () => void }) {
  const { run, busy } = useMassageAction();
  const [name, setName] = useState(b.client_name ?? "");
  const [phone, setPhone] = useState<PhoneValue>(() => phoneForEditing(b.client_phone));
  const [email, setEmail] = useState(b.client_email ?? "");
  const [comment, setComment] = useState(b.comment ?? "");
  const [club, setClub] = useState<MassageClubClient | null>(
    b.client_id
      ? { id: b.client_id, name: b.client_name, phone: b.client_phone, email: null, gifts: 0 }
      : null,
  );
  const save = async () => {
    const p = checkPhone(phone.value, phone.country);
    // Номер из прежней системы мог быть записан как угодно — нетронутый не мешает.
    const untouched = phone.value === phoneForEditing(b.client_phone).value;
    if (p.status === "invalid" && !untouched) return toast.error(p.error);
    if (email.trim() && email.trim() !== b.client_email && emailError(email))
      return toast.error("Проверьте почту клиента");
    const r = await run(
      "massage_booking_update",
      {
        p_id: b.id,
        p: {
          client_name: name,
          client_phone:
            p.status === "valid" && !untouched ? p.e164 : untouched ? b.client_phone : "",
          client_email: email,
          comment,
          client_id: club?.id ?? null,
        },
      },
      "Запись сохранена",
    );
    if (r) onDone();
  };
  return (
    <DialogForm onSubmit={() => void save()}>
      <DialogHeader>
        <DialogTitle>Клиент записи</DialogTitle>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Имя">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField label="Почта">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </FormField>
        </div>
        <FormField label="Телефон">
          <PhoneInput value={phone} onChange={setPhone} />
        </FormField>
        <FormField
          label="Карточка в клубе"
          tip="Связь с клиентом клуба: по ней списываются подарочные массажи."
        >
          <ClubClientPicker value={club} onPick={setClub} />
        </FormField>
        <FormField label="Комментарий">
          <Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
        </FormField>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Назад
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />}
          Сохранить
        </Button>
      </DialogFooter>
    </DialogForm>
  );
}
