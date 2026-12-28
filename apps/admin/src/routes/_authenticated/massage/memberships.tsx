import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "@/components/admin-shell";
import { useConfirm } from "@/components/confirm-dialog";
import { PhoneInput, type PhoneValue } from "@/components/contact-inputs";
import {
  MassageClientName,
  MassageGate,
  parseAmount,
  PayMethodPicker,
  PhoneLink,
} from "@/components/massage/parts";
import { MassageMembershipsPageSkeleton } from "@/components/page-skeletons";
import { TableSkeletonRows } from "@/components/skeletons";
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
import { StatusChip } from "@/components/ui/status-chip";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { checkPhone, phoneForEditing } from "@/lib/contacts";
import { formatDate, formatMoneyPrecise } from "@/lib/format";
import {
  massageBookingsQuery,
  massageGiftsQuery,
  massageMembershipsQuery,
  useMassageAction,
} from "@/lib/massage/data";
import {
  PAY_LABEL,
  tbilisiNow,
  type MassageMembership,
  type MassagePayMethod,
} from "@/lib/massage/logic";

export const Route = createFileRoute("/_authenticated/massage/memberships")({
  head: () => ({ meta: [{ title: "Абонементы на массаж — Base40 Admin" }] }),
  pendingComponent: MassageMembershipsPageSkeleton,
  component: MassageMembershipsPage,
});

type View = "sold" | "gifts";

function MassageMembershipsPage() {
  const [view, setView] = useState<View>("sold");
  const [edit, setEdit] = useState<MassageMembership | "new" | null>(null);
  const [search, setSearch] = useState("");
  return (
    <AdminShell
      title="Абонементы на массаж"
      actions={
        <Button onClick={() => setEdit("new")}>
          <Plus />
          Продать абонемент
        </Button>
      }
    >
      <MassageGate>
        <div className="space-y-3">
          <TableToolbar>
            <ToolbarSearch value={search} onChange={setSearch} placeholder="Имя или телефон" />
            <SegmentedControl
              aria-label="Какие абонементы"
              value={view}
              onChange={setView}
              options={[
                { value: "sold", label: "На массаж" },
                { value: "gifts", label: "Подарочные от клуба" },
              ]}
            />
            <ToolbarReset active={!!search} onReset={() => setSearch("")} />
          </TableToolbar>
          {view === "sold" ? <Sold search={search} onEdit={setEdit} /> : <Gifts search={search} />}
        </div>
      </MassageGate>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          {edit && (
            <MembershipForm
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

function matches(search: string, name: string | null, phone: string | null): boolean {
  const term = search.trim().toLowerCase();
  const digits = term.replace(/\D/g, "");
  return (
    !term ||
    (name ?? "").toLowerCase().includes(term) ||
    (digits.length >= 3 && (phone ?? "").replace(/\D/g, "").includes(digits))
  );
}

function Sold({ search, onEdit }: { search: string; onEdit: (m: MassageMembership) => void }) {
  const { data = [], isLoading } = useQuery(massageMembershipsQuery);
  const { run, busy } = useMassageAction();
  const { confirm, confirmDialog } = useConfirm();
  const rows = data.filter((m) => matches(search, m.client_name, m.client_phone));

  const remove = async (m: MassageMembership) => {
    const ok = await confirm({
      title: "Удалить абонемент?",
      description: `${m.client_name || m.client_phone}: ${m.total} посещений. Его записи станут обычными — «Клиент платит». Из финансов уйдёт и продажа.`,
    });
    if (ok) await run("massage_membership_delete", { p_id: m.id }, "Абонемент удалён");
  };

  return (
    <div className="rounded-lg border bg-background">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Клиент</TableHead>
            <TableHead>Телефон</TableHead>
            <TableHead>Продан</TableHead>
            <TableHead tip="Визиты списываются сами — по телефону клиента в записи">
              Осталось
            </TableHead>
            <TableHead>Сумма</TableHead>
            <TableHead>Заметка</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {isLoading ? (
            <TableSkeletonRows columns={7} />
          ) : rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">
                {data.length ? "Ничего не найдено" : "Абонементов на массаж пока нет"}
              </TableCell>
            </TableRow>
          ) : (
            rows.map((m) => (
              <TableRow key={m.id}>
                <TableCell className="font-medium">{m.client_name || "Без имени"}</TableCell>
                <TableCell>
                  <PhoneLink phone={m.client_phone} />
                </TableCell>
                <TableCell>{formatDate(m.sold_on ?? m.start_date)}</TableCell>
                <TableCell>
                  <StatusChip tone={m.used < m.total ? "positive" : "neutral"}>
                    {Math.max(0, m.total - m.used)} из {m.total}
                  </StatusChip>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {m.price == null ? (
                    <StatusChip tone="warning">Не указана</StatusChip>
                  ) : (
                    <>
                      {formatMoneyPrecise(m.price)}
                      {m.payment_method && (
                        <span className="text-muted-foreground">
                          {" "}
                          · {PAY_LABEL[m.payment_method].toLowerCase()}
                        </span>
                      )}
                    </>
                  )}
                </TableCell>
                <TableCell className="max-w-56 truncate" title={m.note ?? undefined}>
                  {m.note || "—"}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Изменить"
                    onClick={() => onEdit(m)}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Удалить"
                    disabled={busy}
                    onClick={() => void remove(m)}
                  >
                    <Trash2 className="text-destructive" />
                  </Button>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
      {confirmDialog}
    </div>
  );
}

function Gifts({ search }: { search: string }) {
  const { data = [], isLoading } = useQuery(massageGiftsQuery());
  // Те же записи, что у остальных страниц: обновляются вместе с ними.
  useQuery(massageBookingsQuery);
  const rows = data.filter((g) => matches(search, g.name, g.phone));
  return (
    <>
      <InfoNote>
        Сколько массажей входит в абонемент клуба, задаётся в{" "}
        <Link to="/packages" className="text-link underline-offset-2 hover:underline">
          «Номенклатурах»
        </Link>{" "}
        — поле «Массажей в подарок». Списываются при записи с отметкой «Подарочный» и возвращаются
        при отмене.
      </InfoNote>
      <div className="rounded-lg border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Клиент</TableHead>
              <TableHead>Телефон</TableHead>
              <TableHead>Осталось</TableHead>
              <TableHead>Записан</TableHead>
              <TableHead>Использовано</TableHead>
              <TableHead tip="Конец срока абонемента клуба">До</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableSkeletonRows columns={6} />
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                  {data.length ? "Ничего не найдено" : "Подарочных массажей у клиентов пока нет"}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((g) => (
                <TableRow key={g.client_id}>
                  <TableCell>
                    <MassageClientName name={g.name} clientId={g.client_id} />
                  </TableCell>
                  <TableCell>
                    <PhoneLink phone={g.phone} />
                  </TableCell>
                  <TableCell>
                    <StatusChip tone={g.left_count > 0 ? "positive" : "neutral"}>
                      {g.left_count}
                    </StatusChip>
                  </TableCell>
                  <TableCell>{g.booked_count || "—"}</TableCell>
                  <TableCell>{g.used_count || "—"}</TableCell>
                  <TableCell>{g.ends_at ? formatDate(g.ends_at) : "—"}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

function MembershipForm({ row, onClose }: { row: MassageMembership | null; onClose: () => void }) {
  const { run, busy } = useMassageAction();
  const [name, setName] = useState(row?.client_name ?? "");
  const [phone, setPhone] = useState<PhoneValue>(() => phoneForEditing(row?.client_phone));
  const [total, setTotal] = useState(String(row?.total ?? 5));
  const [price, setPrice] = useState(row?.price != null ? String(row.price) : "");
  const [method, setMethod] = useState<MassagePayMethod | "">(row?.payment_method ?? "");
  const [soldOn, setSoldOn] = useState(row?.sold_on ?? row?.start_date ?? tbilisiNow().date);
  const [note, setNote] = useState(row?.note ?? "");

  const save = async () => {
    const p = checkPhone(phone.value, phone.country);
    const untouched = !!row && phone.value === phoneForEditing(row.client_phone).value;
    if (!untouched && p.status !== "valid")
      return toast.error(p.status === "invalid" ? p.error : "Укажите телефон клиента");
    const amount = parseAmount(price);
    if (Number.isNaN(amount)) return toast.error("Сумма — неотрицательное число");
    // Старым абонементам сумму могли не записать — без неё сохраняются только они.
    if (!row && amount === null) return toast.error("Укажите сумму продажи");
    if (!row && !method) return toast.error("Выберите способ оплаты");
    const n = Number(total);
    if (!Number.isInteger(n) || n < 1) return toast.error("Посещений — целое число от 1");
    const r = await run(
      "massage_membership_save",
      {
        p: {
          id: row?.id ?? "",
          client_name: name,
          client_phone: p.status === "valid" && !untouched ? p.e164 : row?.client_phone,
          total: n,
          note,
          price: amount,
          payment_method: method,
          sold_on: soldOn,
        },
      },
      row ? "Абонемент сохранён" : "Абонемент продан",
    );
    if (r) onClose();
  };

  return (
    <DialogForm onSubmit={() => void save()}>
      <DialogHeader>
        <DialogTitle>{row ? "Абонемент на массаж" : "Продажа абонемента на массаж"}</DialogTitle>
        <DialogDescription>
          Визиты спишутся сами: клиент записывается с этим телефоном — на сайте или у вас.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <FormField label="Имя клиента">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label="Телефон" required>
          <PhoneInput value={phone} onChange={setPhone} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField label="Посещений" required>
            <Input type="number" min={1} value={total} onChange={(e) => setTotal(e.target.value)} />
          </FormField>
          <FormField label="Сумма, ₾" required={!row}>
            <Input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          </FormField>
          <FormField label="Дата продажи">
            <Input type="date" value={soldOn} onChange={(e) => setSoldOn(e.target.value)} />
          </FormField>
        </div>
        <FormField label="Способ оплаты" required={!row} htmlFor={null}>
          <PayMethodPicker value={method} onChange={setMethod} />
        </FormField>
        <FormField label="Заметка" optional>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </FormField>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Отмена
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />}
          {row ? "Сохранить" : "Продать"}
        </Button>
      </DialogFooter>
    </DialogForm>
  );
}
