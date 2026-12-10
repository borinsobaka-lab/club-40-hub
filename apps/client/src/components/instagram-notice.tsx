import { useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AltArrowRight, InfoCircle, Phone } from "@solar-icons/react";

import { Button, buttonVariants } from "@/components/ui/button";
import { useClubSettings } from "@/hooks/use-club-settings";
import { useT } from "@/i18n";
import {
  MessengerIcon,
  STUDIO_WHATSAPP_URL,
  TelegramIcon,
  WhatsAppIcon,
} from "@/formats/packages/studio-contacts";
import { isWhatsAppUrl, whatsAppWithText } from "@/lib/new-year-promo";
import { cn } from "@/lib/utils";

/** Telegram и Facebook Messenger Lady Stretch — одни на сеть. */
const TELEGRAM_URL = "https://t.me/ls_saburtalo";
const MESSENGER_URL = "https://m.me/61550881054749";

/**
 * Кнопки мессенджеров и «Позвонить в студию» — смотримой студии, как
 * «Написать» и «Позвонить» на главной. WhatsApp — ссылка «Написать»
 * студии, если это WhatsApp (иначе общий номер); `whatsappText` — готовое
 * первое сообщение.
 */
export function StudioContactButtons({ whatsappText }: { whatsappText?: string }) {
  const t = useT();
  const club = useClubSettings();
  const waBase = isWhatsAppUrl(club.write_url) ? club.write_url! : STUDIO_WHATSAPP_URL;
  const contacts = [
    {
      key: "wa",
      label: t("Написать в WhatsApp"),
      href: whatsappText ? whatsAppWithText(waBase, whatsappText) : waBase,
      Icon: WhatsAppIcon,
      color: "bg-[#25D366]",
    },
    {
      key: "tg",
      label: t("Написать в Telegram"),
      href: TELEGRAM_URL,
      Icon: TelegramIcon,
      color: "bg-[#2AABEE]",
    },
    {
      key: "fb",
      label: t("Написать в Messenger"),
      href: MESSENGER_URL,
      Icon: MessengerIcon,
      color: "bg-[#0A7CFF]",
    },
  ];
  return (
    <div className="space-y-2">
      {contacts.map(({ key, label, href, Icon, color }) => (
        <a
          key={key}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(buttonVariants(), "w-full text-white hover:opacity-90", color)}
        >
          <Icon className="h-5 w-5" />
          {label}
        </a>
      ))}
      {club.call_url && (
        <a href={club.call_url} className={cn(buttonVariants({ variant: "secondary" }), "w-full")}>
          <Phone className="h-5 w-5" weight="Bold" />
          {t("Позвонить в студию")}
        </a>
      )}
    </div>
  );
}

/** Оранжевая плашка «Instagram временно недоступен» с текстом ограничения. */
export function InstagramNoticeText({ className }: { className?: string }) {
  const t = useT();
  return (
    <div
      className={cn(
        "flex gap-3 rounded-2xl bg-orange-50 p-4 text-orange-950 ring-1 ring-orange-200",
        className,
      )}
    >
      <InfoCircle className="mt-0.5 h-5 w-5 shrink-0 text-orange-500" weight="Bold" />
      <p className="text-[14px] leading-snug">
        <span className="font-semibold">{t("Instagram временно недоступен.")}</span>{" "}
        {t(
          "Нам поставили ограничение на отправку сообщений — свяжитесь с нами в Telegram, WhatsApp или Facebook Messenger.",
        )}
      </p>
    </div>
  );
}

/**
 * Плашка на главной под «Написать / Позвонить / Фидбэк» (решение владельца
 * 2026-12-10, пакетное приложение): Instagram ограничен — нажатие открывает
 * небольшое окно с объяснением и кнопками мессенджеров.
 */
export function InstagramNoticePlate() {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <button
          type="button"
          className="flex w-full items-center gap-3 rounded-2xl bg-orange-400/15 px-3.5 py-3 text-left ring-1 ring-orange-300/40 transition"
        >
          <InfoCircle className="h-5 w-5 shrink-0 text-orange-300" weight="Bold" />
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold leading-tight text-orange-100">
              {t("Instagram временно недоступен")}
            </span>
            <span className="mt-0.5 block text-[12px] leading-tight text-orange-100/70">
              {t("Пишите нам в WhatsApp, Telegram или Messenger")}
            </span>
          </span>
          <AltArrowRight className="h-4 w-4 shrink-0 text-orange-200/80" weight="Bold" />
        </button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-24px)] w-[calc(100%-32px)] max-w-sm -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-3xl bg-background p-5 shadow-xl outline-none no-scrollbar duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-orange-100">
            <InfoCircle className="h-7 w-7 text-orange-500" weight="Bold" />
          </div>
          <DialogPrimitive.Title className="mt-3 text-center text-xl font-semibold">
            {t("Как с нами связаться")}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            {t("Instagram временно недоступен")}
          </DialogPrimitive.Description>
          <InstagramNoticeText className="mt-4" />
          <div className="mt-4">
            <StudioContactButtons />
          </div>
          <DialogPrimitive.Close asChild>
            <Button className="mt-4 w-full bg-zinc-200 text-zinc-900 hover:bg-zinc-300">
              {t("Закрыть")}
            </Button>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
