import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { CommentsButton } from "@/components/client-comments";
import { ClientNameLink } from "@/components/client-name-link";
import type { BoardExtraProps } from "@/components/manager/board";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useCommentStats } from "@/lib/client-comments";
import { controlClientName } from "@/lib/dashboard-control";
import { formatDate, formatNumber } from "@/lib/format";
import { AWAY, daysText, visitsText } from "@/lib/manager/coach";
import { awayQuery } from "@/lib/manager/coach-data";

const ALL = "all";
const NONE = "none";
const PAGE = 20;

/** «Кого позвать»: абонемент действует, а клиента давно нет на занятиях. */
export function CoachAway({ clubs, today }: BoardExtraProps) {
  const ids = clubs.map((c) => c.id);
  const {
    data = [],
    isLoading,
    isError,
  } = useQuery({
    ...awayQuery(ids, today),
    enabled: ids.length > 0,
  });
  const comments = useCommentStats(useMemo(() => data.map((r) => r.clientId), [data]));
  const [trainer, setTrainer] = useState(ALL);
  const [limit, setLimit] = useState(PAGE);

  const people = new Map<string, { name: string; n: number }>();
  for (const r of data) {
    const key = r.trainer?.id ?? NONE;
    const p = people.get(key) ?? { name: r.trainer?.name ?? "Без тренера", n: 0 };
    p.n++;
    people.set(key, p);
  }
  const picked = people.has(trainer) ? trainer : ALL;
  const rows = data.filter((r) => picked === ALL || (r.trainer?.id ?? NONE) === picked);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold">
          Кого позвать{" "}
          {!isLoading && (
            <span className="text-sm font-normal text-muted-foreground">
              {formatNumber(rows.length)}
            </span>
          )}
        </h2>
        {people.size > 1 && (
          <Select
            value={picked}
            onValueChange={(v) => {
              setTrainer(v);
              setLimit(PAGE);
            }}
          >
            <SelectTrigger className="w-60" aria-label="Тренер">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Все тренеры</SelectItem>
              {[...people]
                .sort(([, a], [, b]) => b.n - a.n)
                .map(([id, p]) => (
                  <SelectItem key={id} value={id}>
                    {p.name} · {formatNumber(p.n)}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Абонемент действует и тренировки остались, а на групповых клиента нет от {AWAY.from} до{" "}
        {AWAY.to} дней и впереди нет записи. Тренер — к кому ходили чаще всего. Позвали — оставьте
        комментарий, чтобы администратор не писал второй раз.
      </p>
      <ul className="divide-y rounded-lg border bg-background">
        {isLoading &&
          Array.from({ length: 5 }, (_, i) => (
            <li key={i} className="space-y-2 p-3">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-4 w-72 max-w-full" />
            </li>
          ))}
        {rows.slice(0, limit).map((r) => {
          const name = controlClientName(r.sale);
          return (
            <li
              key={r.clientId}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 lg:grid lg:grid-cols-[minmax(0,1fr)_12rem_11rem_13rem]"
            >
              <div className="min-w-0 flex-1 basis-64">
                <ClientNameLink clientId={r.clientId} className="text-sm">
                  {name}
                </ClientNameLink>
                <p className="text-xs text-muted-foreground">
                  Нет {daysText(r.days)}, последний раз {formatDate(r.lastDate)} ·{" "}
                  {visitsText(r.visits)} за {AWAY.to} дней
                </p>
              </div>
              <p className="basis-44 text-sm">{r.trainer?.name ?? "—"}</p>
              <p className="basis-40 text-xs text-muted-foreground">
                Осталось {formatNumber(r.sale.balance_left ?? 0)}
                {r.sale.ends_at ? `, до ${formatDate(r.sale.ends_at)}` : ""}
              </p>
              <div className="lg:justify-self-end">
                <CommentsButton
                  compact
                  clientId={r.clientId}
                  clientName={name}
                  saleId={r.sale.id}
                  stats={comments.byClient.get(r.clientId)}
                />
              </div>
            </li>
          );
        })}
        {!isLoading && rows.length === 0 && (
          <li className="p-6 text-center text-sm text-muted-foreground">
            {isError ? "Не удалось загрузить список" : "Никто не пропал — звать некого"}
          </li>
        )}
      </ul>
      {rows.length > limit && (
        <div className="flex justify-center">
          <Button variant="outline" size="sm" onClick={() => setLimit((l) => l + PAGE)}>
            Показать ещё {formatNumber(Math.min(PAGE, rows.length - limit))}
          </Button>
        </div>
      )}
    </section>
  );
}
