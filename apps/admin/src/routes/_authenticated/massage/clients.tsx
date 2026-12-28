import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Plus, Send } from "lucide-react";

import { useRememberedState } from "@/hooks/use-remembered-state";
import { AdminShell } from "@/components/admin-shell";
import { DataPagination, usePagination } from "@/components/data-pagination";
import { BookingDialog, type BookingTarget } from "@/components/massage/booking-dialog";
import {
  ClientPayChip,
  MassageClientName,
  MassageGate,
  PhoneLink,
} from "@/components/massage/parts";
import { MassageClientsPageSkeleton } from "@/components/page-skeletons";
import { TableSkeletonRows } from "@/components/skeletons";
import { TableToolbar, ToolbarReset, ToolbarSearch } from "@/components/table-toolbar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { useAdminAccess } from "@/hooks/use-admin-access";
import { hasRight } from "@/lib/admin-access";
import { formatDate, formatMoney } from "@/lib/format";
import {
  massageBookingsQuery,
  massageGiftsQuery,
  massageInvitesQuery,
  useMassageAction,
  useMassageCatalog,
} from "@/lib/massage/data";
import {
  addDays,
  dayLabel,
  lt,
  massageClients,
  masterName,
  tbilisiNow,
  type MassageClient,
} from "@/lib/massage/logic";

export const Route = createFileRoute("/_authenticated/massage/clients")({
  head: () => ({ meta: [{ title: "Клиенты массажа — Base40 Admin" }] }),
  pendingComponent: MassageClientsPageSkeleton,
  component: MassageClientsPage,
});

const FILTERS = [
  { value: "all", label: "Все" },
  { value: "next", label: "Записаны" },
  { value: "gone", label: "Давно не были" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];
/** «Давно не был» и можно ли пригласить снова — 14 дней, как у прежней админки. */
const GONE_DAYS = 14;

function MassageClientsPage() {
  const [target, setTarget] = useState<BookingTarget | null>(null);
  return (
    <AdminShell title="Клиенты массажа">
      <MassageGate>
        <Clients onBooking={setTarget} />
      </MassageGate>
      <BookingDialog target={target} onClose={() => setTarget(null)} />
    </AdminShell>
  );
}

function Clients({ onBooking }: { onBooking: (t: BookingTarget) => void }) {
  const { data: bookings = [], isLoading } = useQuery(massageBookingsQuery);
  const { data: invites = [] } = useQuery(massageInvitesQuery);
  const { data: gifts = [] } = useQuery(massageGiftsQuery());
  const access = useAdminAccess();
  const { run, busy } = useMassageAction();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useRememberedState<Filter>("massage-clients", "filter", "all");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const { date: today, minutes } = tbilisiNow();
  const since = addDays(today, -GONE_DAYS);

  const clients = useMemo(
    () =>
      massageClients(bookings, { date: today, minutes }).sort((a, b) =>
        (b.bookings[0]?.date ?? "").localeCompare(a.bookings[0]?.date ?? ""),
      ),
    [bookings, today, minutes],
  );
  const gone = (c: MassageClient) => !c.next && !!c.last && c.last <= since;
  const term = search.trim().toLowerCase();
  const digits = term.replace(/\D/g, "");
  const rows = clients.filter(
    (c) =>
      (filter === "all" || (filter === "next" ? !!c.next : gone(c))) &&
      (!term ||
        `${c.name} ${c.email ?? ""}`.toLowerCase().includes(term) ||
        (digits.length >= 3 && (c.phone ?? "").replace(/\D/g, "").includes(digits))),
  );
  const table = usePagination(rows, undefined, `${filter}|${search}`);
  const canInvite = !!access && hasRight(access, "massage.manage");
  const invited = (c: MassageClient) =>
    invites.find((i) => i.email === c.email?.trim().toLowerCase());
  const open = clients.find((c) => c.key === openKey) ?? null;

  const invite = (c: MassageClient) =>
    void run(
      "massage_invite",
      { p_email: c.email, p_name: c.name, p_lang: c.lang ?? "en" },
      "Приглашение отправлено",
    );
  const inviteCell = (c: MassageClient) => {
    const last = invited(c);
    if (last && last.last_at.slice(0, 10) > since)
      return <StatusChip tone="info">Приглашён {formatDate(last.last_at)}</StatusChip>;
    if (!canInvite || !c.email || !gone(c)) return null;
    return (
      <Button variant="outline" size="sm" disabled={busy} onClick={() => invite(c)}>
        <Send />
        Пригласить
      </Button>
    );
  };

  return (
    <div className="space-y-3">
      <TableToolbar>
        <ToolbarSearch value={search} onChange={setSearch} placeholder="Имя, телефон или почта" />
        <SegmentedControl
          aria-label="Какие клиенты"
          value={filter}
          onChange={setFilter}
          options={FILTERS.map((f) => ({ ...f }))}
        />
        <ToolbarReset
          active={!!search || filter !== "all"}
          onReset={() => {
            setSearch("");
            setFilter("all");
          }}
        />
      </TableToolbar>
      <div className="rounded-lg border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Клиент</TableHead>
              <TableHead>Телефон</TableHead>
              <TableHead>Почта</TableHead>
              <TableHead className="text-right [&>span]:justify-end">Визитов</TableHead>
              <TableHead>Последний</TableHead>
              <TableHead>Следующий</TableHead>
              <TableHead tip="Сколько подарочных массажей осталось в абонементах клуба">
                Подарочные
              </TableHead>
              <TableHead tip="Письмо «Возвращайтесь на массаж» — тем, кто не был 14 дней и не записан; повторно — не раньше чем через 14 дней">
                Приглашение
              </TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableSkeletonRows columns={9} />
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="py-8 text-center text-sm text-muted-foreground">
                  Никого не найдено
                </TableCell>
              </TableRow>
            ) : (
              table.paged.map((c) => (
                <TableRow key={c.key}>
                  <TableCell>
                    <MassageClientName name={c.name} clientId={c.clientId} />
                  </TableCell>
                  <TableCell>
                    <PhoneLink phone={c.phone} />
                  </TableCell>
                  <TableCell>{c.email ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.visits}</TableCell>
                  <TableCell>{c.last ? formatDate(c.last) : "—"}</TableCell>
                  <TableCell>{c.next ? formatDate(c.next) : "—"}</TableCell>
                  <TableCell>
                    {gifts.find((g) => g.client_id === c.clientId)?.left_count || "—"}
                  </TableCell>
                  <TableCell>{inviteCell(c)}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="outline" size="sm" onClick={() => setOpenKey(c.key)}>
                      История
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        <DataPagination {...table} loading={isLoading} />
      </div>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpenKey(null)}>
        <DialogContent anchor="top" className="max-w-2xl">
          {open && (
            <History
              client={open}
              onBooking={(t) => {
                setOpenKey(null);
                onBooking(t);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function History({
  client,
  onBooking,
}: {
  client: MassageClient;
  onBooking: (t: BookingTarget) => void;
}) {
  const { service, specialist } = useMassageCatalog();
  return (
    <>
      <DialogHeader>
        <DialogTitle>{client.name}</DialogTitle>
        <DialogDescription>
          Визитов: {client.visits}, отмен: {client.cancelled}
          {client.paid > 0 && `, оплачено: ${formatMoney(client.paid)}`}
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <ul className="divide-y rounded-lg border">
          {client.bookings.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-accent"
                onClick={() => onBooking({ mode: "view", id: b.id })}
              >
                <span>
                  <span className="font-medium tabular-nums">
                    {dayLabel(b.date)} {b.date.slice(0, 4)}, {b.start_time}
                  </span>
                  <span className="block text-muted-foreground">
                    {lt(service(b.service_id)?.name)} · {masterName(specialist(b.specialist_id))}
                  </span>
                </span>
                {b.status === "cancelled" ? (
                  <StatusChip tone="negative">Отменена</StatusChip>
                ) : (
                  <ClientPayChip b={b} />
                )}
              </button>
            </li>
          ))}
        </ul>
      </DialogBody>
      <DialogFooter>
        <Button
          onClick={() =>
            onBooking({
              mode: "new",
              client: {
                client_name: client.name === "Без имени" ? null : client.name,
                client_phone: client.phone,
                client_email: client.email,
                client_id: client.clientId,
                lang: client.lang,
              },
            })
          }
        >
          <Plus />
          Записать
        </Button>
      </DialogFooter>
    </>
  );
}
