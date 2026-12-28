import { useQuery } from "@tanstack/react-query";

import { FormField, InfoNote } from "@/components/ui/form-field";
import { supabase } from "@/integrations/supabase/client";
import { formatDate } from "@/lib/format";
import { unwrap } from "@/lib/query";

type StaffReview = {
  id: string;
  message: string;
  author: string | null;
  created_at: string;
  rating: number | null;
};

/**
 * Отзывы о массажисте в карточке сотрудника — те же, что клиент видит в
 * приложении: из писем после сеанса (сразу) и из приложения (после
 * модерации). Править — «Массаж» → «Отзывы» и «Обратная связь».
 */
export function StaffReviews({ trainerId }: { trainerId: string }) {
  const { data } = useQuery({
    queryKey: ["staff-reviews", trainerId],
    queryFn: () =>
      unwrap<StaffReview[]>(
        supabase.rpc("client_trainer_comments_published", { _trainer_id: trainerId }),
      ),
    meta: { errorMessage: "Не удалось загрузить отзывы" },
  });
  return (
    <FormField
      label={data?.length ? `Отзывы клиентов (${data.length})` : "Отзывы клиентов"}
      tip="Как в приложении. Отзывы после сеанса массажа приходят сами, оценка без текста видна только в рейтинге."
      htmlFor={null}
    >
      {!data ? (
        <div className="h-20 animate-pulse rounded-md border bg-muted/40" />
      ) : data.length === 0 ? (
        <InfoNote variant="empty">Отзывов с текстом пока нет</InfoNote>
      ) : (
        <ul className="max-h-64 divide-y overflow-y-auto rounded-md border">
          {data.map((r) => (
            <li key={r.id} className="space-y-1 p-3 text-sm">
              <p className="flex flex-wrap items-center gap-x-2">
                <span className="font-medium">{r.author ?? "Анонимно"}</span>
                {r.rating && (
                  <span className="text-amber-600" aria-label={`Оценка ${r.rating} из 5`}>
                    {"★".repeat(r.rating)}
                    {"☆".repeat(5 - r.rating)}
                  </span>
                )}
                <span className="text-muted-foreground">{formatDate(r.created_at)}</span>
              </p>
              <p className="whitespace-pre-line break-words">{r.message}</p>
            </li>
          ))}
        </ul>
      )}
    </FormField>
  );
}
