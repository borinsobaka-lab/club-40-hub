import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Plus } from "lucide-react";

import { AdminShell } from "@/components/admin-shell";
import { DataPagination, usePagination } from "@/components/data-pagination";
import { BookingDialog, type BookingTarget } from "@/components/massage/booking-dialog";
import {
  ClientPayChip,
  MasterName,
  MassageClientName,
  MassageGate,
  PhoneLink,
} from "@/components/massage/parts";
import { MassagePageSkeleton } from "@/components/page-skeletons";
import { TableSkeletonRows } from "@/components/skeletons";
import { TableToolbar, ToolbarReset, ToolbarSearch } from "@/components/table-toolbar";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatTile } from "@/components/ui/stat-tile";
import { StatusChip } from "@/components/ui/status-chip";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { massageBookingsQuery, MASSAGE_SITE, useMassageCatalog } from "@/lib/massage/data";
import {
  addDays,
  bookingKind,
  byTime,
  dayLabel,
  isPast,
  lt,
  masterName,
  SOURCE_LABEL,
  tbilisiNow,
  weekStart,
} from "@/lib/massage/logic";

export const Route = createFileRoute("/_authenticated/massage/")({
  head: () => ({ meta: [{ title: "Записи на массаж — Base40 Admin" }] }),
  pendingComponent: MassagePageSkeleton,
  component: MassageBookingsPage,
});

const ALL = "all";
const TABS = [
  { value: "next", label: "Предстоящие" },
  { value: "past", label: "Прошедшие" },
  { value: "cancelled", label: "Отменённые" },
] as const;
type Tab = (typeof TABS)[number]["value"];

function MassageBookingsPage() {
  const [target, setTarget] = useState<BookingTarget | null>(null);
  return (
    <AdminShell
      title="Записи на массаж"
      actions={
        <>
          <Button variant="outline" asChild className="max-sm:hidden">
            <a href={MASSAGE_SITE} target="_blank" rel="noreferrer">
              <ExternalLink />
              Сайт записи
            </a>
          </Button>
          <Button onClick={() => setTarget({ mode: "new" })}>
            <Plus />
            Записать
          </Button>
        </>
      }
    >
      <MassageGate>
        <Bookings onOpen={(id) => setTarget({ mode: "view", id })} />
      </MassageGate>
      <BookingDialog target={target} onClose={() => setTarget(null)} />
    </AdminShell>
  );
}

function Bookings({ onOpen }: { onOpen: (id: string) => void }) {
  const { data: bookings = [], isLoading } = useQuery(massageBookingsQuery);
  const { specialist, service, specialists } = useMassageCatalog();
  const [tab, setTab] = useState<Tab>("next");
  const [search, setSearch] = useState("");
  const [master, setMaster] = useState(ALL);
  const [pay, setPay] = useState(ALL);
  const now = tbilisiNow();
  const { date: today, minutes } = now;

  const stats = useMemo(() => {
    const at = { date: today, minutes };
    const ok = bookings.filter((b) => b.status === "confirmed");
    const monday = weekStart(today);
    const sunday = addDays(monday, 6);
    return {
      today: ok.filter((b) => b.date === today).length,
      week: ok.filter((b) => b.date >= monday && b.date <= sunday).length,
      ahead: ok.filter((b) => !isPast(b, at)).length,
      unpaid: ok.filter((b) => isPast(b, at) && bookingKind(b) === "self" && !b.client_paid_at)
        .length,
    };
  }, [bookings, today, minutes]);

  const rows = useMemo(() => {
    const at = { date: today, minutes };
    const term = search.trim().toLowerCase();
    const digits = term.replace(/\D/g, "");
    const list = bookings.filter((b) => {
      const where: Tab = b.status === "cancelled" ? "cancelled" : isPast(b, at) ? "past" : "next";
      if (where !== tab) return false;
      if (master !== ALL && b.specialist_id !== master) return false;
      if (pay === "unpaid" && (bookingKind(b) !== "self" || b.client_paid_at)) return false;
      if (pay === "paid" && !b.client_paid_at) return false;
      if ((pay === "membership" || pay === "gift") && bookingKind(b) !== pay) return false;
      if (!term) return true;
      return (
        `${b.client_name ?? ""} ${b.client_email ?? ""}`.toLowerCase().includes(term) ||
        (digits.length >= 3 && (b.client_phone ?? "").replace(/\D/g, "").includes(digits))
      );
    });
    list.sort(byTime);
    return tab === "next" ? list : list.reverse();
  }, [bookings, tab, search, master, pay, today, minutes]);

  const table = usePagination(rows, undefined, `${tab}|${search}|${master}|${pay}`);
  const filtered = !!search || master !== ALL || pay !== ALL;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Сегодня" value={stats.today} loading={isLoading} />
        <StatTile label="На этой неделе" value={stats.week} loading={isLoading} />
        <StatTile label="Впереди" value={stats.ahead} loading={isLoading} />
        <StatTile label="Прошли без отметки оплаты" value={stats.unpaid} loading={isLoading} />
      </div>
      <TableToolbar>
        <ToolbarSearch value={search} onChange={setSearch} placeholder="Имя, телефон или почта" />
        <SegmentedControl
          aria-label="Какие записи"
          value={tab}
          onChange={setTab}
          options={TABS.map((t) => ({ ...t }))}
        />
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
        <Select value={pay} onValueChange={setPay}>
          <SelectTrigger className="w-48" aria-label="Оплата">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Любая оплата</SelectItem>
            <SelectItem value="unpaid">Не отмечена</SelectItem>
            <SelectItem value="paid">Оплачено клиентом</SelectItem>
            <SelectItem value="membership">По абонементу</SelectItem>
            <SelectItem value="gift">Подарочный</SelectItem>
          </SelectContent>
        </Select>
        <ToolbarReset
          active={filtered}
          onReset={() => {
            setSearch("");
            setMaster(ALL);
            setPay(ALL);
          }}
        />
      </TableToolbar>
      <div className="rounded-lg border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Когда</TableHead>
              <TableHead>Клиент</TableHead>
              <TableHead>Телефон</TableHead>
              <TableHead>Услуга</TableHead>
              <TableHead>Массажист</TableHead>
              <TableHead>Оплата</TableHead>
              <TableHead>Откуда</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableSkeletonRows columns={8} />
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-sm text-muted-foreground">
                  {filtered ? "Ничего не найдено" : "Записей нет"}
                </TableCell>
              </TableRow>
            ) : (
              table.paged.map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    <span className="font-medium">{dayLabel(b.date)}</span>
                    {b.date.slice(0, 4) !== today.slice(0, 4) && ` ${b.date.slice(0, 4)}`},{" "}
                    {b.start_time}–{b.end_time}
                  </TableCell>
                  <TableCell>
                    <MassageClientName name={b.client_name} clientId={b.client_id} />
                    {b.comment && (
                      <p
                        className="max-w-56 truncate text-xs text-muted-foreground"
                        title={b.comment}
                      >
                        {b.comment}
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    <PhoneLink phone={b.client_phone} />
                  </TableCell>
                  <TableCell>{lt(service(b.service_id)?.name) || "—"}</TableCell>
                  <TableCell>
                    <MasterName master={specialist(b.specialist_id)} />
                  </TableCell>
                  <TableCell>
                    {b.status === "cancelled" ? (
                      <StatusChip tone="negative">Отменена</StatusChip>
                    ) : tab === "next" && bookingKind(b) === "self" && !b.client_paid_at ? (
                      <StatusChip>На месте</StatusChip>
                    ) : (
                      <ClientPayChip b={b} />
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {SOURCE_LABEL[b.source]}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="outline" size="sm" onClick={() => onOpen(b.id)}>
                      Открыть
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        <DataPagination {...table} loading={isLoading} />
      </div>
    </div>
  );
}
