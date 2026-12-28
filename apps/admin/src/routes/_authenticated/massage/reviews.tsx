import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { useRememberedState } from "@/hooks/use-remembered-state";
import { AdminShell } from "@/components/admin-shell";
import { useConfirm } from "@/components/confirm-dialog";
import { MasterName, MassageGate } from "@/components/massage/parts";
import { MassageReviewsPageSkeleton } from "@/components/page-skeletons";
import { CardSkeleton } from "@/components/skeletons";
import { TableToolbar, ToolbarReset, ToolbarSearch } from "@/components/table-toolbar";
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
import { FormField, InfoNote } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/format";
import {
  massageReviewsQuery,
  useMassageAction,
  useMassageCatalog,
  useMassageOwn,
} from "@/lib/massage/data";
import { averageRating, masterName, tbilisiNow, type MassageReview } from "@/lib/massage/logic";

export const Route = createFileRoute("/_authenticated/massage/reviews")({
  head: () => ({ meta: [{ title: "Отзывы о массаже — Base40 Admin" }] }),
  pendingComponent: MassageReviewsPageSkeleton,
  component: MassageReviewsPage,
});

const ALL = "all";
const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

function MassageReviewsPage() {
  // Массажист свои отзывы только читает.
  const own = useMassageOwn();
  const [edit, setEdit] = useState<MassageReview | "new" | null>(null);
  return (
    <AdminShell
      title="Отзывы о массаже"
      actions={
        own ? undefined : (
          <Button onClick={() => setEdit("new")}>
            <Plus />
            Добавить
          </Button>
        )
      }
    >
      <MassageGate>
        <List onEdit={setEdit} />
      </MassageGate>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          {edit && (
            <ReviewForm
              key={edit === "new" ? "new" : edit.id}
              row={edit === "new" ? null : edit}
              onClose={() => setEdit(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </AdminShell>
  );
}

function List({ onEdit }: { onEdit: (r: MassageReview) => void }) {
  const own = useMassageOwn();
  const { data = [], isLoading } = useQuery(massageReviewsQuery);
  const { specialists, specialist } = useMassageCatalog();
  const { run, busy } = useMassageAction();
  const { confirm, confirmDialog } = useConfirm();
  const [search, setSearch] = useState("");
  const [master, setMaster] = useRememberedState("massage-reviews", "master", ALL);
  const term = search.trim().toLowerCase();
  const rows = data.filter(
    (r) =>
      (master === ALL || r.specialist_id === master) &&
      `${r.author_name} ${r.text}`.toLowerCase().includes(term),
  );
  const remove = async (r: MassageReview) => {
    const ok = await confirm({
      title: "Удалить отзыв?",
      description: `${r.author_name}, ${stars(r.rating)} — исчезнет с сайта записи, из приложения и из рейтинга.`,
    });
    if (ok) await run("massage_review_delete", { p_id: r.id }, "Отзыв удалён");
  };
  return (
    <div className="max-w-4xl space-y-3">
      <TableToolbar>
        <ToolbarSearch value={search} onChange={setSearch} placeholder="Автор или текст" />
        {!own && (
          <Select value={master} onValueChange={setMaster}>
            <SelectTrigger className="w-48" aria-label="Массажист">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Все массажисты</SelectItem>
              {specialists.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {masterName(s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <ToolbarReset
          active={!!search || master !== ALL}
          onReset={() => {
            setSearch("");
            setMaster(ALL);
          }}
        />
        {rows.length > 0 && (
          <span className="ml-auto text-sm font-semibold tabular-nums">
            ★ {averageRating(rows)} · {rows.length}
          </span>
        )}
      </TableToolbar>
      {isLoading ? (
        <CardSkeleton rows={6} />
      ) : rows.length === 0 ? (
        <InfoNote variant="empty">
          {data.length
            ? "Ничего не найдено"
            : "Отзывов пока нет: клиентов просят о них письмом после сеанса"}
        </InfoNote>
      ) : (
        <ul className="divide-y rounded-lg border bg-background">
          {rows.map((r) => (
            <li key={r.id} className="flex gap-3 p-4 text-sm">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium">{r.author_name}</span>
                  <span className="text-amber-600" aria-label={`Оценка ${r.rating} из 5`}>
                    {stars(r.rating)}
                  </span>
                  <span className="text-muted-foreground">{formatDate(r.date)}</span>
                </p>
                <p className="text-muted-foreground">
                  <MasterName master={specialist(r.specialist_id)} />
                </p>
                {r.text && <p className="whitespace-pre-line">{r.text}</p>}
              </div>
              {!own && (
                <div className="flex shrink-0">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Изменить"
                    onClick={() => onEdit(r)}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Удалить"
                    disabled={busy}
                    onClick={() => void remove(r)}
                  >
                    <Trash2 className="text-destructive" />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {confirmDialog}
    </div>
  );
}

function ReviewForm({ row, onClose }: { row: MassageReview | null; onClose: () => void }) {
  const { specialists } = useMassageCatalog();
  const { run, busy } = useMassageAction();
  const [master, setMaster] = useState(row?.specialist_id ?? specialists[0]?.id ?? "");
  const [author, setAuthor] = useState(row?.author_name ?? "");
  const [rating, setRating] = useState(String(row?.rating ?? 5));
  const [text, setText] = useState(row?.text ?? "");
  const [date, setDate] = useState(row?.date ?? tbilisiNow().date);
  const save = async () => {
    if (!master) return toast.error("Выберите массажиста");
    if (!author.trim()) return toast.error("Укажите автора");
    const r = await run(
      "massage_review_save",
      {
        p: {
          id: row?.id ?? "",
          specialist_id: master,
          author_name: author,
          rating: Number(rating),
          text,
          date,
        },
      },
      "Отзыв сохранён",
    );
    if (r) onClose();
  };
  return (
    <DialogForm onSubmit={() => void save()}>
      <DialogHeader>
        <DialogTitle>{row ? "Отзыв" : "Новый отзыв"}</DialogTitle>
        <DialogDescription>
          Показывается на сайте записи и в карточке массажиста в приложении. Отзывы клиентов после
          сеанса приходят сюда сами.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Автор" required>
            <Input value={author} onChange={(e) => setAuthor(e.target.value)} />
          </FormField>
          <FormField label="Дата">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </FormField>
        </div>
        <FormField label="Массажист" required>
          <Select value={master} onValueChange={setMaster}>
            <SelectTrigger>
              <SelectValue placeholder="Выберите" />
            </SelectTrigger>
            <SelectContent>
              {specialists.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {masterName(s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Оценка" htmlFor={null}>
          <SegmentedControl
            aria-label="Оценка"
            value={rating}
            onChange={setRating}
            options={["1", "2", "3", "4", "5"].map((v) => ({ value: v, label: `${v} ★` }))}
          />
        </FormField>
        <FormField label="Текст" optional>
          <Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} />
        </FormField>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Отмена
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />}
          Сохранить
        </Button>
      </DialogFooter>
    </DialogForm>
  );
}
