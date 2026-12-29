import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Share } from "@solar-icons/react";
import { toast } from "sonner";

import inviteGift from "@/assets/invite-gift-button.webp";
import { buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/hooks/use-auth";
import { useHomeStudioName } from "@/hooks/use-viewed-studio";
import { clientCardQuery } from "@/lib/client-card";
import { cn } from "@/lib/utils";
import { useT, type Translator } from "@/i18n";

/** Сколько тренировок в подарок — и пригласившей, и подруге. */
export const GIFT_TRAININGS = 2;

/** Ссылка в приглашении — страница записи студии. */
const INVITE_URL = "https://lady-stretch.one/hello";

/**
 * Текст приглашения (шаблон владельца 2026-10-12): студия, имя и фамилия
 * пригласившей — чтобы администратор точно понял, от кого подруга, — и
 * ссылка последней строкой.
 */
function inviteMessage(t: Translator, studio: string, name: string): string {
  return [
    t("Привет! 💗"),
    "",
    t("Приглашаю тебя в {studio}!", { studio }),
    "",
    name
      ? t(
          "Если при покупке абонемента скажешь, что ты от меня ({name}), нам обеим подарят по {n} тренировки 🎁",
          { name, n: GIFT_TRAININGS },
        )
      : t(
          "Если при покупке абонемента скажешь, что ты от меня, нам обеим подарят по {n} тренировки 🎁",
          { n: GIFT_TRAININGS },
        ),
    "",
    INVITE_URL,
  ].join("\n");
}

async function copy(text: string, t: Translator) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(t("Приглашение скопировано — вставьте его в чат с подругой"));
  } catch {
    toast.error(t("Не удалось скопировать приглашение"));
  }
}

/**
 * Сразу в мессенджер: откроется выбор чата с готовым текстом. Telegram
 * получает весь текст в url: с отдельными url и text он ставит ссылку перед
 * текстом, а нужно — в конце, как в системном «Поделиться».
 */
const MESSENGERS: {
  name: string;
  color: string;
  icon: ReactNode;
  href: (message: string) => string;
}[] = [
  {
    name: "WhatsApp",
    color: "#25D366",
    icon: <WhatsAppGlyph />,
    href: (m) => `https://wa.me/?text=${encodeURIComponent(m)}`,
  },
  {
    name: "Telegram",
    color: "#2AABEE",
    icon: <TelegramGlyph />,
    href: (m) => `https://t.me/share/url?url=${encodeURIComponent(m)}`,
  },
  {
    name: "Viber",
    color: "#7360F2",
    icon: <ViberGlyph />,
    href: (m) => `viber://forward?text=${encodeURIComponent(m)}`,
  },
];

/**
 * Кнопки приглашения: системное «Поделиться», мессенджеры и «Скопировать» —
 * одни и те же в разделе «Пригласи подругу» и в окне у своей записи.
 */
export function InviteShare({ className }: { className?: string }) {
  const t = useT();
  const { user } = useAuth();
  const studioName = useHomeStudioName();
  const { data: client } = useQuery(clientCardQuery(user?.id ?? null));
  const fullName =
    [client?.first_name?.trim(), client?.last_name?.trim()].filter(Boolean).join(" ") ||
    client?.full_name?.trim() ||
    "";

  const message = inviteMessage(t, studioName ?? "Lady Stretch", fullName);

  // Системное «Поделиться» (на телефоне — выбор мессенджера и сразу
  // человека); где его нет — копируем текст.
  const shareNative = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ text: message });
        return;
      }
      await copy(message, t);
    } catch (e) {
      // Закрытое окно «Поделиться» — не ошибка.
      if (e instanceof DOMException && e.name === "AbortError") return;
      await copy(message, t);
    }
  };

  return (
    <div className={className}>
      <button type="button" onClick={shareNative} className={cn(buttonVariants(), "w-full")}>
        <Share weight="BoldDuotone" />
        {t("Пригласить подругу")}
      </button>
      <div className="mt-4 text-center text-xs text-muted-foreground">
        {t("Или отправьте сразу в мессенджер")}
      </div>
      <div className="mx-auto mt-2 grid max-w-xs grid-cols-4 gap-1">
        {MESSENGERS.map((m) => (
          <a
            key={m.name}
            href={m.href(message)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-w-0 flex-col items-center gap-1 text-[11px] text-muted-foreground"
          >
            <span
              className="flex h-12 w-12 items-center justify-center rounded-full text-white transition active:scale-95"
              style={{ backgroundColor: m.color }}
            >
              {m.icon}
            </span>
            {m.name}
          </a>
        ))}
        <button
          type="button"
          onClick={() => copy(message, t)}
          className="flex min-w-0 flex-col items-center gap-1 text-[11px] text-muted-foreground"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-foreground transition active:scale-95">
            <Copy className="h-5 w-5" weight="BoldDuotone" />
          </span>
          {t("Скопировать")}
        </button>
      </div>
    </div>
  );
}

/** «+2 тренировки вам / подруге». */
export function InviteReward({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl bg-primary/10 px-3 py-2">
      <span className="text-xl font-black leading-none text-primary tabular-nums">
        +{GIFT_TRAININGS}
      </span>
      <span className="text-xs font-medium leading-tight">{label}</span>
    </div>
  );
}

/**
 * «Пригласить» в окне своей записи (решение владельца 2026-12-29): коротко
 * об акции и те же кнопки, что в разделе «Пригласи подругу».
 */
export function InviteDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-sm overflow-y-auto rounded-2xl px-5 [&>*]:min-w-0">
        <DialogHeader className="items-center text-center sm:text-center">
          <img src={inviteGift} alt="" className="mb-2 h-20 w-20 rounded-full object-cover" />
          <DialogTitle className="text-xl">{t("Пригласи подругу")}</DialogTitle>
          <DialogDescription className="text-[15px] leading-relaxed">
            {t(
              "Когда подруга придёт к нам и оформит абонемент, мы подарим по {n} тренировки и ей, и вам.",
              { n: GIFT_TRAININGS },
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          <InviteReward label={t("тренировки вам")} />
          <InviteReward label={t("тренировки подруге")} />
        </div>
        <InviteShare />
      </DialogContent>
    </Dialog>
  );
}

function WhatsAppGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden="true">
      <path d="M12 2.2a9.7 9.7 0 0 0-8.4 14.6L2.3 21.8l5.1-1.3A9.7 9.7 0 1 0 12 2.2zm0 17.7a8 8 0 0 1-4.1-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8 8 0 1 1 12 19.9zm4.4-6c-.2-.1-1.4-.7-1.7-.8-.2-.1-.4-.1-.5.1l-.8 1c-.1.2-.3.2-.5.1a6.6 6.6 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.5-.4h-.5a.9.9 0 0 0-.7.3 2.8 2.8 0 0 0-.9 2.1 4.9 4.9 0 0 0 1 2.6 11.2 11.2 0 0 0 4.3 3.8c1.6.7 2.2.7 3 .6a2.6 2.6 0 0 0 1.7-1.2 2.1 2.1 0 0 0 .2-1.2c-.1-.1-.3-.2-.5-.3z" />
    </svg>
  );
}

function TelegramGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden="true">
      <path d="M20.7 3.6 2.9 10.5c-1.2.5-1.2 1.2-.2 1.5l4.6 1.4 1.7 5.3c.2.6.4.8.8.8s.6-.2.9-.5l2.2-2.1 4.6 3.4c.8.5 1.4.2 1.6-.8l2.9-13.9c.3-1.3-.4-1.9-1.3-1.5zM9.6 14.2l-.4 3.9-1.3-4.3 9.5-6-7.8 6.4z" />
    </svg>
  );
}

function ViberGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-6 w-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 2.5c5.2 0 8.5 2.6 8.5 7.8s-3.3 7.8-8.5 7.8h-1.3L7.5 21v-3.4c-2.6-1.1-4-3.6-4-7.3 0-5.2 3.3-7.8 8.5-7.8z" />
      <path
        d="M9.3 7.3c.3-.3.7-.3.9 0l.9 1.2c.2.3.2.7-.1.9l-.4.4c.4 1 1.2 1.8 2.2 2.2l.4-.4c.2-.3.6-.3.9-.1l1.2.9c.3.2.3.6 0 .9l-.6.6c-.5.5-1.3.6-1.9.3a7.5 7.5 0 0 1-3.8-3.8c-.3-.6-.2-1.4.3-1.9z"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}
