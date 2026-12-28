import { useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ImageIcon } from "lucide-react";
import { toast } from "sonner";

import { ContentLangLabel, ContentLangSwitch } from "@/components/content-lang";
import { ClientNameLink } from "@/components/client-name-link";
import { CardSkeleton } from "@/components/skeletons";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { FormField, InfoNote } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StatusChip, type StatusTone } from "@/components/ui/status-chip";
import { Textarea } from "@/components/ui/textarea";
import type { ContentLang } from "@/lib/content-i18n";
import { formatPhone, initials } from "@/lib/format";
import { massageStatusQuery, withText } from "@/lib/massage/data";
import {
  KIND_LABEL,
  masterName,
  PAY_LABEL,
  PAY_METHODS,
  type BookingKind,
  type LText,
  type MassageBooking,
  type MassagePayMethod,
  type MassageSpecialist,
} from "@/lib/massage/logic";

export const MASSAGE_SETTINGS_URL = "/massage/settings";

/** Раздел работает после подключения сайта записи — до того вместо данных объяснение. */
export function MassageGate({ children }: { children: ReactNode }) {
  const { data: status, isLoading } = useQuery(massageStatusQuery);
  if (isLoading) return <CardSkeleton rows={6} />;
  if (status?.ready) return children;
  return (
    <InfoNote variant="info" className="max-w-2xl space-y-2 text-sm">
      <p className="font-semibold">Массаж ещё не подключён к порталу</p>
      <p>
        Записи, клиенты и расписание пока живут в прежней админке массажа и появятся здесь сами, как
        только сайт записи начнёт работать с базой портала. Сайт и прежняя админка при этом
        продолжат работать.
      </p>
      {status?.can_connect && (
        <Button asChild size="sm">
          <Link to={MASSAGE_SETTINGS_URL}>Подключить</Link>
        </Button>
      )}
    </InfoNote>
  );
}

const KIND_TONE: Record<BookingKind, StatusTone> = {
  self: "neutral",
  membership: "info",
  gift: "strong",
};
export function KindChip({ kind }: { kind: BookingKind }) {
  return <StatusChip tone={KIND_TONE[kind]}>{KIND_LABEL[kind]}</StatusChip>;
}

/** Оплата клиента одним чипом. */
export function ClientPayChip({ b }: { b: MassageBooking }) {
  if (b.gift) return <KindChip kind="gift" />;
  if (b.membership) return <KindChip kind="membership" />;
  if (b.client_paid_at)
    return (
      <StatusChip tone="positive">
        {b.client_payment_method ? PAY_LABEL[b.client_payment_method] : "Оплачено"}
      </StatusChip>
    );
  return <StatusChip tone="warning">Не отмечена</StatusChip>;
}

export function MasterAvatar({
  master,
  className = "size-6 text-[10px]",
}: {
  master: MassageSpecialist | undefined;
  className?: string;
}) {
  const name = masterName(master);
  return (
    <Avatar className={className}>
      {master?.avatar && <AvatarImage src={master.avatar} alt={name} />}
      <AvatarFallback>{initials(name)}</AvatarFallback>
    </Avatar>
  );
}

export function MasterName({ master }: { master: MassageSpecialist | undefined }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <MasterAvatar master={master} />
      <span className="truncate">{masterName(master)}</span>
    </span>
  );
}

/** Имя клиента: есть карточка в клубе — открывает её. */
export function MassageClientName({
  name,
  clientId,
}: {
  name: string | null;
  clientId: string | null;
}) {
  const text = name || "Без имени";
  return clientId ? (
    <ClientNameLink clientId={clientId} crmLink={null}>
      {text}
    </ClientNameLink>
  ) : (
    <span className="font-medium">{text}</span>
  );
}

export function PhoneLink({ phone }: { phone: string | null }) {
  if (!phone) return <span className="text-muted-foreground">—</span>;
  return (
    <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="whitespace-nowrap hover:underline">
      {formatPhone(phone)}
    </a>
  );
}

export function PayMethodPicker({
  value,
  onChange,
}: {
  value: MassagePayMethod | "";
  onChange: (v: MassagePayMethod) => void;
}) {
  return (
    <SegmentedControl
      aria-label="Способ оплаты"
      value={value as MassagePayMethod}
      onChange={onChange}
      options={PAY_METHODS.map((m) => ({ value: m, label: PAY_LABEL[m] }))}
    />
  );
}

/** Язык текстов формы: сайт записи показывает тексты на трёх языках. */
export function useTextLang(texts: LText[]) {
  const [lang, setLang] = useState<ContentLang>("ru");
  const switcher = (
    <ContentLangSwitch tr={{ lang, setLang, filled: (l) => texts.some((t) => !!t?.[l]?.trim()) }} />
  );
  return { lang, switcher };
}

export function LangField({
  label,
  lang,
  value,
  onChange,
  multiline,
  required,
  tip,
}: {
  label: string;
  lang: ContentLang;
  value: LText;
  onChange: (v: LText) => void;
  multiline?: boolean;
  required?: boolean;
  tip?: string;
}) {
  const props = {
    value: value[lang] ?? "",
    placeholder: lang === "ru" ? undefined : (value.ru ?? undefined),
    onChange: (e: { target: { value: string } }) => onChange(withText(value, lang, e.target.value)),
  };
  return (
    <FormField
      label={<ContentLangLabel lang={lang}>{label}</ContentLangLabel>}
      required={required}
      tip={tip}
    >
      {multiline ? <Textarea rows={3} {...props} /> : <Input {...props} />}
    </FormField>
  );
}

/** Картинка хранится в самой строке (сайт записи берёт её оттуда) — уменьшаем. */
async function toDataUrl(file: File, max: number): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  // У JPEG нет прозрачности: без подложки фон PNG стал бы чёрным.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

export function PictureField({
  label,
  value,
  onChange,
  round,
  max = 800,
}: {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
  round?: boolean;
  max?: number;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <FormField label={label} htmlFor={null}>
      <div className="flex items-center gap-3">
        <span
          className={`flex h-16 shrink-0 items-center justify-center overflow-hidden border bg-muted text-muted-foreground ${round ? "w-16 rounded-full" : "w-24 rounded-md"}`}
        >
          {value ? (
            <img src={value} alt="" className="size-full object-cover" />
          ) : (
            <ImageIcon className="size-5" />
          )}
        </span>
        <input
          ref={input}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file)
              toDataUrl(file, max)
                .then(onChange)
                .catch(() => toast.error("Не удалось прочитать картинку"));
          }}
        />
        <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()}>
          {value ? "Заменить" : "Загрузить"}
        </Button>
        {value && (
          <Button type="button" variant="destructive" size="sm" onClick={() => onChange(null)}>
            Удалить
          </Button>
        )}
      </div>
    </FormField>
  );
}

/** Сумма из поля: «1 200,50» → 1200.5; пусто — null, не число — NaN. */
export function parseAmount(raw: string): number | null {
  const v = raw.trim().replace(/\s/g, "").replace(",", ".");
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}
