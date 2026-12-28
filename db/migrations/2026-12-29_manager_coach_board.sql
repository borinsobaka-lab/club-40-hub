-- «Лиза» в «Дашборде» — цели старшего тренера, журнал посещений занятий и
-- встречи тренеров (решение владельца 2026-12-29). Рядом с «Настей», на тех же
-- таблицах: у месяца, цели, задачи и записи журнала теперь есть раздел board —
-- 'manager' («Настя») или 'coach' («Лиза»).
--
-- 1. Права раздела «Лиза» — coach.edit (ведёт) и coach.admin (утверждает);
--    дашборд для него не нужен: старший тренер видит только свой раздел.
-- 2. manager_boards — чей раздел: сотрудник портала, его имя и аватарка — в
--    боковом меню вместо иконки.
-- 3. Обязательный минимум месяца — min_visits, min_meetings: не сделан —
--    премия за месяц ноль (manager_minimum_met, manager_month_close).
-- 4. coach_visits — посещения занятий с чек-листом, coach_meetings — встречи.
-- Суммы, планы и отзывы о тренерах — только в базе (репозиторий публичный).

insert into public.access_permissions (key, block, label, hint, scope, levels, target, sort_order) values
  ('coach.edit', 'sections', 'Раздел «Лиза»: ведёт',
   'Раздел «Лиза» дашборда: цели и премия старшего тренера, показатели тренеров, журнал посещений, встречи и задачи. Остальной дашборд не открывает. Утверждённые планы и суммы не меняет.',
   'network', '{on}', null, 172),
  ('coach.admin', 'sections', 'Раздел «Лиза»: утверждает',
   'Утверждает и закрывает месяц, меняет планы, премии и оклад старшего тренера, отправляет премию в зарплату.',
   'network', '{on}', null, 173)
on conflict (key) do update
  set block = excluded.block, label = excluded.label, hint = excluded.hint, scope = excluded.scope,
      levels = excluded.levels, target = excluded.target, sort_order = excluded.sort_order;

-- Уровень в разделе: 2 — утверждает, 1 — ведёт, 0 — раздела нет. Вне модели
-- прав — владелец клуба.
create or replace function public.manager_board_level(p_board text)
returns int language sql stable security definer set search_path = public as $$
  select case
    when auth.uid() is null or p_board is null or p_board not in ('manager', 'coach') then 0
    when public.access_is_managed(auth.uid()) then
      case
        when public.access_has_right(auth.uid(), p_board || '.admin') then 2
        when public.access_has_right(auth.uid(), p_board || '.edit') then 1
        else 0
      end
    when exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'owner') then 2
    else 0
  end
$$;

-- Открытые вызывающему разделы — для политик (один раз на запрос).
create or replace function public.manager_open_boards()
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(b), '{}') from unnest(array['manager', 'coach']) b
   where public.manager_board_level(b) > 0
$$;

alter table public.manager_months add column if not exists board text not null default 'manager'
  check (board in ('manager', 'coach'));
alter table public.manager_months
  add column if not exists min_visits int check (min_visits > 0),
  add column if not exists min_meetings int check (min_meetings > 0);
alter table public.manager_goals add column if not exists board text not null default 'manager';
alter table public.manager_tasks add column if not exists board text not null default 'manager';
alter table public.manager_log add column if not exists board text not null default 'manager';

alter table public.manager_goals drop constraint if exists manager_goals_month_fkey;
alter table public.manager_tasks drop constraint if exists manager_tasks_month_fkey;
alter table public.manager_goals drop constraint if exists manager_goals_board_month_fkey;
alter table public.manager_tasks drop constraint if exists manager_tasks_board_month_fkey;
alter table public.manager_months drop constraint if exists manager_months_pkey;
alter table public.manager_months add constraint manager_months_pkey primary key (board, month);
alter table public.manager_goals add constraint manager_goals_board_month_fkey
  foreign key (board, month) references public.manager_months(board, month) on delete cascade;
alter table public.manager_tasks add constraint manager_tasks_board_month_fkey
  foreign key (board, month) references public.manager_months(board, month) on delete cascade;
drop index if exists public.manager_goals_month_idx;
drop index if exists public.manager_tasks_month_idx;
drop index if exists public.manager_log_month_idx;
create index if not exists manager_goals_board_idx on public.manager_goals(board, month, sort_order);
create index if not exists manager_tasks_board_idx on public.manager_tasks(board, month, sort_order);
create index if not exists manager_log_board_idx on public.manager_log(board, month, id desc);

-- Чей раздел ------------------------------------------------------------------------
create table if not exists public.manager_boards (
  board text primary key check (board in ('manager', 'coach')),
  user_id uuid references auth.users(id) on delete set null
);
insert into public.manager_boards (board) values ('manager'), ('coach') on conflict do nothing;

-- Посещения занятий старшим тренером ----------------------------------------------------
create table if not exists public.coach_visits (
  id uuid primary key default gen_random_uuid(),
  visited_on date not null,
  trainer_id uuid references public.trainers(id) on delete set null,
  -- Имя на момент записи: сотрудника могут удалить, история остаётся.
  trainer_name text,
  studio_id uuid references public.studios(id) on delete set null,
  class_title text check (length(class_title) <= 200),
  -- Чек-лист: {пункт: yes | partly | no}; пункты — lib/manager/coach.ts.
  marks jsonb not null default '{}' check (jsonb_typeof(marks) = 'object'),
  good text check (length(good) <= 4000),
  improve text check (length(improve) <= 4000),
  created_by uuid default auth.uid(),
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists coach_visits_day_idx on public.coach_visits(visited_on desc);
create index if not exists coach_visits_trainer_idx on public.coach_visits(trainer_id, visited_on desc);

create table if not exists public.coach_meetings (
  id uuid primary key default gen_random_uuid(),
  held_on date not null,
  topic text not null check (btrim(topic) <> '' and length(topic) <= 200),
  notes text check (length(notes) <= 4000),
  agreements text check (length(agreements) <= 4000),
  created_by uuid default auth.uid(),
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists coach_meetings_day_idx on public.coach_meetings(held_on desc);

create or replace function public.coach_record_biu()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'coach_visits' then
    if new.trainer_id is not null then
      new.trainer_name := (select full_name from public.trainers where id = new.trainer_id);
    elsif tg_op = 'UPDATE' then
      new.trainer_name := coalesce(new.trainer_name, old.trainer_name);
    end if;
  end if;
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_by := auth.uid();
      new.created_by_name := public.payroll_actor_name();
    end if;
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_by_name := old.created_by_name;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

-- Минимум закрытого месяца задним числом не меняется.
create or replace function public.coach_record_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_days date[];
begin
  if auth.uid() is null then return coalesce(new, old); end if;
  if tg_table_name = 'coach_visits' then
    if tg_op = 'UPDATE' and new.visited_on = old.visited_on then return new; end if;
    v_days := array[case when tg_op <> 'INSERT' then old.visited_on end, case when tg_op <> 'DELETE' then new.visited_on end];
  else
    if tg_op = 'UPDATE' and new.held_on = old.held_on then return new; end if;
    v_days := array[case when tg_op <> 'INSERT' then old.held_on end, case when tg_op <> 'DELETE' then new.held_on end];
  end if;
  if exists (select 1 from public.manager_months m
              where m.board = 'coach' and m.status = 'closed'
                and m.month in (select date_trunc('month', d)::date from unnest(v_days) d where d is not null)) then
    raise exception 'Месяц закрыт. Сначала откройте его снова';
  end if;
  if tg_op <> 'DELETE' and v_days[2] > public.workday_today() then
    raise exception 'Дата ещё не наступила';
  end if;
  return coalesce(new, old);
end;
$$;

-- Обязательный минимум месяца сделан (не задан — сделан).
create or replace function public.manager_minimum_met(p_board text, p_month date)
returns boolean language sql stable security definer set search_path = public as $$
  select p_board <> 'coach' or coalesce((
    select (m.min_visits is null or m.min_visits <= (
              select count(*) from public.coach_visits v
               where v.visited_on >= m.month and v.visited_on < (m.month + interval '1 month')::date))
       and (m.min_meetings is null or m.min_meetings <= (
              select count(*) from public.coach_meetings t
               where t.held_on >= m.month and t.held_on < (m.month + interval '1 month')::date))
      from public.manager_months m where m.board = p_board and m.month = p_month), true)
$$;

-- Правила правки, журнал, RPC — с разделом ------------------------------------------------
create or replace function public.manager_guard_month()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if current_setting('manager.rpc', true) = 'on' or auth.uid() is null then return coalesce(new, old); end if;
  if public.manager_board_level(coalesce(new.board, old.board)) < 2 then
    raise exception 'Месяц настраивает тот, кто утверждает цели';
  end if;
  if tg_op = 'UPDATE' and (new.board, new.month) is distinct from (old.board, old.month) then
    raise exception 'Перенести месяц нельзя: скопируйте';
  end if;
  if tg_op = 'DELETE' then
    if old.status = 'closed' then raise exception 'Закрытый месяц удалить нельзя'; end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.status = 'closed' then
    raise exception 'Месяц закрыт. Сначала откройте его снова';
  end if;
  if new.status = 'closed' then raise exception 'Месяц закрывают кнопкой «Закрыть месяц»'; end if;
  new.closed_at := null; new.closed_by_name := null; new.closed_bonus := null; new.adjustment_id := null;
  return new;
end;
$$;

create or replace function public.manager_guard_item()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_status text;
  v_goal boolean := tg_table_name = 'manager_goals';
  o jsonb;
  n jsonb;
begin
  if current_setting('manager.rpc', true) = 'on' or auth.uid() is null then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and (new.board, new.month) is distinct from (old.board, old.month) then raise exception 'Перенести в другой месяц нельзя: скопируйте'; end if;
  select status into v_status from public.manager_months
   where board = coalesce(new.board, old.board) and month = coalesce(new.month, old.month);
  -- Месяц удаляют целиком — его строки уходят каскадом.
  if v_status is null then return coalesce(new, old); end if;
  if v_status = 'closed' then raise exception 'Месяц закрыт. Сначала откройте его снова'; end if;
  if v_status = 'approved' and public.manager_board_level(coalesce(new.board, old.board)) < 2 then
    if v_goal then
      if tg_op <> 'UPDATE' then raise exception 'Цели утверждены: добавляет и удаляет их тот, кто утверждает'; end if;
      o := to_jsonb(old) - array['input_value', 'manual_value', 'manual_note', 'condition_met', 'prev_input', 'prev_value',
                                'sort_order'];
      n := to_jsonb(new) - array['input_value', 'manual_value', 'manual_note', 'condition_met', 'prev_input', 'prev_value',
                                'sort_order'];
      if o <> n then raise exception 'Цели утверждены: план и премию меняет тот, кто утверждает'; end if;
    elsif tg_op = 'DELETE' then
      if old.bonus > 0 then raise exception 'Задачу с премией удаляет тот, кто утверждает'; end if;
    elsif new.bonus <> (case when tg_op = 'UPDATE' then old.bonus else 0 end) then
      raise exception 'Премию за задачу меняет тот, кто утверждает';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if v_goal then
    n := to_jsonb(new);
    if n->>'closed_done' is not null or n->>'closed_value' is not null then
      raise exception 'Итог цели ставит закрытие месяца';
    end if;
  elsif new.status = 'done' then
    if tg_op = 'INSERT' or old.status <> 'done' then new.done_at := now(); end if;
  else
    new.done_at := null;
  end if;
  return new;
end;
$$;

create or replace function public.manager_log_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  n jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  r jsonb := case when tg_op = 'DELETE' then o else n end;
  v_changes jsonb := '{}';
begin
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_object_agg(k, jsonb_build_array(o->k, n->k)), '{}') into v_changes
      from jsonb_object_keys(n) k
     where o->k is distinct from n->k and k not in ('sort_order', 'done_at', 'closed_at', 'closed_by_name', 'adjustment_id');
    if v_changes = '{}' then return null; end if;
  end if;
  insert into public.manager_log (board, month, entity, title, action, changes, by_id, by_name)
  values (r->>'board', (r->>'month')::date, tg_argv[0], r->>'title', lower(tg_op), v_changes, auth.uid(),
          case when auth.uid() is null then null else public.payroll_actor_name() end);
  return null;
end;
$$;

drop function if exists public.manager_month_copy(date, date);
create or replace function public.manager_month_copy(p_from date, p_to date, p_board text default 'manager')
returns void language plpgsql security definer set search_path = public as $$
declare
  v_from public.manager_months;
begin
  if public.manager_board_level(p_board) < 1 then raise exception 'Нет доступа'; end if;
  select * into v_from from public.manager_months where board = p_board and month = p_from;
  if not found then raise exception 'Месяца, который копируете, нет'; end if;
  if exists (select 1 from public.manager_months where board = p_board and month = p_to) then
    raise exception 'Этот месяц уже есть';
  end if;
  perform set_config('manager.rpc', 'on', true);
  insert into public.manager_months (board, month, base_salary, payee_id, min_visits, min_meetings, preliminary)
  values (p_board, p_to, v_from.base_salary, v_from.payee_id, v_from.min_visits, v_from.min_meetings, true);
  insert into public.manager_goals (board, month, title, details, instruction, owners, metric, studio_id, direction, unit, target,
                                    bonus, condition, hidden, sort_order)
  select p_board, p_to, title, details, instruction, owners, metric, studio_id, direction, unit, target, bonus, condition, hidden, sort_order
    from public.manager_goals where board = p_board and month = p_from;
  insert into public.manager_tasks (board, month, title, details, owners, due_on, status, bonus, sort_order, goal_id)
  select p_board, p_to, t.title, t.details, t.owners,
         case when t.due_on is null then null
              else least(p_to + (t.due_on - p_from), (p_to + interval '1 month - 1 day')::date) end,
         t.status, t.bonus, t.sort_order,
         (select g2.id from public.manager_goals g1
            join public.manager_goals g2 on g2.board = p_board and g2.month = p_to and g2.title = g1.title and g2.sort_order = g1.sort_order
           where g1.id = t.goal_id limit 1)
    from public.manager_tasks t where t.board = p_board and t.month = p_from and t.status <> 'done';
  perform set_config('manager.rpc', '', true);
end;
$$;

drop function if exists public.manager_month_close(date, jsonb);
create or replace function public.manager_month_close(p_month date, p_facts jsonb, p_board text default 'manager')
returns numeric language plpgsql security definer set search_path = public as $$
declare
  m public.manager_months;
  g public.manager_goals;
  v_value numeric;
  v_done boolean;
  v_bonus numeric := 0;
  v_met int := 0;
  v_total int := 0;
  v_adj uuid;
begin
  if public.manager_board_level(p_board) < 2 then raise exception 'Месяц закрывает тот, кто утверждает цели'; end if;
  select * into m from public.manager_months where board = p_board and month = p_month for update;
  if not found then raise exception 'Месяца нет'; end if;
  if m.status <> 'approved' then raise exception 'Закрыть можно только утверждённый месяц'; end if;
  if (m.month + interval '1 month')::date > public.workday_today() then
    raise exception 'Месяц ещё не закончился';
  end if;
  perform set_config('manager.rpc', 'on', true);
  for g in select * from public.manager_goals where board = p_board and month = p_month and not hidden loop
    v_value := coalesce(g.manual_value, (p_facts->>g.id::text)::numeric);
    v_done := v_value is not null
      and (case when g.direction = 'gte' then v_value >= g.target else v_value <= g.target end)
      and (g.condition is null or g.condition_met);
    v_total := v_total + 1;
    if v_done then v_met := v_met + 1; v_bonus := v_bonus + g.bonus; end if;
    update public.manager_goals set closed_value = v_value, closed_done = v_done where id = g.id;
  end loop;
  v_bonus := v_bonus + coalesce((select sum(bonus) from public.manager_tasks
                                  where board = p_board and month = p_month and status = 'done'), 0);
  -- Обязательный минимум (посещения занятий, встречи) не сделан — премии нет.
  if not public.manager_minimum_met(p_board, p_month) then v_bonus := 0; end if;
  if not m.trial and v_bonus > 0 then
    if m.payee_id is null then raise exception 'Укажите в месяце, кому начислить премию'; end if;
    insert into public.payroll_adjustments (trainer_id, kind, amount, adjusted_on, reason)
    values (m.payee_id, 'bonus', v_bonus, public.workday_today(),
            format('Премия за %s: %s из %s целей', to_char(p_month, 'MM.YYYY'), v_met, v_total))
    returning id into v_adj;
  end if;
  update public.manager_months
     set status = 'closed', closed_at = now(), closed_by_name = public.payroll_actor_name(),
         closed_bonus = v_bonus, adjustment_id = v_adj, preliminary = false
   where board = p_board and month = p_month;
  perform set_config('manager.rpc', '', true);
  return v_bonus;
end;
$$;

drop function if exists public.manager_month_reopen(date);
create or replace function public.manager_month_reopen(p_month date, p_board text default 'manager')
returns void language plpgsql security definer set search_path = public as $$
declare
  m public.manager_months;
begin
  if public.manager_board_level(p_board) < 2 then raise exception 'Месяц открывает тот, кто утверждает цели'; end if;
  select * into m from public.manager_months where board = p_board and month = p_month for update;
  if not found or m.status <> 'closed' then raise exception 'Месяц не закрыт'; end if;
  if exists (select 1 from public.payroll_adjustments a
               join public.payroll_payouts p on p.trainer_id = a.trainer_id
                and a.adjusted_on between p.period_start and p.period_end
              where a.id = m.adjustment_id) then
    raise exception 'Премия уже выплачена с зарплатой: месяц открыть нельзя';
  end if;
  perform set_config('manager.rpc', 'on', true);
  update public.manager_goals set closed_value = null, closed_done = null where board = p_board and month = p_month;
  update public.manager_months
     set status = 'approved', closed_at = null, closed_by_name = null, closed_bonus = null, adjustment_id = null
   where board = p_board and month = p_month;
  delete from public.payroll_adjustments where id = m.adjustment_id;
  perform set_config('manager.rpc', '', true);
end;
$$;

-- Кого выбрать в «Сотрудник» раздела: действующие люди портала.
create or replace function public.manager_people()
returns table (user_id uuid, full_name text, avatar_url text)
language plpgsql stable security definer set search_path = public as $$
begin
  if greatest(public.manager_board_level('manager'), public.manager_board_level('coach')) < 2 then
    raise exception 'Нет доступа';
  end if;
  return query
  select u.id, coalesce(nullif(btrim(p.full_name), ''), u.email::text), p.avatar_url
    from auth.users u
    join (select public.portal_people_ids() as id) pp on pp.id = u.id
    left join public.profiles p on p.id = u.id
   order by 2;
end;
$$;

-- Политики и права --------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['manager_months', 'manager_goals', 'manager_tasks'] loop
    execute format('drop policy if exists "manager" on public.%I', t);
    execute format('create policy "manager" on public.%I for all to authenticated
                    using (board = any ((select public.manager_open_boards())::text[]))
                    with check (board = any ((select public.manager_open_boards())::text[]))', t);
  end loop;
  foreach t in array array['coach_visits', 'coach_meetings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists "coach" on public.%I', t);
    execute format('create policy "coach" on public.%I for all to authenticated
                    using ((select public.manager_board_level(''coach'')) > 0)
                    with check ((select public.manager_board_level(''coach'')) > 0)', t);
    execute format('drop trigger if exists coach_record_biu on public.%I', t);
    execute format('create trigger coach_record_biu before insert or update on public.%I
                    for each row execute function public.coach_record_biu()', t);
    execute format('drop trigger if exists coach_record_guard on public.%I', t);
    execute format('create trigger coach_record_guard before insert or update or delete on public.%I
                    for each row execute function public.coach_record_guard()', t);
  end loop;
end;
$$;

drop policy if exists "manager log" on public.manager_log;
create policy "manager log" on public.manager_log for select to authenticated
  using (board = any ((select public.manager_open_boards())::text[]));

alter table public.manager_boards enable row level security;
grant select, update on public.manager_boards to authenticated;
grant all on public.manager_boards to service_role;
drop policy if exists "manager boards read" on public.manager_boards;
create policy "manager boards read" on public.manager_boards for select to authenticated
  using (board = any ((select public.manager_open_boards())::text[]));
drop policy if exists "manager boards update" on public.manager_boards;
create policy "manager boards update" on public.manager_boards for update to authenticated
  using (public.manager_board_level(board) = 2) with check (public.manager_board_level(board) = 2);

drop function if exists public.manager_level();

revoke all on function public.manager_board_level(text), public.manager_open_boards(), public.manager_people(),
  public.manager_minimum_met(text, date), public.coach_record_biu(), public.coach_record_guard(),
  public.manager_month_copy(date, date, text), public.manager_month_close(date, jsonb, text),
  public.manager_month_reopen(date, text) from public, anon, authenticated;
grant execute on function public.manager_board_level(text), public.manager_open_boards(), public.manager_people(),
  public.manager_month_copy(date, date, text), public.manager_month_close(date, jsonb, text),
  public.manager_month_reopen(date, text) to authenticated;

-- Новые права — суперадминистраторам (раскрываются при пересчёте).
do $$
declare v_uid uuid;
begin
  for v_uid in select user_id from public.access_user_rights where 'portal.admin' = any (rights) loop
    perform public.access_compile(v_uid);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
