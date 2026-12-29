import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";

import { Skeleton } from "@/components/ui/skeleton";
import {
  SquircleAvatar,
  SquircleAvatarFallback,
  SquircleAvatarImage,
} from "@/components/ui/squircle-avatar";
import { useViewedStudios } from "@/hooks/use-viewed-studio";
import { useLocalize } from "@/i18n";
import { mediaUrl } from "@/lib/media";
import { trainerInitials } from "./entries";
import { staffRole, studioStaffQuery } from "./queries";

const SIZE = 56;
/** Кант цвета карточки — отделяет аватарку от соседней под ней. */
const RING = 3;
const OVERLAP = 14;

const newDraw = () => ({
  count: Math.random() < 0.5 ? 3 : 4,
  weights: new Map<string, number>(),
});

/**
 * Стопка аватарок тренеров выбранных студий (решение владельца 2026-12-29,
 * вместо иконки на вкладке «Персональные»): при каждом открытии — случайные
 * три или четыре, только с фото. Показать некого — `fallback`.
 */
export function TrainerStack({ fallback }: { fallback: ReactNode }) {
  const loc = useLocalize();
  const { studioIds, studioReady } = useViewedStudios();
  const { data, isPending } = useQuery(studioStaffQuery(studioIds, studioReady));
  // Жребий — один на открытие: обновление списка в фоне не меняет лица на экране.
  const [draw, setDraw] = useState(newDraw);
  // Вкладка остаётся собранной (tab-panels.tsx) — новый жребий тянем, когда её
  // закрыли: к следующему открытию лица уже другие.
  useEffect(() => () => setDraw(newDraw()), []);

  const trainers = useMemo(() => {
    const weight = (id: string) => {
      let w = draw.weights.get(id);
      if (w === undefined) draw.weights.set(id, (w = Math.random()));
      return w;
    };
    return (data ?? [])
      .filter((row) => staffRole(row) === "trainer" && mediaUrl(row.photo_url, "trainer-photos"))
      .sort((a, b) => weight(a.id) - weight(b.id))
      .slice(0, draw.count);
  }, [data, draw]);

  if (!studioReady || (isPending && studioIds.length > 0)) {
    return <Skeleton className="h-14 w-40 rounded-2xl" />;
  }
  if (trainers.length === 0) return <>{fallback}</>;

  return (
    // Украшение: имена тренеров — в разделе «Студия».
    <div className="flex" style={{ margin: -RING }} aria-hidden>
      {trainers.map((row, i) => {
        const tr = loc(row);
        return (
          <SquircleAvatar
            key={row.id}
            size={SIZE + RING * 2}
            className="items-center justify-center bg-card"
            style={{ marginLeft: i === 0 ? 0 : -(OVERLAP + RING * 2) }}
          >
            <SquircleAvatar size={SIZE}>
              <SquircleAvatarImage src={mediaUrl(tr.photo_url, "trainer-photos")!} alt="" />
              <SquircleAvatarFallback className="bg-muted text-base font-semibold text-muted-foreground">
                {trainerInitials(tr.full_name)}
              </SquircleAvatarFallback>
            </SquircleAvatar>
          </SquircleAvatar>
        );
      })}
    </div>
  );
}
