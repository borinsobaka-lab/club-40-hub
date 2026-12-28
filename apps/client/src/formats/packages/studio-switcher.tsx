import { useState } from "react";
import { AltArrowDown, CheckSquare, MapPoint } from "@solar-icons/react";
import { toast } from "sonner";

import { useLocalize, useT } from "@/i18n";
import { BottomDrawer } from "@/components/bottom-drawer";
import { Button, buttonVariants } from "@/components/ui/button";
import { GoogleMapsIcon, YandexMapsIcon } from "@/components/map-icons";
import { cn } from "@/lib/utils";
import { mediaUrl } from "@/lib/media";
import type { Studio } from "@/hooks/use-studios";
import {
  setViewedStudioIds,
  useFormatStudios,
  useStudioNames,
  useViewedStudios,
} from "@/hooks/use-viewed-studio";
import { toggleStudio } from "@/lib/studio-selection";

/**
 * Плашка «какие студии выбраны» на главной и в расписании (пакетное
 * приложение, решение владельца 2026-10-11). По нажатию — список студий
 * формата; выбор меняет новости, услуги, контакты, расписание и сотрудников
 * (useViewedStudios).
 *
 * С 2026-12-28 (решение владельца) студий можно отметить несколько: названия
 * в плашке — через запятую, в списке — квадратные галочки. Отметка действует
 * сразу, шторка остаётся открытой до «Готово»; последнюю студию снять нельзя.
 *
 * Список упрощён (решение владельца 2026-11-14 — глаза разбегались от трёх
 * розовых «Выбрать» и шести кнопок карт): строка студии нажимается целиком,
 * кнопок выбора нет. Выбранная — розовая рамка, заливка и галочка; остальные —
 * карточка с тенью и пустой клеткой. Фото клуба крупнее (studios.photo_url),
 * название без общего начала («Lady Stretch»). Метки «Ваша студия» нет
 * (решение владельца 2026-11-14: абонемент действует во всех студиях). Карты
 * — одна кнопка «На карте», раскрывает «Google Карты» / «Яндекс Карты»
 * (studios.google_maps_url / yandex_maps_url; нет ссылки — нет кнопки). Ссылка
 * открывается в новой вкладке — на телефоне её перехватывает приложение карт.
 */
export function StudioSwitcher() {
  const t = useT();
  const loc = useLocalize();
  const { studioIds, homeStudioId, multiple } = useViewedStudios();
  const { data: studios = [] } = useFormatStudios();
  const { nameOf, joined } = useStudioNames();
  const [open, setOpen] = useState(false);
  // Порядок строк — на момент открытия: иначе строки прыгали бы под пальцем.
  const [firstIds, setFirstIds] = useState<string[]>([]);
  const canSwitch = studios.length > 1;
  // Одна — полное название, несколько — короткие через запятую.
  const label = multiple
    ? joined(studioIds)
    : loc(studios.find((s) => s.id === studioIds[0]))?.name;

  if (!label) return null;

  const toggle = (id: string) => {
    const next = toggleStudio(studioIds, id);
    if (!next) {
      toast.info(t("Должна быть выбрана хотя бы одна студия"));
      return;
    }
    // Только своя студия — сбрасываем выбор: дальше по карточке клиента.
    setViewedStudioIds(next.length === 1 && next[0] === homeStudioId ? [] : next);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (!canSwitch) return;
          setFirstIds(studioIds);
          setOpen(true);
        }}
        className="flex w-full items-center gap-3 rounded-2xl bg-white/10 px-3 py-2.5 text-left transition"
      >
        {/* Только названия (решение владельца 2026-10-12: без адреса и метки),
            адрес — в списке студий. */}
        <span
          className={cn(
            "min-w-0 flex-1 text-sm font-semibold leading-tight text-white",
            multiple ? "line-clamp-3" : "truncate",
          )}
        >
          {label}
        </span>
        {canSwitch && (
          <span className="flex shrink-0 items-center gap-0.5 text-xs font-semibold text-white/80">
            {multiple ? t("Студии: {n}", { n: studioIds.length }) : t("Выбрать студии")}
            <AltArrowDown className="h-4 w-4" />
          </span>
        )}
      </button>

      <BottomDrawer
        open={open}
        onOpenChange={setOpen}
        title={t("Выберите студии")}
        description={t("Можно отметить несколько — покажем их расписание вместе.")}
        footer={
          <Button className="w-full" onClick={() => setOpen(false)}>
            {t("Готово")}
          </Button>
        }
      >
        <ul className="space-y-3">
          {/* Выбранные — первыми (решение владельца 2026-11-10). */}
          {[...studios]
            .sort((a, b) => Number(firstIds.includes(b.id)) - Number(firstIds.includes(a.id)))
            .map(loc)
            .map((s) => (
              <StudioRow
                key={s.id}
                studio={s}
                title={nameOf(s.id) ?? s.name}
                active={studioIds.includes(s.id)}
                onToggle={() => toggle(s.id)}
              />
            ))}
        </ul>
      </BottomDrawer>
    </>
  );
}

function StudioRow({
  studio: s,
  title,
  active,
  onToggle,
}: {
  studio: Studio;
  title: string;
  active: boolean;
  onToggle: () => void;
}) {
  const t = useT();
  const [mapsOpen, setMapsOpen] = useState(false);
  const photo = mediaUrl(s.photo_url, "studio-logos");
  const maps = [
    s.google_maps_url && {
      key: "google",
      url: s.google_maps_url,
      Icon: GoogleMapsIcon,
      name: t("Google Карты"),
      label: t("Показать в Google Картах"),
    },
    s.yandex_maps_url && {
      key: "yandex",
      url: s.yandex_maps_url,
      Icon: YandexMapsIcon,
      name: t("Яндекс Карты"),
      label: t("Показать в Яндекс Картах"),
    },
  ].filter(Boolean) as {
    key: string;
    url: string;
    Icon: typeof GoogleMapsIcon;
    name: string;
    label: string;
  }[];

  return (
    <li
      className={cn(
        "relative rounded-2xl border-2 p-3 transition",
        active
          ? "border-primary bg-primary/10"
          : "border-transparent bg-background shadow-[0_2px_10px_rgba(0,0,0,0.08)] ring-1 ring-border",
      )}
    >
      {/* Кнопка на всю карточку; «На карте» и ссылки карт — поверх неё (z-10). */}
      <button
        type="button"
        onClick={onToggle}
        role="checkbox"
        aria-checked={active}
        aria-label={s.name}
        className="absolute inset-0 rounded-2xl"
      />
      <div className="pointer-events-none flex items-center gap-3">
        {photo ? (
          <img
            src={photo}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-[72px] w-[72px] shrink-0 rounded-xl bg-muted object-cover"
          />
        ) : (
          <div className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-xl bg-muted">
            <MapPoint className="h-7 w-7 text-muted-foreground" weight="BoldDuotone" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[17px] font-semibold leading-tight">{title}</div>
          {s.address && (
            <div className="mt-0.5 truncate text-sm text-muted-foreground">{s.address}</div>
          )}
          {maps.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {maps.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMapsOpen((v) => !v)}
                  aria-expanded={mapsOpen}
                  className="pointer-events-auto relative z-10 flex items-center gap-1 rounded-full px-1.5 py-0.5 text-xs font-medium text-muted-foreground active:bg-muted"
                >
                  <MapPoint className="h-3.5 w-3.5" weight="Bold" />
                  {t("На карте")}
                  <AltArrowDown
                    className={cn("h-3.5 w-3.5 transition", mapsOpen && "rotate-180")}
                  />
                </button>
              )}
            </div>
          )}
        </div>
        {active ? (
          <CheckSquare className="h-7 w-7 shrink-0 text-primary" weight="Bold" />
        ) : (
          <span className="m-0.5 h-6 w-6 shrink-0 rounded-md border-2 border-muted-foreground/40" />
        )}
      </div>
      {mapsOpen && (
        <div className={cn("relative z-10 mt-3 grid gap-2", maps.length > 1 && "grid-cols-2")}>
          {maps.map(({ key, url, Icon, name, label }) => (
            <a
              key={key}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={label}
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "h-9 w-full gap-1.5 bg-background px-3 text-[13px] [&_svg]:size-4",
              )}
            >
              <Icon />
              {name}
            </a>
          ))}
        </div>
      )}
    </li>
  );
}
