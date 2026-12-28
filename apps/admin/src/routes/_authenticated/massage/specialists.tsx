import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "@/components/admin-shell";
import { useConfirm } from "@/components/confirm-dialog";
import {
  LangField,
  MassageGate,
  MasterAvatar,
  parseAmount,
  PictureField,
  useTextLang,
} from "@/components/massage/parts";
import { MassageSpecialistsPageSkeleton } from "@/components/page-skeletons";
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
import { CheckboxOption, FormField, InfoNote, SwitchRow } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusChip } from "@/components/ui/status-chip";
import { supabase } from "@/integrations/supabase/client";
import { emailError } from "@/lib/contacts";
import { formatMoneyPrecise } from "@/lib/format";
import {
  MASSAGE_KEY,
  massageReviewsQuery,
  useMassageAction,
  useMassageCatalog,
} from "@/lib/massage/data";
import {
  averageRating,
  lt,
  masterName,
  type LText,
  type MassageSpecialist,
} from "@/lib/massage/logic";
import { unwrap } from "@/lib/query";

export const Route = createFileRoute("/_authenticated/massage/specialists")({
  head: () => ({ meta: [{ title: "Массажисты — Base40 Admin" }] }),
  pendingComponent: MassageSpecialistsPageSkeleton,
  component: MassageSpecialistsPage,
});

function MassageSpecialistsPage() {
  const [edit, setEdit] = useState<MassageSpecialist | "new" | null>(null);
  return (
    <AdminShell
      title="Массажисты"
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
        <DialogContent anchor="top" className="max-w-xl">
          {edit && (
            <SpecialistForm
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

function List({ onEdit }: { onEdit: (s: MassageSpecialist) => void }) {
  const { specialists, service, settings, isLoading } = useMassageCatalog();
  const { data: reviews = [] } = useQuery(massageReviewsQuery);
  const { run, busy } = useMassageAction();
  const { confirm, confirmDialog } = useConfirm();
  if (isLoading) return <CardSkeleton rows={6} />;

  const move = (i: number, by: number) => {
    const ids = specialists.map((s) => s.id);
    [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
    void run("massage_reorder", { p_what: "specialists", p_ids: ids });
  };
  const remove = async (s: MassageSpecialist) => {
    const ok = await confirm({
      title: "Удалить массажиста?",
      description: `${masterName(s)} исчезнет с сайта записи. Если у него есть записи, удалить нельзя — отключите его.`,
    });
    if (ok) await run("massage_specialist_delete", { p_id: s.id }, "Массажист удалён");
  };

  return (
    <div className="max-w-4xl space-y-3">
      <InfoNote>Порядок здесь — такой же, как на сайте записи.</InfoNote>
      {specialists.length === 0 && <InfoNote variant="empty">Массажистов пока нет</InfoNote>}
      <ul className="divide-y rounded-lg border bg-background">
        {specialists.map((s, i) => {
          const own = reviews.filter((r) => r.specialist_id === s.id);
          return (
            <li key={s.id} className="flex flex-wrap items-center gap-3 p-3">
              <MasterAvatar master={s} className="size-12" />
              <div className="min-w-0 flex-1 basis-56 text-sm">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {masterName(s)}
                  {s.inactive && <StatusChip>Отключён</StatusChip>}
                </p>
                <p className="text-muted-foreground">
                  {[
                    lt(s.role),
                    own.length ? `★ ${averageRating(own)} (${own.length})` : "",
                    `${formatMoneyPrecise(s.payout_per_session ?? settings?.payout_per_session ?? 0)} за сеанс`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p className="text-muted-foreground">
                  {s.service_ids
                    .map((id) => lt(service(id)?.name))
                    .filter(Boolean)
                    .join(", ") || "Услуги не выбраны — записаться нельзя"}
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
                  disabled={busy || i === specialists.length - 1}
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
          );
        })}
      </ul>
      {confirmDialog}
    </div>
  );
}

const NONE = "none";

function SpecialistForm({ row, onClose }: { row: MassageSpecialist | null; onClose: () => void }) {
  const { services, settings } = useMassageCatalog();
  const { run, busy } = useMassageAction();
  const [first, setFirst] = useState<LText>(row?.first_name ?? {});
  const [last, setLast] = useState<LText>(row?.last_name ?? {});
  const [role, setRole] = useState<LText>(row?.role ?? {});
  const [bio, setBio] = useState<LText>(row?.bio ?? {});
  const [avatar, setAvatar] = useState(row?.avatar ?? null);
  const [email, setEmail] = useState(row?.email ?? "");
  const [ids, setIds] = useState<string[]>(row?.service_ids ?? services.map((s) => s.id));
  const [payout, setPayout] = useState(
    row?.payout_per_session != null ? String(row.payout_per_session) : "",
  );
  const [active, setActive] = useState(!row?.inactive);
  const [trainer, setTrainer] = useState(row?.trainer_id ?? NONE);
  const { lang, switcher } = useTextLang([first, last, role, bio]);
  const { data: trainers = [] } = useQuery({
    queryKey: [MASSAGE_KEY, "trainers"],
    queryFn: () =>
      unwrap<{ id: string; full_name: string; deactivated_at: string | null }[]>(
        supabase
          .from("trainers")
          .select("id, full_name, deactivated_at")
          .eq("role", "masseur")
          .order("full_name"),
      ),
    // Неактивного выбрать нельзя, но уже связанный остаётся подписан.
    select: (rows) => rows.filter((t) => !t.deactivated_at || t.id === row?.trainer_id),
    meta: { errorMessage: "Не удалось загрузить сотрудников" },
  });

  const save = async () => {
    if (!lt(first)) return toast.error("Укажите имя");
    if (email.trim() && emailError(email)) return toast.error("Проверьте почту");
    const amount = parseAmount(payout);
    if (Number.isNaN(amount)) return toast.error("Ставка — неотрицательное число");
    const r = await run(
      "massage_specialist_save",
      {
        p: {
          id: row?.id ?? "",
          first_name: first,
          last_name: last,
          role,
          bio,
          avatar,
          email,
          service_ids: ids,
          payout_per_session: amount,
          inactive: !active,
          trainer_id: trainer === NONE ? null : trainer,
        },
      },
      "Массажист сохранён",
    );
    if (r) onClose();
  };

  return (
    <DialogForm onSubmit={() => void save()}>
      <DialogHeader>
        <DialogTitle>{row ? masterName(row) : "Новый массажист"}</DialogTitle>
        <DialogDescription>Имя, фото и описание видны на сайте записи.</DialogDescription>
        {switcher}
      </DialogHeader>
      <DialogBody className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <LangField label="Имя" lang={lang} value={first} onChange={setFirst} required />
          <LangField label="Фамилия" lang={lang} value={last} onChange={setLast} />
        </div>
        <LangField label="Специализация" lang={lang} value={role} onChange={setRole} />
        <LangField label="О массажисте" lang={lang} value={bio} onChange={setBio} multiline />
        <PictureField label="Фото" value={avatar} onChange={setAvatar} round max={400} />
        <FormField label="Услуги" htmlFor={null}>
          <div className="grid gap-2 sm:grid-cols-2">
            {services.map((s) => (
              <CheckboxOption
                key={s.id}
                checked={ids.includes(s.id)}
                onCheckedChange={(on) =>
                  setIds((v) => (on ? [...v, s.id] : v.filter((x) => x !== s.id)))
                }
              >
                {lt(s.name)}
              </CheckboxOption>
            ))}
          </div>
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label="Почта"
            optional
            tip="Сюда приходят письма о новых записях, переносах и отменах. С этой же почтой массажист входит в портал и видит свои сеансы (роль «Массажист» в «Пользователях и ролях»)."
          >
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </FormField>
          <FormField
            label="Оплата за сеанс, ₾"
            optional
            tip="Пусто — общая ставка из «Настроек». Новая ставка действует для сеансов, которые ещё впереди."
          >
            <Input
              inputMode="decimal"
              value={payout}
              placeholder={String(settings?.payout_per_session ?? "")}
              onChange={(e) => setPayout(e.target.value)}
            />
          </FormField>
        </div>
        <FormField
          label="Сотрудник клуба"
          tip="Массажист из справочника «Сотрудники»: по этой связи отзывы после сеансов попадают в его рейтинг и карточку в приложении."
        >
          <Select value={trainer} onValueChange={setTrainer}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Не связан</SelectItem>
              {trainers.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.full_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <SwitchRow
          title="Принимает клиентов"
          hint="Выключен — на сайте виден, но записаться к нему нельзя. Уже созданные записи остаются."
          checked={active}
          onCheckedChange={setActive}
        />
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
