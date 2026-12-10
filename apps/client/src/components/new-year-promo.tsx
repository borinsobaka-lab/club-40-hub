import { useEffect, useRef } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useRouterState } from "@tanstack/react-router";
import { AltArrowRight, CalendarMinimalistic, Gift, InfoCircle, Phone } from "@solar-icons/react";

import { Snowfall } from "@/components/snowfall";
import { Button, buttonVariants } from "@/components/ui/button";
import { useClubSettings } from "@/hooks/use-club-settings";
import { useT } from "@/i18n";
import {
  MessengerIcon,
  STUDIO_WHATSAPP_URL,
  TelegramIcon,
  WhatsAppIcon,
} from "@/formats/packages/studio-contacts";
import {
  closePromo,
  isWhatsAppUrl,
  openPromo,
  usePromoState,
  whatsAppWithText,
} from "@/lib/new-year-promo";
import { cn } from "@/lib/utils";

/** Telegram и Facebook Messenger Lady Stretch — одни на сеть. */
const TELEGRAM_URL = "https://t.me/ls_saburtalo";
const MESSENGER_URL = "https://m.me/61550881054749";

/** Через сколько после открытия главной показать окно: экран успевает отрисоваться. */
const SHOW_DELAY_MS = 1200;

/** Высота сжатой обложки, залипшей сверху окна. */
const COLLAPSED_PX = 76;

/**
 * Новогодняя акция (решение владельца 2026-12-10, lib/new-year-promo.ts):
 * окно со снегом. Само открывается один раз на главной; потом — по нажатию на
 * полоску `NewYearPromoStrip`. Стоит в AppShell (`__root.tsx`) рядом с
 * NPS-опросом — тот ждёт, пока окно не закроют.
 */
export function NewYearPromoHost() {
  const promo = usePromoState();
  const onHome = useRouterState({ select: (s) => s.location.pathname === "/" });

  useEffect(() => {
    if (!promo.active || promo.seen || promo.open || !onHome) return;
    const timer = window.setTimeout(openPromo, SHOW_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [promo.active, promo.seen, promo.open, onHome]);

  if (!promo.active) return null;
  return <NewYearPromoDialog open={promo.open} />;
}

/** Полоска акции во всю ширину над профилем в шапке главной. */
export function NewYearPromoStrip() {
  const t = useT();
  const promo = usePromoState();
  if (!promo.active || !promo.seen) return null;
  return (
    <button
      type="button"
      onClick={openPromo}
      className="promo-strip relative mb-2 flex w-full items-center gap-2.5 overflow-hidden px-4 py-2.5 text-left text-white active:opacity-90 transition"
    >
      <Snowfall className="opacity-80" />
      <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/20">
        <Gift className="h-[18px] w-[18px]" weight="Bold" />
      </span>
      <span className="relative min-w-0 flex-1 leading-tight">
        <span className="block text-[14px] font-semibold">
          {t("Новогодняя акция: скидки до 45%")}
        </span>
        <span className="block text-[12px] text-white/85">
          {t("Только 10–12 декабря — узнать подробнее")}
        </span>
      </span>
      <AltArrowRight className="relative h-5 w-5 shrink-0" weight="Bold" />
    </button>
  );
}

function NewYearPromoDialog({ open }: { open: boolean }) {
  const t = useT();
  const contentRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  // На сколько уезжает обложка до залипания: её высота минус сжатая полоса.
  const rangeRef = useRef(0);

  const onScroll = () => {
    const hero = heroRef.current;
    const box = contentRef.current;
    if (!hero || !box || !rangeRef.current) return;
    const p = Math.min(1, Math.max(0, box.scrollTop / rangeRef.current));
    hero.style.setProperty("--p", p.toFixed(3));
  };

  // Высота обложки зависит от языка и ширины — меряем при открытии и при
  // изменении размера.
  useEffect(() => {
    if (!open) return;
    let ro: ResizeObserver | null = null;
    const frame = window.requestAnimationFrame(() => {
      const hero = heroRef.current;
      if (!hero) return;
      const measure = () => {
        rangeRef.current = Math.max(0, hero.offsetHeight - COLLAPSED_PX);
        hero.style.top = `${-rangeRef.current}px`;
        onScroll();
      };
      measure();
      ro = new ResizeObserver(measure);
      ro.observe(hero);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      ro?.disconnect();
    };
  }, [open]);
  // Кнопки — смотримой студии, как «Написать» и «Позвонить» на главной.
  const club = useClubSettings();
  const greeting = t("Здравствуйте! Хочу абонемент по новогодней акции 🎁");
  const whatsapp = whatsAppWithText(
    isWhatsAppUrl(club.write_url) ? club.write_url : STUDIO_WHATSAPP_URL,
    greeting,
  );

  const contacts = [
    {
      key: "wa",
      label: t("Написать в WhatsApp"),
      href: whatsapp,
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
    <DialogPrimitive.Root open={open} onOpenChange={(next) => !next && closePromo()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          ref={contentRef}
          onScroll={onScroll}
          onOpenAutoFocus={(e) => e.preventDefault()}
          // Касание мимо окна его не закрывает — только «Закрыть» внизу.
          onInteractOutside={(e) => e.preventDefault()}
          className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-24px)] w-[calc(100%-24px)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-3xl bg-background shadow-xl outline-none no-scrollbar duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
        >
          {/* Обложка: ночное небо с огоньком бренда и снегом. При прокрутке
              уезжает вверх и залипает нижней полосой высотой COLLAPSED_PX
              (sticky с отрицательным top — без пересчёта раскладки на каждом
              кадре); крупный текст гаснет, проявляется строка «подарок +
              скидка». Ход — переменная --p (0…1) из onScroll. */}
          <div
            ref={heroRef}
            className="promo-hero sticky z-10 overflow-hidden px-5 pb-5 pt-4 text-center text-white"
            style={{ top: 0 }}
          >
            <Snowfall />
            <div className="promo-hero-full relative">
              <div className="promo-gift mx-auto flex h-12 w-12 items-center justify-center rounded-[17px] bg-white/15 ring-1 ring-white/25">
                <Gift className="h-7 w-7" weight="BoldDuotone" />
              </div>
              <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[13px] font-semibold text-primary">
                <CalendarMinimalistic className="h-4 w-4" weight="Bold" />
                {t("Только 3 дня · 10–12 декабря")}
              </span>
              <div className="mt-2 text-[15px] font-medium text-white/85">
                {t("Скидки на все абонементы")}
              </div>
              <div className="text-[56px] font-black leading-none tracking-tight tabular-nums">
                {t("до 45%")}
              </div>
              <div className="mt-1.5 text-[15px] text-white/85">{t("Экономия до 600 ₾")}</div>
            </div>
            <div
              className="promo-hero-mini pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-3 px-5 text-left"
              style={{ height: COLLAPSED_PX }}
              aria-hidden="true"
            >
              <div className="promo-gift flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px] bg-white/15 ring-1 ring-white/25">
                <Gift className="h-6 w-6" weight="BoldDuotone" />
              </div>
              <div className="min-w-0 leading-tight">
                <div className="text-[15px] font-bold">{t("Скидка на абонементы до 45%")}</div>
                <div className="text-[13px] text-white/80">{t("Только 10–12 декабря")}</div>
              </div>
            </div>
          </div>

          <div className="space-y-4 p-5 pb-4">
            <div className="text-center">
              <DialogPrimitive.Title className="text-[26px] font-semibold leading-tight [text-wrap:balance]">
                {t("Новогодний подарок от Lady Stretch 🎁")}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-2 text-[15px] leading-snug text-muted-foreground">
                {t(
                  "Идеальный момент продлить абонемент по специальной цене, чтобы не терять прогресс и продолжать занятия в любимой студии.",
                )}
              </DialogPrimitive.Description>
            </div>

            <ul className="space-y-2.5 rounded-2xl bg-muted p-4">
              <PromoPoint
                title={t("Уже есть абонемент? Продлите выгодно")}
                text={t(
                  "Покупайте даже при действующем абонементе: новый начнёт действовать с первого посещения.",
                )}
              />
              <PromoPoint
                title={t("Скидка на все абонементы")}
                text={t("До 45% — чем больше занятий, тем выгоднее.")}
              />
            </ul>

            <div className="flex gap-3 rounded-2xl bg-amber-50 p-4 text-amber-950 ring-1 ring-amber-200">
              <InfoCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" weight="Bold" />
              <p className="text-[14px] leading-snug">
                <span className="font-semibold">{t("Instagram временно недоступен.")}</span>{" "}
                {t(
                  "Нам поставили ограничение на отправку сообщений — свяжитесь с нами в Telegram, WhatsApp или Facebook Messenger.",
                )}
              </p>
            </div>

            <div className="text-center">
              <div className="text-[17px] font-semibold">
                {t("Какое количество занятий вы рассматриваете? ❤️")}
              </div>
              <div className="mt-1 text-[14px] text-muted-foreground">
                {t("Напишите нам — поможем выбрать лучшее предложение.")}
              </div>
            </div>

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
                <a
                  href={club.call_url}
                  className={cn(buttonVariants({ variant: "secondary" }), "w-full")}
                >
                  <Phone className="h-5 w-5" weight="Bold" />
                  {t("Позвонить в студию")}
                </a>
              )}
            </div>

            <p className="text-center text-[12px] text-muted-foreground">
              {t("Цены акции действуют до конца дня 12 декабря.")}
            </p>
          </div>
          {/* Закрыть — только внизу, после разделителя (решение владельца
              2026-12-10: крестик сверху закрывали машинально, не читая). */}
          <div className="border-t border-border px-5 pb-5 pt-4">
            <DialogPrimitive.Close asChild>
              <Button variant="secondary" className="w-full">
                {t("Закрыть")}
              </Button>
            </DialogPrimitive.Close>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function PromoPoint({ title, text }: { title: string; text: string }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-[13px] font-bold text-primary-foreground">
        ✓
      </span>
      <span>
        <span className="block text-[15px] font-semibold leading-snug">{title}</span>
        <span className="block text-[14px] leading-snug text-muted-foreground">{text}</span>
      </span>
    </li>
  );
}
