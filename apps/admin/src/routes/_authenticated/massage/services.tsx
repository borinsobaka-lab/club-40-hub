import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, ImageIcon, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "@/components/admin-shell";
import { useConfirm } from "@/components/confirm-dialog";
import {
  LangField,
  MassageGate,
  parseAmount,
  PictureField,
  useTextLang,
} from "@/components/massage/parts";
import { MassageServicesPageSkeleton } from "@/components/page-skeletons";
import { CardSkeleton } from "@/components/skeletons";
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
import { formatMoneyPrecise } from "@/lib/format";
import { useMassageAction, useMassageCatalog } from "@/lib/massage/data";
import { lt, masterName, type LText, type MassageService } from "@/lib/massage/logic";

export const Route = createFileRoute("/_authenticated/massage/services")({
  head: () => ({ meta: [{ title: "Услуги массажа — Base40 Admin" }] }),
  pendingComponent: MassageServicesPageSkeleton,
  component: MassageServicesPage,
});

function MassageServicesPage() {
  const [edit, setEdit] = useState<MassageService | "new" | null>(null);
  return (
    <AdminShell
      title="Услуги массажа"
      actions={
        <Button onClick={() => setEdit("new")}>
          <Plus />
          Добавить
        </Button>
      }
    >
      <MassageGate>
        <List onEdit={setEdit} />
      </MassageGate>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          {edit && (
            <ServiceForm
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

function List({ onEdit }: { onEdit: (s: MassageService) => void }) {
  const { services, specialists, isLoading } = useMassageCatalog();
  const { run, busy } = useMassageAction();
  const { confirm, confirmDialog } = useConfirm();
  if (isLoading) return <CardSkeleton rows={6} />;

  const move = (i: number, by: number) => {
    const ids = services.map((s) => s.id);
    [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
    void run("massage_reorder", { p_what: "services", p_ids: ids });
  };
  const remove = async (s: MassageService) => {
    const ok = await confirm({
      title: "Удалить услугу?",
      description: `«${lt(s.name)}» исчезнет с сайта записи. Уже созданные записи и история останутся.`,
    });
    if (ok) await run("massage_service_delete", { p_id: s.id }, "Услуга удалена");
  };

  return (
    <div className="max-w-4xl space-y-3">
      <InfoNote>Порядок здесь — такой же, как на сайте записи.</InfoNote>
      {services.length === 0 && <InfoNote variant="empty">Услуг пока нет</InfoNote>}
      <ul className="divide-y rounded-lg border bg-background">
        {services.map((s, i) => (
          <li key={s.id} className="flex flex-wrap items-center gap-3 p-3">
            <span className="flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground">
              {s.image ? (
                <img src={s.image} alt="" className="size-full object-cover" />
              ) : (
                <ImageIcon className="size-5" />
              )}
            </span>
            <div className="min-w-0 flex-1 basis-56 text-sm">
              <p className="font-medium">{lt(s.name)}</p>
              <p className="text-muted-foreground">
                {s.duration_min} мин · {formatMoneyPrecise(s.price)}
              </p>
              <p className="text-muted-foreground">
                {specialists
                  .filter((m) => !m.inactive && m.service_ids.includes(s.id))
                  .map(masterName)
                  .join(", ") || "Ни один массажист её не делает"}
              </p>
            </div>
            <div className="ml-auto flex items-center">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Выше"
                disabled={busy || i === 0}
                onClick={() => move(i, -1)}
              >
                <ArrowUp />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Ниже"
                disabled={busy || i === services.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown />
              </Button>
              <Button variant="ghost" size="icon" aria-label="Изменить" onClick={() => onEdit(s)}>
                <Pencil />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Удалить"
                disabled={busy}
                onClick={() => void remove(s)}
              >
                <Trash2 className="text-destructive" />
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {confirmDialog}
    </div>
  );
}

function ServiceForm({ row, onClose }: { row: MassageService | null; onClose: () => void }) {
  const { run, busy } = useMassageAction();
  const [name, setName] = useState<LText>(row?.name ?? {});
  const [description, setDescription] = useState<LText>(row?.description ?? {});
  const [duration, setDuration] = useState(String(row?.duration_min ?? 60));
  const [price, setPrice] = useState(row ? String(row.price) : "");
  const [image, setImage] = useState(row?.image ?? null);
  const { lang, switcher } = useTextLang([name, description]);

  const save = async () => {
    if (!lt(name)) return toast.error("Укажите название");
    const min = Number(duration);
    if (!Number.isInteger(min) || min < 5) return toast.error("Длительность — от 5 минут");
    const amount = parseAmount(price);
    if (amount === null || Number.isNaN(amount)) return toast.error("Укажите цену");
    const r = await run(
      "massage_service_save",
      { p: { id: row?.id ?? "", name, description, duration_min: min, price: amount, image } },
      "Услуга сохранена",
    );
    if (r) onClose();
  };

  return (
    <DialogForm onSubmit={() => void save()}>
      <DialogHeader>
        <DialogTitle>{row ? "Услуга" : "Новая услуга"}</DialogTitle>
        <DialogDescription>
          Видна на сайте записи. Новая цена действует для новых записей.
        </DialogDescription>
        {switcher}
      </DialogHeader>
      <DialogBody className="space-y-4">
        <LangField label="Название" lang={lang} value={name} onChange={setName} required />
        <LangField
          label="Описание"
          lang={lang}
          value={description}
          onChange={setDescription}
          multiline
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Длительность, минут" required>
            <Input
              type="number"
              min={5}
              step={5}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
            />
          </FormField>
          <FormField label="Цена, ₾" required>
            <Input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          </FormField>
        </div>
        <PictureField label="Картинка" value={image} onChange={setImage} />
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
