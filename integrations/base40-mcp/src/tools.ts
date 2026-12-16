import type { SQL } from "bun";

import { scrubText } from "./scrub";

/**
 * Инструменты MCP. Каждый — фиксированный запрос к схеме mcp (представления
 * без персональных данных клиентов и функции отчётов,
 * db/migrations/2026-12-10_zz_mcp_readonly.sql) ролью mcp_reader: модель
 * передаёт только параметры (клубы, даты, вид), SQL она не пишет.
 * У всех: studio_ids (пусто — все клубы), date_from / date_to (даты по
 * Тбилиси, включительно; по умолчанию — последние 30 дней).
 */

export class ToolInputError extends Error {}

type Json = Record<string, unknown>;

export type ToolDef = {
  name: string;
  title: string;
  description: string;
  inputSchema: Json;
  run: (sql: SQL, args: Json) => Promise<unknown>;
};

const MAX_DAYS = 731;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function tbilisiToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tbilisi" }).format(now);
}

function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function validDate(s: string) {
  return DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
}

export type Period = { from: string; to: string };

export function parsePeriod(args: Json, defaultDays = 30): Period {
  const to = args.date_to == null ? tbilisiToday() : String(args.date_to);
  const from = args.date_from == null ? addDays(to, -(defaultDays - 1)) : String(args.date_from);
  if (!validDate(from)) throw new ToolInputError("date_from — дата в формате YYYY-MM-DD");
  if (!validDate(to)) throw new ToolInputError("date_to — дата в формате YYYY-MM-DD");
  if (from > to) throw new ToolInputError("date_from позже date_to");
  if (daysBetween(from, to) > MAX_DAYS) throw new ToolInputError(`Период — не длиннее ${MAX_DAYS} дней`);
  return { from, to };
}

/**
 * Список → литерал массива Postgres ('{"a","b"}', null — null). Bun.SQL в
 * разных версиях передаёт JS-массив по-разному (1.4.3 — строкой «a,b»,
 * и «::uuid[]» падал с malformed array literal), поэтому массивы — всегда
 * так, явным литералом.
 */
export function pgArray(list: readonly string[] | null | undefined): string | null {
  if (list == null) return null;
  return `{${list.map((v) => `"${String(v).replace(/["\\]/g, (c) => `\\${c}`)}"`).join(",")}}`;
}

export async function resolveStudios(sql: SQL, args: Json): Promise<string[]> {
  const raw = args.studio_ids;
  const all = (await sql`select id from mcp.studios order by name`) as { id: string }[];
  if (raw == null || (Array.isArray(raw) && raw.length === 0)) return all.map((s) => s.id);
  if (!Array.isArray(raw) || raw.some((v) => typeof v !== "string" || !UUID.test(v)))
    throw new ToolInputError("studio_ids — список id клубов (uuid); список клубов — инструмент catalog");
  const known = new Set(all.map((s) => s.id));
  const unknown = (raw as string[]).filter((id) => !known.has(id.toLowerCase()));
  if (unknown.length) throw new ToolInputError(`Нет клубов с id: ${unknown.join(", ")}`);
  return [...new Set((raw as string[]).map((id) => id.toLowerCase()))];
}

function intArg(args: Json, key: string, def: number, min: number, max: number) {
  const v = args[key];
  if (v == null) return def;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new ToolInputError(`${key} — целое от ${min} до ${max}`);
  return n;
}

function enumArg<T extends string>(args: Json, key: string, values: readonly T[], def: T): T {
  const v = args[key];
  if (v == null) return def;
  if (typeof v !== "string" || !values.includes(v as T))
    throw new ToolInputError(`${key} — одно из: ${values.join(", ")}`);
  return v as T;
}

function enumListArg<T extends string>(args: Json, key: string, values: readonly T[]): T[] | null {
  const v = args[key];
  if (v == null || (Array.isArray(v) && v.length === 0)) return null;
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || !values.includes(x as T)))
    throw new ToolInputError(`${key} — список из: ${values.join(", ")}`);
  return v as T[];
}

/** Одна строка с колонкой j (jsonb) — сам ответ. */
async function one(q: Promise<unknown>): Promise<unknown> {
  const rows = (await q) as { j: unknown }[];
  return rows[0]?.j ?? null;
}

// --- общие куски схемы ------------------------------------------------------

const common = {
  studio_ids: {
    type: "array",
    items: { type: "string", format: "uuid" },
    description: "id клубов (инструмент catalog, раздел studios). Пусто — все клубы.",
  },
  date_from: { type: "string", format: "date", description: "Начало периода, YYYY-MM-DD (по Тбилиси, включительно). По умолчанию — 30 дней до date_to." },
  date_to: { type: "string", format: "date", description: "Конец периода, YYYY-MM-DD (включительно). По умолчанию — сегодня." },
};

const paging = {
  limit: { type: "integer", minimum: 1, maximum: 500, description: "Строк в ответе (для списков), по умолчанию 100." },
  offset: { type: "integer", minimum: 0, description: "Пропустить строк (для списков)." },
};

function schema(props: Json, extra: Json = {}): Json {
  return { type: "object", properties: { ...common, ...props }, additionalProperties: false, ...extra };
}

// --- 1. Продажи абонементов -------------------------------------------------

const SALES_VIEWS = ["summary", "sales", "payments", "debts"] as const;

async function membershipSales(sql: SQL, args: Json) {
  const ids = await resolveStudios(sql, args);
  const { from, to } = parsePeriod(args);
  const view = enumArg(args, "view", SALES_VIEWS, "summary");
  const limit = intArg(args, "limit", 100, 1, 500);
  const offset = intArg(args, "offset", 0, 0, 1_000_000);
  const today = tbilisiToday();

  if (view === "summary") {
    const data = await one(sql`
      with s as (
        select * from mcp.sales
         where studio_id = any (${pgArray(ids)}::uuid[]) and sold_at between ${from}::date and ${to}::date
           and membership_kind is distinct from 'carryover'
      ),
      p as (
        select * from mcp.sale_payments
         where studio_id = any (${pgArray(ids)}::uuid[]) and paid and paid_on between ${from}::date and ${to}::date
      ),
      d as (
        select * from mcp.sale_payments
         where studio_id = any (${pgArray(ids)}::uuid[]) and not paid and not written_off
      )
      select jsonb_build_object(
        'sold', (select jsonb_build_object(
                   'count', count(*), 'revenue', coalesce(sum(total_amount), 0),
                   'list_price', coalesce(sum(list_price), 0), 'discounts', coalesce(sum(discount_amount), 0),
                   'paid_so_far', coalesce(sum(paid_amount), 0), 'unpaid', coalesce(sum(unpaid_amount), 0),
                   'refunded', coalesce(sum(refunded_amount), 0),
                   'avg_check', round(coalesce(avg(total_amount), 0), 2),
                   'unique_clients', count(distinct client_id)) from s),
        'sold_by_membership', (select coalesce(jsonb_agg(x order by x->>'revenue' desc), '[]') from (
                   select jsonb_build_object('membership', coalesce(membership_name, 'Без названия'),
                     'kind', membership_kind, 'count', count(*), 'revenue', sum(total_amount)) x
                     from s group by membership_name, membership_kind order by sum(total_amount) desc) q),
        'sold_by_kind', (select coalesce(jsonb_object_agg(k, n), '{}') from (
                   select coalesce(sale_kind, 'none') k, count(*) n from s group by 1) q),
        'sold_by_channel', (select coalesce(jsonb_object_agg(k, n), '{}') from (
                   select added_via k, count(*) n from s group by 1) q),
        'sold_by_payment_state', (select coalesce(jsonb_object_agg(k, n), '{}') from (
                   select payment_state k, count(*) n from s group by 1) q),
        'sold_by_studio', (select coalesce(jsonb_agg(jsonb_build_object('studio_id', st.id, 'studio', st.name,
                   'count', q.n, 'revenue', q.v)), '[]') from (
                   select studio_id, count(*) n, sum(total_amount) v from s group by 1) q
                   join mcp.studios st on st.id = q.studio_id),
        'payments_received', (select jsonb_build_object('count', count(*), 'amount', coalesce(sum(amount), 0)) from p),
        'payments_by_method', (select coalesce(jsonb_object_agg(k, v), '{}') from (
                   select coalesce(method, 'unknown') k, sum(amount) v from p group by 1) q),
        'payments_by_studio', (select coalesce(jsonb_agg(jsonb_build_object('studio_id', st.id, 'studio', st.name,
                   'amount', q.v, 'count', q.n)), '[]') from (
                   select studio_id, sum(amount) v, count(*) n from p group by 1) q
                   join mcp.studios st on st.id = q.studio_id),
        'debt', (select jsonb_build_object(
                   'due_in_period', coalesce(sum(amount) filter (where due_date between ${from}::date and ${to}::date), 0),
                   'overdue_now', coalesce(sum(amount) filter (where due_date < ${today}::date), 0),
                   'total_unpaid', coalesce(sum(amount), 0),
                   'sales_with_debt', count(distinct sale_id)) from d),
        'refunds_in_period', (select jsonb_build_object('count', count(*), 'amount', coalesce(sum(amount), 0))
                   from mcp.refunds where studio_id = any (${pgArray(ids)}::uuid[])
                    and refunded_on between ${from}::date and ${to}::date)
      ) as j`);
    return { period: { from, to }, studio_ids: ids, ...(data as Json) };
  }

  if (view === "sales") {
    const data = await one(sql`
      with s as (
        select id, studio_id, client_id, membership_name, membership_kind, sold_at, total_amount,
               list_price, discount_amount, promo_code, payment_method, sale_kind, added_via,
               seller_name, trainer_name, membership_status, membership_ends_at, visits_left,
               personal_left, installments_count, paid_amount, unpaid_amount, overdue_amount,
               refunded_amount, payment_state, next_due_date, transferred
          from mcp.sales
         where studio_id = any (${pgArray(ids)}::uuid[]) and sold_at between ${from}::date and ${to}::date
      )
      select jsonb_build_object('total', (select count(*) from s),
        'rows', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from (
                   select * from s order by sold_at desc, id limit ${limit} offset ${offset}) t)) as j`);
    return { period: { from, to }, view, ...(data as Json) };
  }

  if (view === "payments") {
    const data = await one(sql`
      with p as (
        select sale_id, installment_id, studio_id, client_id, membership_name, membership_kind,
               due_date, paid_on, amount, method, seller_name
          from mcp.sale_payments
         where studio_id = any (${pgArray(ids)}::uuid[]) and paid and paid_on between ${from}::date and ${to}::date
      )
      select jsonb_build_object('total', (select count(*) from p),
        'amount', (select coalesce(sum(amount), 0) from p),
        'rows', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from (
                   select * from p order by paid_on desc, sale_id limit ${limit} offset ${offset}) t)) as j`);
    return { period: { from, to }, view, ...(data as Json) };
  }

  const data = await one(sql`
    with d as (
      select sale_id, installment_id, studio_id, client_id, membership_name, due_date, amount,
             due_date < ${today}::date as overdue
        from mcp.sale_payments
       where studio_id = any (${pgArray(ids)}::uuid[]) and not paid and not written_off
         and due_date between ${from}::date and ${to}::date
    )
    select jsonb_build_object('total', (select count(*) from d),
      'amount', (select coalesce(sum(amount), 0) from d),
      'rows', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from (
                 select * from d order by due_date, sale_id limit ${limit} offset ${offset}) t)) as j`);
  return { period: { from, to }, view, ...(data as Json) };
}

// --- 2. Расписание и наполняемость ------------------------------------------

const ENTRY_KINDS = ["group", "personal", "diagnostic", "other"] as const;

async function schedule(sql: SQL, args: Json) {
  const ids = await resolveStudios(sql, args);
  const { from, to } = parsePeriod(args, 7);
  const kinds = enumListArg(args, "kinds", ENTRY_KINDS) ?? ["group"];
  const withCancelled = args.include_cancelled === true;
  const limit = intArg(args, "limit", 100, 1, 500);
  const offset = intArg(args, "offset", 0, 0, 1_000_000);
  const data = await one(sql`
    with e as (
      select *, booked + attended + no_show as taken
        from mcp.schedule_entries
       where studio_id = any (${pgArray(ids)}::uuid[]) and local_date between ${from}::date and ${to}::date
         and kind = any (${pgArray(kinds)}::text[])
    ),
    live as (select * from e where not cancelled)
    select jsonb_build_object(
      'summary', (select jsonb_build_object(
          'entries', count(*), 'cancelled_entries', (select count(*) from e where cancelled),
          'past', count(*) filter (where starts_at <= now()),
          'capacity', coalesce(sum(capacity), 0),
          'places_taken', coalesce(sum(taken) filter (where capacity is not null), 0),
          'booking_fill_pct', case when sum(capacity) > 0
              then round(100.0 * sum(taken) filter (where capacity is not null) / sum(capacity), 1) end,
          'attended', coalesce(sum(attended), 0), 'no_show', coalesce(sum(no_show), 0),
          'booked_unmarked', coalesce(sum(booked), 0), 'waitlist', coalesce(sum(waitlist), 0),
          'cancelled_bookings', coalesce(sum(cancelled_bookings), 0),
          'attendance_fill_pct_past', case when sum(capacity) filter (where starts_at <= now()) > 0
              then round(100.0 * sum(attended) filter (where capacity is not null and starts_at <= now())
                         / sum(capacity) filter (where starts_at <= now()), 1) end,
          'full_entries', count(*) filter (where capacity is not null and taken >= capacity)) from live),
      'by_studio', (select coalesce(jsonb_agg(jsonb_build_object('studio_id', st.id, 'studio', st.name,
          'entries', q.n, 'capacity', q.cap, 'places_taken', q.taken, 'attended', q.att,
          'booking_fill_pct', case when q.cap > 0 then round(100.0 * q.taken / q.cap, 1) end)), '[]')
          from (select studio_id, count(*) n, sum(capacity) cap,
                       sum(taken) filter (where capacity is not null) taken, sum(attended) att
                  from live group by 1) q join mcp.studios st on st.id = q.studio_id),
      'total_rows', (select count(*) from e where ${withCancelled}::boolean or not cancelled),
      'rows', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from (
          select id, studio_id, kind, coalesce(workout_name, title) as name, local_date, local_time,
                 weekday, trainer_names, capacity, booked, attended, no_show, cancelled_bookings,
                 waitlist, trial_attended, cancelled,
                 case when capacity > 0 then round(100.0 * taken / capacity, 1) end as fill_pct
            from e where ${withCancelled}::boolean or not cancelled
           order by starts_at, id limit ${limit} offset ${offset}) t)
    ) as j`);
  return { period: { from, to }, studio_ids: ids, kinds, ...(data as Json) };
}

// --- 3. Записи на тренировки ------------------------------------------------

const BOOKING_STATUSES = ["booked", "waitlist", "attended", "no_show", "cancelled", "rejected"] as const;

async function bookings(sql: SQL, args: Json) {
  const ids = await resolveStudios(sql, args);
  const { from, to } = parsePeriod(args);
  const view = enumArg(args, "view", ["summary", "rows"] as const, "summary");
  const statuses = enumListArg(args, "statuses", BOOKING_STATUSES);
  const limit = intArg(args, "limit", 100, 1, 500);
  const offset = intArg(args, "offset", 0, 0, 1_000_000);
  if (view === "rows") {
    const data = await one(sql`
      with b as (
        select id, entry_id, studio_id, client_id, entry_kind, workout_name, local_date, starts_at,
               status, booked_at, booked_by_kind, cancelled_at, cancelled_by_kind,
               cancelled_lead_minutes, no_show_excused, charged_membership_kind
          from mcp.bookings
         where studio_id = any (${pgArray(ids)}::uuid[]) and local_date between ${from}::date and ${to}::date
           and (${pgArray(statuses)}::text[] is null or status = any (${pgArray(statuses)}::text[]))
      )
      select jsonb_build_object('total', (select count(*) from b),
        'rows', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from (
                   select * from b order by starts_at, id limit ${limit} offset ${offset}) t)) as j`);
    return { period: { from, to }, view, ...(data as Json) };
  }
  const data = await one(sql`
    with b as (
      select * from mcp.bookings
       where studio_id = any (${pgArray(ids)}::uuid[]) and local_date between ${from}::date and ${to}::date
         and (${pgArray(statuses)}::text[] is null or status = any (${pgArray(statuses)}::text[]))
    )
    select jsonb_build_object(
      'total', (select count(*) from b),
      'unique_clients', (select count(distinct client_id) from b),
      'by_status', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from b group by 1) q),
      'by_entry_kind', (select coalesce(jsonb_object_agg(entry_kind, n), '{}') from (select entry_kind, count(*) n from b group by 1) q),
      'booked_by', (select coalesce(jsonb_object_agg(k, n), '{}') from (
          select coalesce(booked_by_kind, 'unknown') k, count(*) n from b group by 1) q),
      'cancellations', (select jsonb_build_object(
          'count', count(*), 'by_client', count(*) filter (where cancelled_by_kind = 'client'),
          'by_staff', count(*) filter (where cancelled_by_kind = 'admin'),
          'unknown', count(*) filter (where cancelled_by_kind is null),
          'avg_lead_minutes', round(avg(cancelled_lead_minutes)),
          'late_under_2h', count(*) filter (where cancelled_lead_minutes < 120)) from b where status = 'cancelled'),
      'no_show', (select jsonb_build_object('count', count(*),
          'excused', count(*) filter (where no_show_excused)) from b where status = 'no_show'),
      'trial_visits', (select count(*) from b where status = 'attended' and charged_membership_kind = 'trial'),
      'by_weekday', (select coalesce(jsonb_object_agg(d, n), '{}') from (
          select extract(isodow from local_date)::int d, count(*) n from b where status = 'attended' group by 1) q),
      'by_workout', (select coalesce(jsonb_agg(jsonb_build_object('workout', w, 'bookings', n, 'attended', a) order by n desc), '[]')
          from (select coalesce(workout_name, 'Без тренировки') w, count(*) n,
                       count(*) filter (where status = 'attended') a
                  from b group by 1 order by 2 desc limit 30) q),
      'by_studio', (select coalesce(jsonb_agg(jsonb_build_object('studio_id', st.id, 'studio', st.name,
          'bookings', q.n, 'attended', q.a)), '[]')
          from (select studio_id, count(*) n, count(*) filter (where status = 'attended') a from b group by 1) q
          join mcp.studios st on st.id = q.studio_id)
    ) as j`);
  return { period: { from, to }, studio_ids: ids, ...(data as Json) };
}

// --- 4. Клиенты — только агрегаты -------------------------------------------

async function clientsStats(sql: SQL, args: Json) {
  const ids = await resolveStudios(sql, args);
  const { from, to } = parsePeriod(args);
  const before = addDays(from, -1);
  const today = tbilisiToday();
  const data = await one(sql`
    with c as (select * from mcp.clients where studio_id = any (${pgArray(ids)}::uuid[])),
    cm as (
      select * from mcp.client_memberships
       where membership_kind is distinct from 'trial' and status not in ('cancelled', 'refunded')
         and client_id in (select id from c)
    ),
    st as (
      select c.id,
        case when coalesce(c.registration_date, c.created_on) > ${before}::date then 'not_yet'
             when exists (select 1 from cm where cm.client_id = c.id and cm.created_on <= ${before}::date
                            and ((cm.ends_at is not null and cm.ends_at >= ${before}::date)
                                 or (cm.ends_at is null and cm.status in ('active', 'frozen', 'pending')))) then 'chk'
             when exists (select 1 from cm where cm.client_id = c.id and cm.created_on <= ${before}::date) then 'bchk'
             else 'pchk' end as s_from,
        case when coalesce(c.registration_date, c.created_on) > ${to}::date then 'not_yet'
             when exists (select 1 from cm where cm.client_id = c.id and cm.created_on <= ${to}::date
                            and ((cm.ends_at is not null and cm.ends_at >= ${to}::date)
                                 or (cm.ends_at is null and cm.status in ('active', 'frozen', 'pending')))) then 'chk'
             when exists (select 1 from cm where cm.client_id = c.id and cm.created_on <= ${to}::date) then 'bchk'
             else 'pchk' end as s_to
        from c
    ),
    n as (select * from c where registration_date between ${from}::date and ${to}::date),
    members as (select * from c where club_status = 'chk')
    select jsonb_build_object(
      'total_clients', (select count(*) from c),
      'status_now', (select coalesce(jsonb_object_agg(club_status, k), '{}') from (
          select club_status, count(*) k from c group by 1) q),
      'status_now_by_studio', (select coalesce(jsonb_agg(jsonb_build_object('studio_id', s.id, 'studio', s.name,
          'chk', q.chk, 'bchk', q.bchk, 'pchk', q.pchk)), '[]')
          from (select studio_id, count(*) filter (where club_status = 'chk') chk,
                       count(*) filter (where club_status = 'bchk') bchk,
                       count(*) filter (where club_status = 'pchk') pchk from c group by 1) q
          join mcp.studios s on s.id = q.studio_id),
      'new_clients', (select jsonb_build_object('count', count(*),
          'by_source', (select coalesce(jsonb_object_agg(source, k), '{}') from (select source, count(*) k from n group by 1) q),
          'by_studio', (select coalesce(jsonb_object_agg(studio_id, k), '{}') from (select studio_id, count(*) k from n group by 1) q),
          'by_month', (select coalesce(jsonb_object_agg(m, k), '{}') from (
              select to_char(registration_date, 'YYYY-MM') m, count(*) k from n group by 1) q),
          'with_app_account', count(*) filter (where has_app_account)) from n),
      'status_on_date_from', (select coalesce(jsonb_object_agg(s_from, k), '{}') from (
          select s_from, count(*) k from st where s_from <> 'not_yet' group by 1) q),
      'status_on_date_to', (select coalesce(jsonb_object_agg(s_to, k), '{}') from (
          select s_to, count(*) k from st where s_to <> 'not_yet' group by 1) q),
      'status_changes', (select coalesce(jsonb_agg(jsonb_build_object('from', s_from, 'to', s_to, 'clients', k)
          order by k desc), '[]')
          from (select s_from, s_to, count(*) k from st where s_from <> s_to group by 1, 2) q),
      'members_now', (select jsonb_build_object(
          'count', count(*), 'with_app_account', count(*) filter (where has_app_account),
          'active_in_app_30d', count(*) filter (where app_last_seen_on >= ${today}::date - 29),
          'avg_age', round(avg(age)::numeric, 1),
          'gender', (select coalesce(jsonb_object_agg(coalesce(gender, 'unknown'), k), '{}') from (
              select gender, count(*) k from members group by 1) q)) from members)
    ) as j`);
  return {
    period: { from, to },
    studio_ids: ids,
    statuses: {
      chk: "член клуба: действующий абонемент (не пробный), в том числе замороженный",
      bchk: "бывший член клуба: абонементы были, действующего нет",
      pchk: "потенциальный: абонементов не было (только пробное или ничего)",
    },
    note: "status_on_date_from — на день перед date_from, status_on_date_to — на date_to; статус на прошлую дату восстановлен по срокам абонементов (приблизительно: отхоженный без срока считается закончившимся)",
    ...(data as Json),
  };
}

// --- 5. Касса ---------------------------------------------------------------

async function cash(sql: SQL, args: Json) {
  const ids = await resolveStudios(sql, args);
  const { from, to } = parsePeriod(args);
  const withRows = args.include_operations === true;
  const limit = intArg(args, "limit", 100, 1, 500);
  const offset = intArg(args, "offset", 0, 0, 1_000_000);
  const data = await one(sql`
    with o as (select * from mcp.cash_operations where studio_id = any (${pgArray(ids)}::uuid[])),
    p as (select * from o where occurred_on between ${from}::date and ${to}::date)
    select jsonb_build_object(
      'studios', (select coalesce(jsonb_agg(jsonb_build_object(
          'studio_id', s.id, 'studio', s.name,
          'income', coalesce(q.income, 0), 'expense', coalesce(q.expense, 0),
          'net', coalesce(q.income, 0) - coalesce(q.expense, 0),
          'balance_at_date_to', coalesce(q.bal_to, 0), 'balance_now', coalesce(q.bal_now, 0))
          order by s.name), '[]')
          from mcp.studios s
          left join (
            select studio_id,
                   sum(amount) filter (where kind = 'income' and occurred_on between ${from}::date and ${to}::date) income,
                   sum(amount) filter (where kind = 'expense' and occurred_on between ${from}::date and ${to}::date) expense,
                   sum(case when kind = 'income' then amount else -amount end)
                     filter (where occurred_on <= ${to}::date) bal_to,
                   sum(case when kind = 'income' then amount else -amount end) bal_now
              from o group by 1) q on q.studio_id = s.id
         where s.id = any (${pgArray(ids)}::uuid[])),
      'totals', (select jsonb_build_object(
          'income', coalesce(sum(amount) filter (where kind = 'income'), 0),
          'expense', coalesce(sum(amount) filter (where kind = 'expense'), 0),
          'operations', count(*)) from p),
      'balance_now', (select coalesce(sum(case when kind = 'income' then amount else -amount end), 0) from o),
      'by_category', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'category', category,
          'amount', v, 'operations', n) order by v desc), '[]')
          from (select kind, coalesce(category, 'Без категории') category, sum(amount) v, count(*) n
                  from p group by 1, 2) q),
      'operations', case when ${withRows}::boolean then (
          select jsonb_build_object('total', (select count(*) from p),
            'rows', coalesce(jsonb_agg(to_jsonb(t)), '[]')) from (
            select id, studio_id, kind, category, amount, occurred_at, staff_user_id
              from p order by occurred_at desc, id limit ${limit} offset ${offset}) t) end
    ) as j`);
  return {
    period: { from, to },
    studio_ids: ids,
    note: "Касса — наличные: income — поступление, expense — выдача. balance_now — сумма всех операций клуба на сейчас, от периода не зависит.",
    ...(data as Json),
  };
}

// --- 6. Обратная связь ------------------------------------------------------

const FEEDBACK_KINDS = ["feedback", "nps", "trainer_comment", "trainer_rating"] as const;

type FeedbackItem = {
  kind: string;
  score: number | null;
  topic: string | null;
  mood: string | null;
  status: string | null;
  survey_type: string | null;
  trainer_id: string | null;
  text: string | null;
  resolution: string | null;
} & Json;

async function feedback(sql: SQL, args: Json) {
  const ids = await resolveStudios(sql, args);
  const { from, to } = parsePeriod(args);
  const kinds = enumListArg(args, "kinds", FEEDBACK_KINDS);
  const limit = intArg(args, "limit", 200, 1, 1000);
  const items = (await sql`
    select kind, id, studio_id, created_on, score, mood, topic, status, source, survey_type,
           trainer_id, client_id, text, resolution
      from mcp.feedback_items(${pgArray(ids)}::uuid[], ${from}::date, ${to}::date, ${pgArray(kinds)}::text[], ${limit})`) as FeedbackItem[];
  // Второй проход в сервере — на случай, если шаблон базы что-то пропустил.
  for (const it of items) {
    it.text = scrubText(it.text);
    it.resolution = scrubText(it.resolution);
  }
  const summary = await one(sql`
    with n as (select * from mcp.nps where studio_id = any (${pgArray(ids)}::uuid[])
                and created_on between ${from}::date and ${to}::date)
    select jsonb_build_object(
      'nps', (select jsonb_build_object('answers', count(*),
          'score', case when count(*) > 0 then round(100.0 * (count(*) filter (where score >= 9)
                   - count(*) filter (where score <= 6)) / count(*), 1) end,
          'promoters', count(*) filter (where score >= 9), 'passives', count(*) filter (where score between 7 and 8),
          'detractors', count(*) filter (where score <= 6), 'avg', round(avg(score), 2)) from n),
      'nps_by_survey', (select coalesce(jsonb_object_agg(coalesce(survey_type, 'manual'), jsonb_build_object(
          'answers', k, 'score', round(100.0 * (pr - de) / k, 1))), '{}')
          from (select survey_type, count(*) k, count(*) filter (where score >= 9) pr,
                       count(*) filter (where score <= 6) de from n group by 1) q),
      'nps_by_studio', (select coalesce(jsonb_agg(jsonb_build_object('studio_id', s.id, 'studio', s.name,
          'answers', q.k, 'score', round(100.0 * (q.pr - q.de) / q.k, 1))), '[]')
          from (select studio_id, count(*) k, count(*) filter (where score >= 9) pr,
                       count(*) filter (where score <= 6) de from n group by 1) q
          join mcp.studios s on s.id = q.studio_id)
    ) as j`);
  const count = (pick: (i: FeedbackItem) => string | null, kind: string) => {
    const out: Record<string, number> = {};
    for (const i of items) {
      if (i.kind !== kind) continue;
      const k = pick(i) ?? "none";
      out[k] = (out[k] ?? 0) + 1;
    }
    return out;
  };
  const ratings = new Map<string, { n: number; sum: number }>();
  for (const i of items) {
    if (i.kind !== "trainer_rating" || !i.trainer_id || i.score == null) continue;
    const r = ratings.get(i.trainer_id) ?? { n: 0, sum: 0 };
    r.n++;
    r.sum += i.score;
    ratings.set(i.trainer_id, r);
  }
  return {
    period: { from, to },
    studio_ids: ids,
    note: "Тексты обезличены: имена — [имя], контакты — [телефон] / [почта] / [ссылка] / [ник]. Списки — не больше limit последних записей (truncated).",
    ...(summary as Json),
    feedback_by_topic: count((i) => i.topic, "feedback"),
    feedback_by_mood: count((i) => i.mood, "feedback"),
    feedback_by_status: count((i) => i.status, "feedback"),
    trainer_comments_by_status: count((i) => i.status, "trainer_comment"),
    trainer_ratings: [...ratings.entries()].map(([trainer_id, r]) => ({
      trainer_id,
      ratings: r.n,
      avg: Math.round((r.sum / r.n) * 100) / 100,
    })),
    truncated: items.length >= limit,
    items,
  };
}

// --- 7. Справочники ---------------------------------------------------------

const CATALOG_SECTIONS = ["studios", "workouts", "membership_types", "staff"] as const;

async function catalog(sql: SQL, args: Json) {
  const ids = await resolveStudios(sql, args);
  const sections = enumListArg(args, "sections", CATALOG_SECTIONS) ?? [...CATALOG_SECTIONS];
  const byDate = args.date_from != null || args.date_to != null;
  const { from, to } = byDate ? parsePeriod(args, 3650) : { from: "1900-01-01", to: "2999-12-31" };
  const activeOnly = args.active_only === true;
  const out: Json = {
    note: "Каталог тренировок и абонементов общий для всех пакетных клубов: studio_id — клуб, где позицию завели. date_from / date_to фильтруют по дате создания.",
  };
  if (sections.includes("studios"))
    out.studios = await one(sql`
      select coalesce(jsonb_agg(to_jsonb(s) order by s.name), '[]') as j from mcp.studios s
       where s.id = any (${pgArray(ids)}::uuid[])`);
  if (sections.includes("workouts"))
    out.workouts = await one(sql`
      select coalesce(jsonb_agg(to_jsonb(w) order by w.name), '[]') as j from mcp.workouts w
       where mcp.local_date(w.created_at) between ${from}::date and ${to}::date`);
  if (sections.includes("membership_types"))
    out.membership_types = await one(sql`
      select coalesce(jsonb_agg(to_jsonb(m) order by m.sort_order nulls last, m.name), '[]') as j
        from mcp.membership_types m
       where mcp.local_date(m.created_at) between ${from}::date and ${to}::date
         and (not ${activeOnly}::boolean or m.is_active)`);
  if (sections.includes("staff"))
    out.staff = await one(sql`
      select coalesce(jsonb_agg(to_jsonb(t) order by t.full_name), '[]') as j from mcp.staff t
       where t.studio_ids && ${pgArray(ids)}::uuid[] or cardinality(t.studio_ids) = 0`);
  return out;
}

// --- 8. Аналитика (блоки дашборда) ------------------------------------------

const ANALYTICS_SECTIONS = ["sales", "clients", "classes", "marketing"] as const;

async function analytics(sql: SQL, args: Json) {
  const ids = await resolveStudios(sql, args);
  const period = parsePeriod(args);
  const sections = enumListArg(args, "sections", ANALYTICS_SECTIONS) ?? [...ANALYTICS_SECTIONS];
  const compare = args.compare_previous === true;
  const days = daysBetween(period.from, period.to) + 1;
  const prev = { from: addDays(period.from, -days), to: addDays(period.from, -1) };
  const run = async (section: string, p: Period) => {
    if (section === "sales") return one(sql`select mcp.analytics_sales(${pgArray(ids)}::uuid[], ${p.from}::date, ${p.to}::date) as j`);
    if (section === "clients") return one(sql`select mcp.analytics_clients(${pgArray(ids)}::uuid[], ${p.from}::date, ${p.to}::date) as j`);
    if (section === "classes") return one(sql`select mcp.analytics_classes(${pgArray(ids)}::uuid[], ${p.from}::date, ${p.to}::date) as j`);
    return one(sql`select mcp.analytics_marketing(${pgArray(ids)}::uuid[], ${p.from}::date, ${p.to}::date) as j`);
  };
  const out: Json = {
    period,
    studio_ids: ids,
    note: "Показатели — как в блоках дашборда админки «Продажи», «Клиенты», «Занятия», «Маркетинг» (определения — в описании инструмента). Суммы — в лари (₾), доли — в процентах.",
  };
  for (const s of sections) {
    out[s] = await run(s, period);
    if (compare) out[`${s}_previous_period`] = await run(s, prev);
  }
  return out;
}

// --- список -----------------------------------------------------------------

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

// --- 9. Смены администраторов ----------------------------------------------

const SHIFT_VIEWS = ["summary", "shifts"] as const;

async function adminShifts(sql: SQL, args: Json) {
  const ids = await resolveStudios(sql, args);
  const { from, to } = parsePeriod(args);
  const view = enumArg(args, "view", SHIFT_VIEWS, "summary");
  const staff = args.staff_ids;
  if (staff != null && (!Array.isArray(staff) || staff.some((x) => typeof x !== "string" || !UUID.test(x))))
    throw new ToolInputError("staff_ids — список id сотрудников (uuid); сотрудники — инструмент catalog, раздел staff");
  const staffIds = staff && (staff as string[]).length ? (staff as string[]).map((x) => x.toLowerCase()) : null;
  const limit = intArg(args, "limit", 500, 1, 2000);
  const offset = intArg(args, "offset", 0, 0, 1_000_000);
  // Смена × день: продажи этого сотрудника (продавец) в клубе смены и
  // выручка клуба в тот же день — продажи абонементов (сумма продажи),
  // внесённые платежи по абонементам, прочие продажи.
  const data = await one(sql`
    with sh as (
      select * from mcp.admin_shifts
       where studio_id = any (${pgArray(ids)}::uuid[])
         and shift_date between ${from}::date and ${to}::date
         and (${pgArray(staffIds)}::uuid[] is null or staff_id = any (${pgArray(staffIds)}::uuid[]))),
    d as (
      select sh.*,
             (select count(*) from mcp.sales x where x.studio_id = sh.studio_id and x.sold_at = sh.shift_date
                 and x.seller_id = sh.staff_id) own_sales,
             (select coalesce(sum(total_amount), 0) from mcp.sales x where x.studio_id = sh.studio_id
                 and x.sold_at = sh.shift_date and x.seller_id = sh.staff_id) own_sales_amount,
             (select coalesce(sum(amount), 0) from mcp.sale_payments x where x.studio_id = sh.studio_id
                 and x.paid and not x.written_off and x.paid_on = sh.shift_date and x.seller_id = sh.staff_id) own_payments_amount,
             (select coalesce(sum(total_amount), 0) from mcp.other_sales x where x.studio_id = sh.studio_id
                 and x.sold_at = sh.shift_date and x.seller_id = sh.staff_id) own_other_sales_amount,
             (select count(*) from mcp.sales x where x.studio_id = sh.studio_id and x.sold_at = sh.shift_date) studio_sales,
             (select coalesce(sum(total_amount), 0) from mcp.sales x where x.studio_id = sh.studio_id
                 and x.sold_at = sh.shift_date) studio_sales_amount,
             (select coalesce(sum(amount), 0) from mcp.sale_payments x where x.studio_id = sh.studio_id
                 and x.paid and not x.written_off and x.paid_on = sh.shift_date) studio_payments_amount,
             (select coalesce(sum(total_amount), 0) from mcp.other_sales x where x.studio_id = sh.studio_id
                 and x.sold_at = sh.shift_date) studio_other_sales_amount,
             (select coalesce(jsonb_agg(o.staff_name order by o.staff_name), '[]') from sh o
               where o.studio_id = sh.studio_id and o.shift_date = sh.shift_date and o.staff_id <> sh.staff_id) also_on_shift
        from sh)
    select jsonb_build_object(
      'totals', (select jsonb_build_object('shifts', count(*), 'staff', count(distinct staff_id),
                   'days', count(distinct (studio_id, shift_date))) from d),
      'by_staff', (select coalesce(jsonb_agg(to_jsonb(q) order by q.studio_name, q.staff_name), '[]') from (
          select staff_id, staff_name, staff_role, studio_id, studio_name,
                 count(*) shifts, min(shift_date) first_shift, max(shift_date) last_shift,
                 jsonb_agg(shift_date order by shift_date) dates,
                 sum(own_sales) own_sales, sum(own_sales_amount) own_sales_amount,
                 sum(own_payments_amount) own_payments_amount, sum(own_other_sales_amount) own_other_sales_amount,
                 sum(studio_sales) studio_sales_on_shift_days, sum(studio_sales_amount) studio_sales_amount_on_shift_days,
                 sum(studio_payments_amount) studio_payments_amount_on_shift_days,
                 sum(studio_other_sales_amount) studio_other_sales_amount_on_shift_days,
                 round(sum(studio_sales_amount) / count(*), 2) studio_sales_amount_per_shift,
                 round(sum(studio_payments_amount) / count(*), 2) studio_payments_amount_per_shift
            from d group by staff_id, staff_name, staff_role, studio_id, studio_name) q),
      'shifts', case when ${view} = 'shifts' then (
          select jsonb_build_object('total', (select count(*) from d),
            'rows', coalesce(jsonb_agg(to_jsonb(t)), '[]')) from (
            select shift_date, studio_id, studio_name, staff_id, staff_name, staff_role, also_on_shift,
                   own_sales, own_sales_amount, own_payments_amount, own_other_sales_amount,
                   studio_sales, studio_sales_amount, studio_payments_amount, studio_other_sales_amount
              from d order by shift_date, studio_name, staff_name limit ${limit} offset ${offset}) t) end
    ) as j`);
  return {
    period: { from, to },
    studio_ids: ids,
    view,
    note:
      "График смен администраторов (раздел «Сотрудники» → смены). Смена — рабочий день в клубе, времени начала и конца в графике нет. " +
      "own_* — продажи, где сотрудник указан продавцом: own_sales / own_sales_amount — проданные абонементы (сумма продажи) в день смены, own_payments_amount — внесённые в этот день платежи по его продажам (с рассрочкой), own_other_sales_amount — прочие продажи. " +
      "studio_* — то же по всему клубу в этот день, кто бы ни продал. Если в день смены в клубе несколько администраторов — они в also_on_shift, выручка клуба у каждого своя (не делится).",
    ...(data as Json),
  };
}

export const TOOLS: (ToolDef & { annotations: Json })[] = [
  {
    name: "membership_sales",
    title: "Продажи абонементов",
    description:
      "Раздел «Абонементы» (продажи абонементов) клубов Base40 / Lady Stretch: проданные абонементы и платежи. " +
      "view=summary — итоги за период (продано: число, выручка, скидки, оплачено, долг, возвраты; по абонементам, типу продажи new/trial/upsell/renewal, каналу, состоянию оплаты, клубам; " +
      "поступившие платежи по способам оплаты; долг: к оплате в периоде, просрочено, всего). " +
      "view=sales — продажи периода строками; view=payments — внесённые платежи периода (по дате внесения); view=debts — невнесённые платежи со сроком в периоде. " +
      "Клиент — только client_id. Суммы в лари.",
    inputSchema: schema({ view: { type: "string", enum: SALES_VIEWS, description: "summary (по умолчанию) | sales | payments | debts" }, ...paging }),
    annotations: READ_ONLY,
    run: membershipSales,
  },
  {
    name: "schedule",
    title: "Расписание и наполняемость",
    description:
      "Занятия расписания за период (по умолчанию 7 дней): тренировка, дата и время по Тбилиси, тренеры, вместимость, записано / пришли / не пришли / отменили / лист ожидания, заполняемость (fill_pct — занятые места / вместимость). " +
      "Итоги: заполняемость по записям и по посещениям прошедших занятий, полные занятия, по клубам. kinds — виды занятий (по умолчанию group).",
    inputSchema: schema({
      kinds: { type: "array", items: { type: "string", enum: ENTRY_KINDS }, description: "group | personal | diagnostic | other; по умолчанию [group]" },
      include_cancelled: { type: "boolean", description: "Показывать в строках отменённые клубом занятия" },
      ...paging,
    }),
    annotations: READ_ONLY,
    run: schedule,
  },
  {
    name: "bookings",
    title: "Записи на тренировки",
    description:
      "Записи клиентов на занятия с датой занятия в периоде (журнал записей, включая записи удалённых занятий). " +
      "view=summary — по статусам (booked/waitlist/attended/no_show/cancelled), кто записал (клиент сам / сотрудник), отмены (кем, за сколько минут, поздние < 2 ч), пропуски, пробные посещения, по дням недели, тренировкам, клубам. " +
      "view=rows — записи строками (клиент — только client_id).",
    inputSchema: schema({
      view: { type: "string", enum: ["summary", "rows"] },
      statuses: { type: "array", items: { type: "string", enum: BOOKING_STATUSES } },
      ...paging,
    }),
    annotations: READ_ONLY,
    run: bookings,
  },
  {
    name: "clients_stats",
    title: "Клиенты — агрегаты",
    description:
      "Только агрегаты по клиентам клубов (никаких имён и контактов): новые клиенты периода (по источнику, клубу, месяцу), количество по статусам сейчас (chk — член клуба, bchk — бывший, pchk — потенциальный) и по клубам, " +
      "статусы на начало и конец периода и смены статусов между ними, члены клуба сейчас: в приложении, активны в приложении 30 дней, средний возраст, пол.",
    inputSchema: schema({}),
    annotations: READ_ONLY,
    run: clientsStats,
  },
  {
    name: "cash",
    title: "Касса",
    description:
      "Касса (наличные) клубов: поступления (income) и выдачи (expense) за период по клубам и категориям, баланс на конец периода и текущий баланс. include_operations — ещё и операции строками (без комментариев).",
    inputSchema: schema({ include_operations: { type: "boolean" }, ...paging }),
    annotations: READ_ONLY,
    run: cash,
  },
  {
    name: "feedback",
    title: "Обратная связь",
    description:
      "Обратная связь клиентов за период: обращения из формы (feedback: тема, настроение, статус), ответы NPS-опросов (оценка 0–10, вид опроса, комментарий), комментарии клиентов о тренерах (модерация), оценки тренеров (1–5). " +
      "Итоги: NPS (индекс, промоутеры, критики) по опросам и клубам, обращения по темам / настроению / статусу, средние оценки тренеров. Тексты обезличены: имена и контакты вырезаны.",
    inputSchema: schema({
      kinds: { type: "array", items: { type: "string", enum: FEEDBACK_KINDS }, description: "Какие виды; по умолчанию все" },
      limit: { type: "integer", minimum: 1, maximum: 1000, description: "Записей в списке, по умолчанию 200 (самые новые)" },
    }),
    annotations: READ_ONLY,
    run: feedback,
  },
  {
    name: "admin_shifts",
    title: "Смены администраторов",
    description:
      "График смен администраторов из раздела «Сотрудники» (смена — день в клубе, без времени). По каждому сотруднику и клубу: число смен, даты, " +
      "его продажи в дни смен (абонементы, внесённые платежи, прочие продажи — где он продавец) и выручка всего клуба в дни его смен — чтобы сравнивать администраторов по их рабочим дням. " +
      "view = shifts — ещё и по сменам строками (кто ещё был на смене в тот день). staff_ids — только эти сотрудники (id — catalog, раздел staff).",
    inputSchema: schema({
      view: { type: "string", enum: SHIFT_VIEWS, description: "summary (по умолчанию) — итоги по сотрудникам; shifts — и строки смен" },
      staff_ids: { type: "array", items: { type: "string", format: "uuid" }, description: "Только эти сотрудники" },
      limit: { type: "integer", minimum: 1, maximum: 2000, description: "Строк смен, по умолчанию 500" },
      offset: { type: "integer", minimum: 0 },
    }),
    annotations: READ_ONLY,
    run: adminShifts,
  },
  {
    name: "catalog",
    title: "Справочники",
    description:
      "Справочники: клубы (id, название, город — id нужны для фильтра studio_ids других инструментов), тренировки (название, тип, вместимость по клубам), типы абонементов (номенклатура: вид package/trial/single/personal/carryover, цена, количество, срок, рассрочка, активен ли), сотрудники справочника (имя, роль, клубы, рейтинг). " +
      "date_from / date_to — необязательно, фильтр по дате создания.",
    inputSchema: schema({
      sections: { type: "array", items: { type: "string", enum: CATALOG_SECTIONS } },
      active_only: { type: "boolean", description: "Только активные типы абонементов" },
    }),
    annotations: READ_ONLY,
    run: catalog,
  },
  {
    name: "analytics",
    title: "Аналитика (дашборд)",
    description:
      "Те же показатели, что блоки дашборда админки. sales — «Продажи»: выручка от абонементов (полная стоимость проданных), платежи по абонементам (поступило), прочая выручка, разовые посещения, средние чеки и платёж, выручка по типу покупки (new/renewal — продление: прежний действовал или закончился ≤ 14 дней назад / return / single), способы и предмет оплаты, топ-10 абонементов и менеджеров по платежам. " +
      "clients — «Клиенты»: члены клуба сейчас, средний возраст, посещений на члена клуба за период, средний LTV, возрастные группы, топ-10 клиентов по посещениям и LTV (только client_id). " +
      "classes — «Занятия» (проведённые групповые: начались и не отменены): заполняемость, доходимость, среднее на занятии, посещения, клиенты, персональные, доля отмен, не пришли, отменённые занятия; таблицы по тренерам (с конверсией пробных) и тренировкам, загрузка по дню недели и часу, топ и слабые слоты. " +
      "marketing — «Маркетинг»: новые клиенты и покупатели, конверсии в покупку и пробных, выручка первых покупок, дней до покупки, доля покупок в приложении, члены клуба в приложении, NPS, скидки; путь новых клиентов, источники и цели из анкеты, промокоды, каналы продаж. " +
      "compare_previous — ещё и предыдущий период той же длины.",
    inputSchema: schema({
      sections: { type: "array", items: { type: "string", enum: ANALYTICS_SECTIONS }, description: "По умолчанию все четыре" },
      compare_previous: { type: "boolean" },
    }),
    annotations: READ_ONLY,
    run: analytics,
  },
];
