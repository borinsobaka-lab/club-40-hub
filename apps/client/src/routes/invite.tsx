import { createFileRoute, Link } from "@tanstack/react-router";
import { Children, type ReactNode } from "react";
import { APP_BRAND } from "@/lib/terms";
import { AltArrowLeft } from "@solar-icons/react";

import inviteGift from "@/assets/invite-gift.webp";
import { GlowBlobs, PageShell } from "@/components/page-shell";
import { GIFT_TRAININGS, InviteReward, InviteShare } from "@/formats/packages/invite-share";
import { getTranslator, useT } from "@/i18n";

export const Route = createFileRoute("/invite")({
  head: ({ match }) => {
    const t = getTranslator(match.context.locale);
    return {
      meta: [
        { title: t("Пригласи подругу — {brand}", { brand: APP_BRAND }) },
        {
          name: "description",
          content: t("Приведите подругу в студию — и вы обе получите по 2 тренировки в подарок."),
        },
      ],
    };
  },
  component: InvitePage,
});

/**
 * Огоньки шапки — мелкие (.blobs-small), вразброс и поверх картинки, в том
 * числе на самом подарке (решение владельца 2026-10-12: без ореола вокруг
 * подарка — иначе видно, что он в круге). Левый верхний угол огонька, %
 * шапки.
 */
const HEADER_BLOBS = [
  { top: "4%", left: "70%" },
  { top: "18%", left: "6%" },
  { top: "30%", left: "52%" },
  { top: "46%", left: "24%" },
  { top: "58%", left: "72%" },
  { top: "74%", left: "40%" },
  { top: "2%", left: "34%" },
];

/**
 * «Пригласи подругу» (пакетное приложение, решение владельца 2026-10-12):
 * открывается кнопкой-подарком на главной. Сверху — тёмная зона с огоньками
 * и иллюстрацией подарка, как на онбординге (края картинки растворяются в
 * фоне, .art-fade), ниже — белая панель с описанием акции, она прокручивается
 * поверх шапки (PageShell). Акция: подруга пришла по приглашению и оформила
 * абонемент — обе получают по 2 тренировки. Начисляет администратор студии,
 * в приложении — только описание и «Пригласить» (системное «Поделиться»).
 */
function InvitePage() {
  const t = useT();
  return (
    <PageShell
      header={
        <div className="relative bg-[#2A2B2F] pb-8">
          {/* Свой слой огоньков поверх картинки (фон шапки непрозрачный —
              общие огоньки каркаса здесь не видны, иначе их вдвое больше). */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[1]">
            <GlowBlobs positions={HEADER_BLOBS} className="blobs-small" />
          </div>
          <div className="relative z-[2] px-4 pt-2">
            <Link
              to="/"
              className="-ml-2 inline-flex h-10 items-center gap-1 rounded-full px-2 text-sm font-medium text-white/80 transition active:bg-white/10"
            >
              <AltArrowLeft className="h-5 w-5" />
              {t("Назад")}
            </Link>
          </div>
          <div className="mx-auto h-60 w-60">
            <img src={inviteGift} alt="" className="art-fade-soft h-full w-full object-contain" />
          </div>
          <div className="relative z-[2] px-4">
            <h1 className="text-3xl font-semibold leading-tight">{t("Пригласи подругу")}</h1>
            <p className="mt-1 text-sm text-white/70">
              {t("Вам и подруге — по {n} тренировки в подарок", { n: GIFT_TRAININGS })}
            </p>
          </div>
        </div>
      }
    >
      <Blocks>
        <Block>
          <p className="text-[15px] leading-relaxed text-foreground/90">
            {t(
              "Тренироваться вместе веселее. Приведите подругу в студию — и, когда она оформит абонемент, мы подарим по {n} тренировки и ей, и вам.",
              { n: GIFT_TRAININGS },
            )}
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <InviteReward label={t("тренировки вам")} />
            <InviteReward label={t("тренировки подруге")} />
          </div>
        </Block>

        <Block title={t("Как это работает")}>
          <ol className="space-y-4">
            <Step n={1} title={t("Пригласите подругу")}>
              {t(
                "Нажмите «Пригласить» и отправьте ей приглашение — или просто расскажите о студии.",
              )}
            </Step>
            <Step n={2} title={t("Подруга приходит в студию")}>
              {t("Пусть скажет администратору, что пришла от вас, — назовёт ваше имя.")}
            </Step>
            <Step n={3} title={t("Подарок обеим")} last>
              {t(
                "Когда подруга оформит абонемент, вам и ей начислят по {n} бесплатные тренировки.",
                { n: GIFT_TRAININGS },
              )}
            </Step>
          </ol>
        </Block>

        <Block title={t("Условия")}>
          <ul className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <li className="flex gap-2">
              <Dot />
              {t("Подарок начисляется, когда приглашённая подруга оформит абонемент.")}
            </li>
            <li className="flex gap-2">
              <Dot />
              {t("Подруга — новая клиентка студии: раньше у нас не занималась.")}
            </li>
            <li className="flex gap-2">
              <Dot />
              {t("Тренировки добавляет администратор студии — подробности можно уточнить у него.")}
            </li>
          </ul>
          <InviteShare className="mt-6" />
        </Block>
      </Blocks>
    </PageShell>
  );
}

/** Смысловые блоки с серыми разделителями — как на главной и в анкете. */
function Blocks({ children }: { children: ReactNode }) {
  const items = Children.toArray(children);
  return (
    <div className="overflow-hidden rounded-t-3xl bg-muted">
      {items.map((child, i) => {
        const first = i === 0;
        const last = i === items.length - 1;
        return (
          <div
            key={i}
            className={`bg-background ${first ? "" : "mt-3 rounded-t-[14px]"} ${
              last ? "" : "rounded-b-[14px]"
            }`}
          >
            {child}
          </div>
        );
      })}
    </div>
  );
}

function Block({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="px-4 pb-5 pt-5">
      {title && <h2 className="mb-4 text-xl font-semibold leading-tight">{title}</h2>}
      {children}
    </section>
  );
}

function Step({
  n,
  title,
  last = false,
  children,
}: {
  n: number;
  title: string;
  last?: boolean;
  children: ReactNode;
}) {
  return (
    <li className="relative flex gap-3">
      {/* Линия к следующему шагу. */}
      {!last && (
        <span
          aria-hidden="true"
          className="absolute bottom-[-1rem] left-[15px] top-9 w-0.5 rounded-full bg-primary/20"
        />
      )}
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
        {n}
      </span>
      <div className="min-w-0 pt-1">
        <div className="font-semibold leading-tight">{title}</div>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{children}</p>
      </div>
    </li>
  );
}

function Dot() {
  return <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />;
}
