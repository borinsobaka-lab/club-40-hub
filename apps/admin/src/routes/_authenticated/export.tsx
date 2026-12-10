import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { FileDown, Loader2, Mail, Phone, PhoneCall } from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "@/components/admin-shell";
import { Button } from "@/components/ui/button";
import { CheckboxOption, FormField, InfoNote } from "@/components/ui/form-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { ExportPageSkeleton } from "@/components/page-skeletons";
import { useAdminAccess } from "@/hooks/use-admin-access";
import { useStudios } from "@/hooks/use-studios";
import { supabase } from "@/integrations/supabase/client";
import { todayISO } from "@/lib/format";
import {
  clientLines,
  excelDate,
  membershipLines,
  type ClientLine,
  type ExportMembershipRow,
  type MembershipLine,
} from "@/lib/export-memberships";
import {
  callLists,
  emailList,
  LAPSED_DAYS,
  phoneList,
  type CallLine,
  type CallMembershipRow,
  type ContactClientRow,
  type LapsedLine,
  type RenewedLine,
} from "@/lib/export-contacts";

/**
 * «Управление» → «Экспорт» (решение владельца 2026-11-15): выгрузка
 * абонементов клиентов в Excel — свести с выгрузкой прежней учётной системы
 * и найти тех, у кого абонемент там закончился, а здесь нового нет. Два
 * листа: «Абонементы» (строка на абонемент) и «Клиенты» (строка на клиента:
 * есть ли действующий). Только владельцу клуба — в файле личные данные;
 * строки — абонементы его клубов (client_memberships.studio_id, у пакетных —
 * клуб продажи), RLS действует. Разбор строк — lib/export-memberships.ts.
 *
 * Выгрузки под акцию (решение владельца 2026-12-10): почты (одна колонка —
 * в сервис рассылки писем), телефоны (одна колонка — в сервис SMS) и база
 * для прозвона с порядком «кого звонить первым» — lib/export-contacts.ts.
 * Почты и телефоны — клиенты, заведённые в выбранных клубах
 * (clients.studio_id).
 */
export const Route = createFileRoute("/_authenticated/export")({
  head: () => ({ meta: [{ title: "Экспорт — Base40 Admin" }] }),
  pendingComponent: ExportPageSkeleton,
  component: ExportPage,
});

type Mode = "current" | "all";
const MODES = [
  { value: "current" as const, label: "Только действующие" },
  { value: "all" as const, label: "Все абонементы" },
];

const COLUMNS =
  "id, studio_id, status, started_at, ends_at, visits_left, personal_left, diagnostics_left, starts_on_first_visit, created_at, clients(id, full_name, first_name, last_name, email, phone, phone2), memberships(name, kind)";
const PAGE = 1000;

/** Постранично: PostgREST отдаёт не больше 1000 строк. */
async function loadPaged<T>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

/** Все абонементы клубов. */
const loadMemberships = (studioIds: string[]) =>
  loadPaged<ExportMembershipRow>((from, to) =>
    supabase
      .from("client_memberships")
      .select(COLUMNS)
      .in("studio_id", studioIds)
      .order("id")
      .range(from, to),
  );

const loadContacts = (studioIds: string[]) =>
  loadPaged<ContactClientRow>((from, to) =>
    supabase
      .from("clients")
      .select("id, email, phone, phone2")
      .in("studio_id", studioIds)
      .order("id")
      .range(from, to),
  );

const CALL_COLUMNS =
  "id, studio_id, status, balance_kind, started_at, ends_at, visits_left, personal_left, starts_on_first_visit, created_at, clients(id, full_name, first_name, last_name, phone, phone2, last_visit_date), memberships(name, kind, visits_count, personal_count)";

const loadCallRows = (studioIds: string[]) =>
  loadPaged<CallMembershipRow>((from, to) =>
    supabase
      .from("client_memberships")
      .select(CALL_COLUMNS)
      .in("studio_id", studioIds)
      .order("id")
      .range(from, to),
  );

const DATE = "dd.mm.yyyy";
const bold = (value: string) => ({ value, fontWeight: "bold" as const });
const str = (value: string) => ({ value, type: String });
const num = (value: number | null) => ({ value: value ?? undefined, type: Number });
const date = (iso: string | null) => ({
  value: excelDate(iso) ?? undefined,
  type: Date,
  format: DATE,
});
const yes = (v: boolean) => str(v ? "да" : "нет");

const MEMBERSHIP_COLUMNS = [
  { header: bold("Клиент"), cell: (l: MembershipLine) => str(l.client), width: 28 },
  { header: bold("Почта"), cell: (l: MembershipLine) => str(l.email), width: 28 },
  { header: bold("Телефон"), cell: (l: MembershipLine) => str(l.phone), width: 16 },
  { header: bold("Телефон 2"), cell: (l: MembershipLine) => str(l.phone2), width: 16 },
  { header: bold("Клуб"), cell: (l: MembershipLine) => str(l.club), width: 16 },
  { header: bold("Абонемент"), cell: (l: MembershipLine) => str(l.membership), width: 28 },
  { header: bold("Тип"), cell: (l: MembershipLine) => str(l.kind), width: 22 },
  { header: bold("Статус"), cell: (l: MembershipLine) => str(l.status), width: 18 },
  { header: bold("Действует"), cell: (l: MembershipLine) => yes(l.current), width: 10 },
  { header: bold("Начало"), cell: (l: MembershipLine) => date(l.startedAt), width: 12 },
  { header: bold("Окончание"), cell: (l: MembershipLine) => date(l.endsAt), width: 12 },
  { header: bold("Осталось групповых"), cell: (l: MembershipLine) => num(l.visitsLeft), width: 12 },
  {
    header: bold("Осталось персональных"),
    cell: (l: MembershipLine) => num(l.personalLeft),
    width: 12,
  },
  {
    header: bold("Осталось диагностик"),
    cell: (l: MembershipLine) => num(l.diagnosticsLeft),
    width: 12,
  },
  { header: bold("Оформлен"), cell: (l: MembershipLine) => date(l.createdAt), width: 12 },
];

const CLIENT_COLUMNS = [
  { header: bold("Клиент"), cell: (l: ClientLine) => str(l.client), width: 28 },
  { header: bold("Почта"), cell: (l: ClientLine) => str(l.email), width: 28 },
  { header: bold("Телефон"), cell: (l: ClientLine) => str(l.phone), width: 16 },
  { header: bold("Телефон 2"), cell: (l: ClientLine) => str(l.phone2), width: 16 },
  { header: bold("Клубы"), cell: (l: ClientLine) => str(l.clubs), width: 20 },
  { header: bold("Есть действующий"), cell: (l: ClientLine) => yes(l.hasCurrent), width: 12 },
  { header: bold("Действующий абонемент"), cell: (l: ClientLine) => str(l.current), width: 28 },
  { header: bold("Действует до"), cell: (l: ClientLine) => date(l.currentEndsAt), width: 12 },
  { header: bold("Последний закончившийся"), cell: (l: ClientLine) => str(l.lastEnded), width: 28 },
  { header: bold("Закончился"), cell: (l: ClientLine) => date(l.lastEndedAt), width: 12 },
  { header: bold("Абонементов всего"), cell: (l: ClientLine) => num(l.total), width: 10 },
];

const EMAIL_COLUMNS = [{ header: bold("Email"), cell: (e: string) => str(e), width: 36 }];
const PHONE_COLUMNS = [{ header: bold("Телефон"), cell: (p: string) => str(p), width: 18 }];

/** Цвет приоритета — как красная заливка в прежней ручной таблице. */
const PRIORITY_FILL: Record<number, string> = { 1: "#F4C7C3", 2: "#FCE8B2", 3: "#FFFFFF" };
const PRIORITY_LABEL: Record<number, string> = {
  1: "1 — срочно",
  2: "2 — скоро",
  3: "3 — позже",
};
const wrap = (value: string) => ({ value, type: String, wrap: true });
const blank = () => str("");

const CALL_COLUMNS_XLSX = [
  { header: bold("№"), cell: (l: CallLine & { n: number }) => num(l.n), width: 6 },
  {
    header: bold("Приоритет"),
    cell: (l: CallLine) => ({
      value: PRIORITY_LABEL[l.priority],
      type: String,
      backgroundColor: PRIORITY_FILL[l.priority],
    }),
    width: 12,
  },
  { header: bold("Клиент"), cell: (l: CallLine) => str(l.client), width: 28 },
  { header: bold("Телефоны"), cell: (l: CallLine) => str(l.phones), width: 30 },
  { header: bold("Клуб"), cell: (l: CallLine) => str(l.club), width: 16 },
  { header: bold("Абонемент"), cell: (l: CallLine) => wrap(l.membership), width: 30 },
  { header: bold("Статус"), cell: (l: CallLine) => str(l.status), width: 14 },
  { header: bold("Окончание абонемента"), cell: (l: CallLine) => date(l.endsAt), width: 13 },
  { header: bold("Дней до окончания"), cell: (l: CallLine) => num(l.daysLeft), width: 11 },
  { header: bold("Остаток занятий"), cell: (l: CallLine) => num(l.left), width: 10 },
  {
    header: bold("Закончится через ≈ дн."),
    cell: (l: CallLine) => num(l.forecast),
    width: 12,
  },
  { header: bold("Что раньше"), cell: (l: CallLine) => str(l.endsFirst), width: 11 },
  { header: bold("Последнее посещение"), cell: (l: CallLine) => date(l.lastVisit), width: 13 },
  { header: bold("Ещё у клиента"), cell: (l: CallLine) => wrap(l.other), width: 30 },
  { header: bold("Результат звонка"), cell: blank, width: 24 },
  { header: bold("Комментарий"), cell: blank, width: 30 },
];

const LAPSED_COLUMNS = [
  { header: bold("№"), cell: (l: LapsedLine & { n: number }) => num(l.n), width: 6 },
  { header: bold("Клиент"), cell: (l: LapsedLine) => str(l.client), width: 28 },
  { header: bold("Телефоны"), cell: (l: LapsedLine) => str(l.phones), width: 30 },
  { header: bold("Клуб"), cell: (l: LapsedLine) => str(l.club), width: 16 },
  { header: bold("Последний абонемент"), cell: (l: LapsedLine) => wrap(l.membership), width: 30 },
  { header: bold("Тип"), cell: (l: LapsedLine) => str(l.kind), width: 18 },
  { header: bold("Закончился"), cell: (l: LapsedLine) => date(l.endedAt), width: 12 },
  { header: bold("Дней назад"), cell: (l: LapsedLine) => num(l.daysAgo), width: 10 },
  { header: bold("Как закончился"), cell: (l: LapsedLine) => str(l.how), width: 20 },
  { header: bold("Последнее посещение"), cell: (l: LapsedLine) => date(l.lastVisit), width: 13 },
  { header: bold("Результат звонка"), cell: blank, width: 24 },
  { header: bold("Комментарий"), cell: blank, width: 30 },
];

const RENEWED_COLUMNS = [
  { header: bold("Клиент"), cell: (l: RenewedLine) => str(l.client), width: 28 },
  { header: bold("Телефоны"), cell: (l: RenewedLine) => str(l.phones), width: 30 },
  { header: bold("Клуб"), cell: (l: RenewedLine) => str(l.club), width: 16 },
  { header: bold("Текущий абонемент"), cell: (l: RenewedLine) => wrap(l.membership), width: 30 },
  { header: bold("Окончание"), cell: (l: RenewedLine) => date(l.endsAt), width: 12 },
  { header: bold("Остаток занятий"), cell: (l: RenewedLine) => num(l.left), width: 10 },
  { header: bold("Уже куплен"), cell: (l: RenewedLine) => wrap(l.renewal), width: 30 },
];

const numbered = <T,>(rows: T[]) => rows.map((r, i) => ({ ...r, n: i + 1 }));

async function writer() {
  // Писатель Excel — только на этой странице, по нажатию.
  const mod = await import("write-excel-file/browser");
  return { writeXlsxFile: mod.default, getSheetData: mod.getSheetData };
}

type Busy = null | "emails" | "phones" | "call" | "memberships";

function ExportPage() {
  const access = useAdminAccess();
  const { data: studios } = useStudios();
  const clubs = (studios ?? []).filter((s) => access?.studios[s.id]?.owner);
  const [picked, setPicked] = useState<string[] | null>(null);
  const selected = picked ?? clubs.map((c) => c.id);
  const [mode, setMode] = useState<Mode>("current");
  const [busy, setBusy] = useState<Busy>(null);

  const toggle = (id: string, on: boolean) =>
    setPicked(on ? [...new Set([...selected, id])] : selected.filter((x) => x !== id));

  /** Общая обёртка: проверка клубов, флаг загрузки, тост ошибки. */
  const run = async (what: Exclude<Busy, null>, job: () => Promise<string>) => {
    if (selected.length === 0) {
      toast.error("Выберите хотя бы один клуб");
      return;
    }
    setBusy(what);
    try {
      toast.success(await job());
    } catch (e) {
      toast.error("Не удалось выгрузить: " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(null);
    }
  };

  const downloadEmails = () =>
    run("emails", async () => {
      const list = emailList(await loadContacts(selected));
      const { writeXlsxFile, getSheetData } = await writer();
      await writeXlsxFile(getSheetData(list, EMAIL_COLUMNS), {
        columns: EMAIL_COLUMNS,
        sheet: "Email",
      }).toFile(`email-${todayISO()}.xlsx`);
      return `Выгружено адресов: ${list.length}`;
    });

  const downloadPhones = () =>
    run("phones", async () => {
      const list = phoneList(await loadContacts(selected));
      const { writeXlsxFile, getSheetData } = await writer();
      await writeXlsxFile(getSheetData(list, PHONE_COLUMNS), {
        columns: PHONE_COLUMNS,
        sheet: "Телефоны",
      }).toFile(`telefony-${todayISO()}.xlsx`);
      return `Выгружено номеров: ${list.length}`;
    });

  const downloadCall = () =>
    run("call", async () => {
      const today = todayISO();
      const names = new Map(clubs.map((c) => [c.id, c.name]));
      const { call, lapsed, renewed } = callLists(
        await loadCallRows(selected),
        (id) => names.get(id) ?? "",
        today,
      );
      const { writeXlsxFile, getSheetData } = await writer();
      await writeXlsxFile([
        {
          data: getSheetData(numbered(call), CALL_COLUMNS_XLSX),
          columns: CALL_COLUMNS_XLSX,
          sheet: "Прозвон",
          stickyRowsCount: 1,
        },
        {
          data: getSheetData(numbered(lapsed), LAPSED_COLUMNS),
          columns: LAPSED_COLUMNS,
          sheet: "Закончился, не продлили",
          stickyRowsCount: 1,
        },
        {
          data: getSheetData(renewed, RENEWED_COLUMNS),
          columns: RENEWED_COLUMNS,
          sheet: "Уже продлили",
          stickyRowsCount: 1,
        },
      ]).toFile(`prozvon-${today}.xlsx`);
      return `Прозвон — ${call.length}, закончился — ${lapsed.length}, уже продлили — ${renewed.length}`;
    });

  const download = () =>
    run("memberships", async () => {
      const today = todayISO();
      const names = new Map(clubs.map((c) => [c.id, c.name]));
      const clubName = (id: string) => names.get(id) ?? "";
      const rows = await loadMemberships(selected);
      const all = membershipLines(rows, clubName, today);
      const lines = mode === "current" ? all.filter((l) => l.current) : all;
      const clients = clientLines(rows, clubName, today);
      const { writeXlsxFile, getSheetData } = await writer();
      await writeXlsxFile([
        {
          data: getSheetData(lines, MEMBERSHIP_COLUMNS),
          columns: MEMBERSHIP_COLUMNS,
          sheet: "Абонементы",
          stickyRowsCount: 1,
        },
        {
          data: getSheetData(clients, CLIENT_COLUMNS),
          columns: CLIENT_COLUMNS,
          sheet: "Клиенты",
          stickyRowsCount: 1,
        },
      ]).toFile(`abonementy-${today}.xlsx`);
      return `Выгружено: абонементов — ${lines.length}, клиентов — ${clients.length}`;
    });

  const spin = (what: Busy, Icon: typeof FileDown) =>
    busy === what ? <Loader2 className="animate-spin" /> : <Icon />;
  const disabled = busy !== null || clubs.length === 0;

  return (
    <AdminShell title="Экспорт">
      <div className="max-w-4xl space-y-8">
        <section className="space-y-4 rounded-lg border bg-background p-6">
          <FormField
            label="Клубы"
            required
            tip="Из каких клубов выгружать — для всех выгрузок ниже."
          >
            <div className="flex flex-wrap gap-x-6 gap-y-2 pt-1">
              {clubs.map((c) => (
                <CheckboxOption
                  key={c.id}
                  checked={selected.includes(c.id)}
                  onCheckedChange={(on) => toggle(c.id, on)}
                >
                  {c.name}
                </CheckboxOption>
              ))}
            </div>
          </FormField>
          <InfoNote>
            В файлах личные данные клиентов — не пересылайте их без надобности и удалите после
            рассылки.
          </InfoNote>
        </section>

        <section className="space-y-4 rounded-lg border bg-background p-6">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold">База для прозвона</h2>
            <p className="text-sm text-muted-foreground">
              Лист «Прозвон» — клиенты с действующим абонементом, сверху те, у кого он закончится
              раньше. У абонемента два конца — срок и остаток занятий: остаток переводится в дни по
              тому, как часто клиент ходит (по этому абонементу; мало истории — 2 занятия в неделю),
              и берётся то, что наступит раньше, — колонка «Закончится через ≈ дн.». Приоритет: 1 —
              до 14 дней, 2 — до 30, 3 — позже. Телефоны — через запятую, в конце — пустые
              «Результат звонка» и «Комментарий».
            </p>
            <p className="text-sm text-muted-foreground">
              Кто уже купил следующий абонемент и ещё не начал его, в прозвон не входит — акцией ему
              не продать; они на листе «Уже продлили». Абонемент закончился за последние{" "}
              {LAPSED_DAYS} дней, а нового нет — лист «Закончился, не продлили»: их тоже стоит
              обзвонить, свежие сверху.
            </p>
          </div>
          <Button onClick={downloadCall} disabled={disabled}>
            {spin("call", PhoneCall)} Скачать базу для прозвона
          </Button>
        </section>

        <section className="space-y-4 rounded-lg border bg-background p-6">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold">Почты и телефоны для рассылок</h2>
            <p className="text-sm text-muted-foreground">
              Файл Excel с одной колонкой — для загрузки в сервис рассылки писем или SMS. Все
              клиенты выбранных клубов, без повторов. Почта — в нижнем регистре, без явно ошибочных;
              телефон — в международном виде (+995…), оба номера клиента отдельными строками.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button onClick={downloadEmails} disabled={disabled}>
              {spin("emails", Mail)} Скачать почты
            </Button>
            <Button onClick={downloadPhones} disabled={disabled}>
              {spin("phones", Phone)} Скачать телефоны
            </Button>
          </div>
        </section>

        <section className="space-y-4 rounded-lg border bg-background p-6">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold">Абонементы клиентов</h2>
            <p className="text-sm text-muted-foreground">
              Файл Excel для сверки с прежней учётной системой. Лист «Абонементы» — строка на каждый
              абонемент: клиент, почта, телефон, клуб, статус, срок и остаток. Лист «Клиенты» —
              строка на клиента: есть ли у него сейчас действующий абонемент и когда закончился
              последний.
            </p>
          </div>

          <FormField
            label="Абонементы"
            tip="«Только действующие» — действует, заморожен, ждёт первого посещения или начала после текущего. Лист «Клиенты» строится по всем абонементам."
          >
            <SegmentedControl
              aria-label="Какие абонементы"
              value={mode}
              onChange={setMode}
              options={MODES}
            />
          </FormField>

          <InfoNote>
            Почта — в нижнем регистре, телефон — в международном виде (+995…): по ним удобно сводить
            таблицы.
          </InfoNote>

          <Button onClick={download} disabled={disabled}>
            {spin("memberships", FileDown)} Скачать Excel
          </Button>
        </section>
      </div>
    </AdminShell>
  );
}
