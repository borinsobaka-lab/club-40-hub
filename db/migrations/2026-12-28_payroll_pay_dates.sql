-- ============================================================================
-- Перенос дня выплаты зарплаты (решение владельца 2026-12-28: на Новый год
-- платим позже обычного).
--
-- День выплаты — граница периодов: период идёт со дня прошлой выплаты по
-- день накануне своей. Перенесли выплату с 26 на 29 декабря — период стал
-- 11–28 декабря, следующий — 29 декабря – 10 января (выплата 11-го, как по
-- графику). Переносится одна выплата одного формата (классический /
-- прогрессивный), остальные — по обычному графику. Для всех сотрудников
-- формата во всех клубах: и «Зарплаты» админки, и «Выплаты» приложения.
--
--   payroll_pay_dates — переносы: формат × день по графику → новый день.
--     Нет строки — по графику. Читают сотрудники с разделом «Сотрудники»,
--     пишет только RPC.
--   Выплаты пронумерованы подряд (месяц × 2 + половина):
--     payroll_planned_pay_day(format, idx) — день по графику,
--     payroll_pay_day(format, idx) — с учётом переноса.
--   payroll_set_pay_date(format, planned, pay_on) — перенести; день по
--     графику — вернуть. Новый день — строго между соседними выплатами.
--     Если за один из двух меняющихся периодов уже есть отметки
--     «выплачено» — отказ (payroll_period_paid): отметка хранит границы
--     периода и сумму за него.
--   payroll_payouts_period_guard — отметка «выплачено» из админки только за
--     период с действующими границами (страница, открытая до переноса, не
--     отметит старый — payroll_period_changed).
--   trainer_payout_period (актуальное определение — здесь) — период с учётом
--     переносов + planned_on (день выплаты по графику);
--   staff_payouts_for (актуальное определение — здесь): прежний ответ +
--     planned_on — приложение показывает, что выплата перенесена.
--
-- То же правило в админке — periodRange / payDate в lib/payroll.ts.
-- Идемпотентно. Выполняет мигратор при старте админки (db/migrate.ts).
-- ============================================================================

create table if not exists public.payroll_pay_dates (
  format text not null check (format in ('classic', 'progressive')),
  planned_on date not null,
  pay_on date not null,
  changed_by uuid references auth.users(id) on delete set null,
  changed_by_name text,
  changed_at timestamptz not null default now(),
  primary key (format, planned_on),
  check (pay_on <> planned_on)
);

comment on table public.payroll_pay_dates is
  'Перенесённые дни выплаты зарплаты: формат × день по графику → новый день (2026-12-28_payroll_pay_dates.sql).';

alter table public.payroll_pay_dates enable row level security;
revoke all on public.payroll_pay_dates from public, anon, authenticated;
grant select on public.payroll_pay_dates to authenticated;
grant all on public.payroll_pay_dates to service_role;

drop policy if exists "payroll_pay_dates staff read" on public.payroll_pay_dates;
create policy "payroll_pay_dates staff read" on public.payroll_pay_dates
  for select to authenticated
  using ((select public.has_admin_section(auth.uid(), 'staff')));

-- Выплаты по номеру --------------------------------------------------------------

-- idx = (год × 12 + месяц − 1) × 2 + половина. Классическая: 20-е и 1-е
-- следующего месяца; прогрессивная: 11-е и 26-е.
create or replace function public.payroll_planned_pay_day(p_format text, p_idx integer)
returns date
language sql
immutable
set search_path = public
as $$
  select case
           when p_format = 'progressive' then m.d + case when p_idx % 2 = 0 then 10 else 25 end
           when p_idx % 2 = 0 then m.d + 19
           else (m.d + interval '1 month')::date
         end
    from (select make_date(p_idx / 24, (p_idx / 2) % 12 + 1, 1) as d) m
$$;

create or replace function public.payroll_pay_day(p_format text, p_idx integer)
returns date
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select d.pay_on from public.payroll_pay_dates d
      where d.format = p_format
        and d.planned_on = public.payroll_planned_pay_day(p_format, p_idx)),
    public.payroll_planned_pay_day(p_format, p_idx))
$$;

revoke all on function public.payroll_planned_pay_day(text, integer) from public, anon, authenticated;
grant execute on function public.payroll_planned_pay_day(text, integer) to service_role;
revoke all on function public.payroll_pay_day(text, integer) from public, anon, authenticated;
grant execute on function public.payroll_pay_day(text, integer) to service_role;

-- Перенести выплату ---------------------------------------------------------------

create or replace function public.payroll_set_pay_date(p_format text, p_planned date, p_pay_on date)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_base integer;
  v_idx integer;
  v_old date;
  v_prev date;
  v_next date;
  v_names text[];
begin
  if not public.has_admin_section(auth.uid(), 'staff') then
    raise exception 'Нет доступа к разделу «Сотрудники»' using errcode = '42501';
  end if;
  if p_format is null or p_format not in ('classic', 'progressive')
     or p_planned is null or p_pay_on is null then
    raise exception 'Не указана выплата' using errcode = '22023';
  end if;

  -- С отметками «выплачено» (payroll_payouts_period_guard) — по очереди.
  perform pg_advisory_xact_lock(hashtext('payroll_pay_dates'));

  v_base := (extract(year from p_planned)::integer * 12 + extract(month from p_planned)::integer - 1) * 2;
  select i into v_idx from generate_series(v_base - 1, v_base + 1) i
   where public.payroll_planned_pay_day(p_format, i) = p_planned;
  if v_idx is null then
    raise exception 'По графику в этот день выплаты нет' using errcode = '22023';
  end if;

  v_old := public.payroll_pay_day(p_format, v_idx);
  if p_pay_on = v_old then
    return;
  end if;
  v_prev := public.payroll_pay_day(p_format, v_idx - 1);
  v_next := public.payroll_pay_day(p_format, v_idx + 1);
  if p_pay_on <= v_prev or p_pay_on >= v_next then
    raise exception 'День выплаты — с % по %: между соседними выплатами',
      to_char(v_prev + 1, 'DD.MM.YYYY'), to_char(v_next - 1, 'DD.MM.YYYY')
      using errcode = '22023';
  end if;

  select array_agg(distinct t.full_name order by t.full_name) into v_names
    from public.payroll_payouts p
    join public.trainers t on t.id = p.trainer_id
   where (p.period_start = v_prev and p.period_end = v_old - 1)
      or (p.period_start = v_old and p.period_end = v_next - 1);
  if v_names is not null then
    raise exception 'Выплата за этот или следующий период уже отмечена: %. Отмените отметку и перенесите день снова.',
      array_to_string(v_names[1:5], ', ')
      || case when cardinality(v_names) > 5 then format(' и ещё %s', cardinality(v_names) - 5) else '' end
      using errcode = 'P0001', hint = 'payroll_period_paid';
  end if;

  if p_pay_on = p_planned then
    delete from public.payroll_pay_dates where format = p_format and planned_on = p_planned;
  else
    insert into public.payroll_pay_dates (format, planned_on, pay_on, changed_by, changed_by_name)
    values (p_format, p_planned, p_pay_on, auth.uid(), public.payroll_actor_name())
    on conflict (format, planned_on) do update
      set pay_on = excluded.pay_on, changed_by = excluded.changed_by,
          changed_by_name = excluded.changed_by_name, changed_at = now();
  end if;
end;
$$;

revoke all on function public.payroll_set_pay_date(text, date, date) from public, anon;
grant execute on function public.payroll_set_pay_date(text, date, date) to authenticated, service_role;

-- Отметка «выплачено» — только за действующий период --------------------------------

create or replace function public.payroll_payouts_period_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_base integer := (extract(year from new.period_end)::integer * 12
                     + extract(month from new.period_end)::integer - 1) * 2;
begin
  -- Сервер и миграции (без вошедшего пользователя) — как есть.
  if auth.uid() is null then
    return new;
  end if;
  perform pg_advisory_xact_lock_shared(hashtext('payroll_pay_dates'));
  if not exists (
    select 1
      from unnest(array['classic', 'progressive']) f
      cross join generate_series(v_base - 3, v_base + 4) i
     where public.payroll_pay_day(f, i) = new.period_end + 1
       and public.payroll_pay_day(f, i - 1) = new.period_start
  ) then
    raise exception 'День выплаты перенесли — период изменился. Обновите страницу.'
      using errcode = 'P0001', hint = 'payroll_period_changed';
  end if;
  return new;
end;
$$;

drop trigger if exists payroll_payouts_period_guard_bi on public.payroll_payouts;
create trigger payroll_payouts_period_guard_bi
  before insert on public.payroll_payouts
  for each row execute function public.payroll_payouts_period_guard();

-- Период выплаты для приложения ------------------------------------------------------

drop function if exists public.trainer_payout_period(text, integer);
create function public.trainer_payout_period(p_format text, p_shift integer default 0)
returns table (period_from date, period_to date, pay_on date, planned_on date)
language plpgsql
stable
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Tbilisi')::date;
  v_format text := case when p_format = 'progressive' then 'progressive' else 'classic' end;
  v_idx integer := (extract(year from v_today)::integer * 12 + extract(month from v_today)::integer - 1) * 2 - 2;
begin
  -- Текущий — первый, чья выплата позже сегодняшнего дня.
  while public.payroll_pay_day(v_format, v_idx) <= v_today loop
    v_idx := v_idx + 1;
  end loop;
  v_idx := v_idx + coalesce(p_shift, 0);

  return query select public.payroll_pay_day(v_format, v_idx - 1),
                      public.payroll_pay_day(v_format, v_idx) - 1,
                      public.payroll_pay_day(v_format, v_idx),
                      public.payroll_planned_pay_day(v_format, v_idx);
end;
$$;

revoke all on function public.trainer_payout_period(text, integer) from public, anon, authenticated;
grant execute on function public.trainer_payout_period(text, integer) to service_role;

-- «Выплаты» сотрудника: прежнее тело (2026-11-26_zzz_admin_app_payouts.sql) + planned_on.
create or replace function public.staff_payouts_for(p_trainer uuid, p_shift integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_trainer uuid := p_trainer;
  v_shift integer := least(greatest(coalesce(p_shift, 0), -24), 0);
  v_format text;
  v_from date;
  v_to date;
  v_pay date;
  v_planned date;
  v_lessons jsonb;
  v_lessons_total numeric;
  v_lessons_count integer;
  v_shifts numeric;
  v_sales numeric;
  v_trial numeric;
  v_trial_count integer;
  v_adjustments jsonb;
  v_adjust_total numeric;
  v_upcoming integer;
  v_paid jsonb;
  v_sales_bonus numeric;
  v_extras jsonb;
  v_percent numeric;
begin
  if v_trainer is null then
    return null;
  end if;

  v_format := public.payroll_pay_format(v_trainer);
  select coalesce(r.sales_percent, 5) into v_percent
    from public.trainer_pay_rates r where r.trainer_id = v_trainer;
  v_percent := coalesce(v_percent, 5);

  select p.period_from, p.period_to, p.pay_on, p.planned_on into v_from, v_to, v_pay, v_planned
    from public.trainer_payout_period(v_format, v_shift) p;

  select coalesce(jsonb_agg(jsonb_build_object(
           'entry_id', l.entry_id,
           'starts_at', l.starts_at,
           'ends_at', l.ends_at,
           'kind', l.kind,
           'title', l.title,
           'studio_id', l.studio_id,
           'workout', case when w.id is null then null else jsonb_build_object(
             'id', w.id, 'name', w.name, 'color', w.color, 'translations', w.translations) end,
           'people', l.people,
           'unmarked', (select count(*)::integer from public.schedule_bookings b
                         where b.entry_id = l.entry_id and b.status = 'booked'),
           'amount', l.amount
         ) order by l.starts_at desc, l.entry_id), '[]'::jsonb),
         coalesce(sum(l.amount), 0), count(*)::integer
    into v_lessons, v_lessons_total, v_lessons_count
    from public.payroll_lesson_rows(v_from, v_to, array[v_trainer]) l
    left join public.workouts w on w.id = l.workout_id;

  select coalesce(sum(x.amount) filter (where x.kind = 'shift'), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'sale'), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'trial_bonus'), 0),
         coalesce(sum(x.units) filter (where x.kind = 'trial_bonus'), 0)::integer
    into v_shifts, v_sales, v_trial, v_trial_count
    from public.payroll_lines_for(v_from, v_to, array[v_trainer]) x;
  -- Процент сотрудника от поступивших платежей (по умолчанию 5 %) — как в
  -- «Зарплатах» админки.
  v_sales_bonus := round(v_sales * v_percent / 100, 2);

  -- То же по дням: смены, платежи по продажам (бонус — 5 % от суммы дня),
  -- абонементы после пробного. Занятия дня — в lessons.
  select coalesce(jsonb_agg(jsonb_build_object(
           'date', d.work_date, 'kind', d.kind, 'units', d.units, 'amount', d.amount,
           'bonus', case when d.kind = 'sale' then round(d.amount * v_percent / 100, 2) else d.amount end
         ) order by d.work_date, d.kind), '[]'::jsonb)
    into v_extras
    from (
      select x.work_date, x.kind, sum(x.units)::integer as units, sum(x.amount) as amount
        from public.payroll_lines_for(v_from, v_to, array[v_trainer]) x
       where x.kind in ('shift', 'sale', 'trial_bonus')
       group by x.work_date, x.kind
    ) d;

  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', a.kind, 'amount', a.amount, 'reason', a.reason, 'adjusted_on', a.adjusted_on
         ) order by a.adjusted_on, a.created_at), '[]'::jsonb),
         coalesce(sum(case when a.kind = 'deduction' then -a.amount else a.amount end), 0)
    into v_adjustments, v_adjust_total
    from public.payroll_adjustments a
   where a.trainer_id = v_trainer and a.adjusted_on between v_from and v_to;

  -- Сколько занятий ещё впереди до конца периода (диагностики не оплачиваются).
  select count(*)::integer into v_upcoming
    from public.schedule_entries e
    join public.studios s on s.id = e.studio_id and s.format = 'packages'
    join public.schedule_entry_trainers et on et.entry_id = e.id
   where et.trainer_id = v_trainer
     and e.cancelled_at is null
     and e.kind <> 'diagnostic'
     and coalesce(e.ends_at, e.starts_at) > now()
     and (e.starts_at at time zone 'Asia/Tbilisi')::date between v_from and v_to;

  select jsonb_build_object('amount', p.amount, 'paid_at', p.paid_at) into v_paid
    from public.payroll_payouts p
   where p.trainer_id = v_trainer and p.period_start = v_from and p.period_end = v_to;

  return jsonb_build_object(
    'format', v_format,
    'sales_percent', v_percent,
    'shift', v_shift,
    'period_from', v_from,
    'period_to', v_to,
    'pay_on', v_pay,
    'planned_on', v_planned,
    'today', (now() at time zone 'Asia/Tbilisi')::date,
    'lessons', v_lessons,
    'lessons_count', v_lessons_count,
    'lessons_total', v_lessons_total,
    'shifts_total', v_shifts,
    'sales_total', v_sales,
    'sales_bonus', v_sales_bonus,
    'trial_bonus', v_trial,
    'trial_count', v_trial_count,
    'adjustments', v_adjustments,
    'extras', v_extras,
    'adjustments_total', v_adjust_total,
    'total', v_lessons_total + v_shifts + v_sales_bonus + v_trial + v_adjust_total,
    'upcoming_count', v_upcoming,
    'paid', v_paid
  );
end;
$$;

revoke all on function public.staff_payouts_for(uuid, integer) from public, anon, authenticated;
grant execute on function public.staff_payouts_for(uuid, integer) to service_role;

notify pgrst, 'reload schema';
