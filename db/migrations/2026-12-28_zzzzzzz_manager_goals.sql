-- «Руководитель клуба» в «Дашборде»: цели, задачи и премия руководителя по
-- месяцам (решение владельца 2026-12-28).
--
-- 1. Месяц manager_months: оклад, кому премия, статус draft → approved →
--    closed. preliminary — «предварительный расчёт», trial — считаем, но не
--    платим. Суммы и цели вносят в портале: в миграции их нет и быть не
--    должно (репозиторий публичный).
-- 2. Цели manager_goals: показатель портала (metric) или ручной факт; план,
--    направление, премия, дополнительное условие с ручной отметкой.
-- 3. Задачи manager_tasks: кто, срок, статус, результат, премия (обычно 0).
-- 4. Доступ — сетевые права: manager.edit (руководитель: видит, ведёт
--    черновик, факты и задачи) и manager.admin (владелец: утверждает и
--    закрывает месяц, меняет утверждённые планы и суммы). Граница — RLS и
--    триггеры manager_guard_*.
-- 5. Закрытие — RPC manager_month_close: факты и суммы сохраняются снимком,
--    премия уходит надбавкой в payroll_adjustments (один раз на месяц).
-- 6. Журнал manager_log пишут триггеры.

insert into public.access_permissions (key, block, label, hint, scope, levels, target, sort_order) values
  ('manager.edit', 'sections', 'Руководитель клуба: ведёт цели',
   'Раздел «Руководитель клуба» дашборда: цели и премия, черновик месяца, факты и задачи. Утверждённые планы и суммы не меняет.',
   'network', '{on}', null, 170),
  ('manager.admin', 'sections', 'Руководитель клуба: утверждает',
   'Утверждает и закрывает месяц, меняет планы, премии и оклад, отправляет премию в зарплату.',
   'network', '{on}', null, 171)
on conflict (key) do update
  set block = excluded.block, label = excluded.label, hint = excluded.hint, scope = excluded.scope,
      levels = excluded.levels, target = excluded.target, sort_order = excluded.sort_order;

-- 2 — утверждает, 1 — ведёт, 0 — раздела нет. Вне модели прав — владелец клуба.
create or replace function public.manager_level()
returns int language sql stable security definer set search_path = public as $$
  select case
    when auth.uid() is null then 0
    when public.access_is_managed(auth.uid()) then
      case
        when public.access_has_right(auth.uid(), 'manager.admin') then 2
        when public.access_has_right(auth.uid(), 'manager.edit') then 1
        else 0
      end
    when exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'owner') then 2
    else 0
  end
$$;

create table if not exists public.manager_months (
  -- Первое число месяца.
  month date primary key check (month = date_trunc('month', month)::date),
  status text not null default 'draft' check (status in ('draft', 'approved', 'closed')),
  base_salary numeric(10,2) not null default 0 check (base_salary >= 0),
  -- Кому премия — сотрудник справочника (надбавка в «Зарплатах»).
  payee_id uuid references public.trainers(id) on delete set null,
  preliminary boolean not null default false,
  trial boolean not null default false,
  note text,
  closed_at timestamptz,
  closed_by_name text,
  closed_bonus numeric(10,2),
  adjustment_id uuid references public.payroll_adjustments(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.manager_goals (
  id uuid primary key default gen_random_uuid(),
  month date not null references public.manager_months(month) on delete cascade,
  title text not null check (btrim(title) <> ''),
  details text,
  owners text,
  -- Показатель портала (lib/manager/logic.ts, METRICS); null — факт вручную.
  metric text,
  studio_id uuid references public.studios(id) on delete set null,
  direction text not null default 'gte' check (direction in ('gte', 'lte')),
  unit text not null default 'num' check (unit in ('num', 'pct', 'gel')),
  target numeric(12,2) not null,
  bonus numeric(10,2) not null default 0 check (bonus >= 0),
  -- Дополнительное условие («нет продаж дешевле прайса») — отмечают вручную.
  condition text,
  condition_met boolean not null default false,
  -- Число, которого нет в портале (заявки месяца), — знаменатель показателя.
  input_value numeric(12,2),
  -- Факт вручную; у показателя портала — поправка с обязательным пояснением.
  manual_value numeric(12,2),
  manual_note text,
  hidden boolean not null default false,
  sort_order int not null default 0,
  closed_value numeric(12,2),
  closed_done boolean,
  check (metric is null or manual_value is null or btrim(coalesce(manual_note, '')) <> '')
);
create index if not exists manager_goals_month_idx on public.manager_goals(month, sort_order);

create table if not exists public.manager_tasks (
  id uuid primary key default gen_random_uuid(),
  month date not null references public.manager_months(month) on delete cascade,
  title text not null check (btrim(title) <> ''),
  details text,
  owners text,
  due_on date,
  status text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  result text,
  goal_id uuid references public.manager_goals(id) on delete set null,
  bonus numeric(10,2) not null default 0 check (bonus >= 0),
  sort_order int not null default 0,
  done_at timestamptz
);
create index if not exists manager_tasks_month_idx on public.manager_tasks(month, sort_order);
create index if not exists manager_tasks_goal_idx on public.manager_tasks(goal_id);

create table if not exists public.manager_log (
  id bigint generated always as identity primary key,
  month date not null,
  entity text not null check (entity in ('month', 'goal', 'task')),
  title text,
  action text not null check (action in ('insert', 'update', 'delete')),
  -- {поле: [было, стало]}
  changes jsonb not null default '{}',
  by_id uuid,
  by_name text,
  at timestamptz not null default now()
);
create index if not exists manager_log_month_idx on public.manager_log(month, id desc);

-- Правила правки ---------------------------------------------------------------------
-- RPC закрытия и открытия снимают защиту на свою транзакцию.
create or replace function public.manager_guard_month()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if current_setting('manager.rpc', true) = 'on' or auth.uid() is null then return coalesce(new, old); end if;
  if public.manager_level() < 2 then
    raise exception 'Месяц настраивает тот, кто утверждает цели';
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
  if tg_op = 'UPDATE' and new.month <> old.month then raise exception 'Перенести в другой месяц нельзя: скопируйте'; end if;
  select status into v_status from public.manager_months where month = coalesce(new.month, old.month);
  -- Месяц удаляют целиком — его строки уходят каскадом.
  if v_status is null then return coalesce(new, old); end if;
  if v_status = 'closed' then raise exception 'Месяц закрыт. Сначала откройте его снова'; end if;
  if v_status = 'approved' and public.manager_level() < 2 then
    if v_goal then
      if tg_op <> 'UPDATE' then raise exception 'Цели утверждены: добавляет и удаляет их тот, кто утверждает'; end if;
      o := to_jsonb(old) - array['input_value', 'manual_value', 'manual_note', 'condition_met', 'sort_order'];
      n := to_jsonb(new) - array['input_value', 'manual_value', 'manual_note', 'condition_met', 'sort_order'];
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
  insert into public.manager_log (month, entity, title, action, changes, by_id, by_name)
  values ((r->>'month')::date, tg_argv[0], r->>'title', lower(tg_op), v_changes, auth.uid(),
          case when auth.uid() is null then null else public.payroll_actor_name() end);
  return null;
end;
$$;

do $$
declare t text;
begin
  execute 'drop trigger if exists manager_months_guard on public.manager_months';
  execute 'create trigger manager_months_guard before insert or update or delete on public.manager_months
           for each row execute function public.manager_guard_month()';
  foreach t in array array['manager_goals', 'manager_tasks'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_guard', t);
    execute format('create trigger %I before insert or update or delete on public.%I
                    for each row execute function public.manager_guard_item()', t || '_guard', t);
  end loop;
  foreach t in array array['month', 'goal', 'task'] loop
    execute format('drop trigger if exists manager_log_au on public.%I', 'manager_' || t || 's');
    execute format('create trigger manager_log_au after insert or update or delete on public.%I
                    for each row execute function public.manager_log_write(%L)', 'manager_' || t || 's', t);
  end loop;
  foreach t in array array['manager_months', 'manager_goals', 'manager_tasks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists "manager" on public.%I', t);
    execute format('create policy "manager" on public.%I for all to authenticated
                    using ((select public.manager_level()) > 0) with check ((select public.manager_level()) > 0)', t);
  end loop;
end;
$$;

alter table public.manager_log enable row level security;
grant select on public.manager_log to authenticated;
grant all on public.manager_log to service_role;
drop policy if exists "manager log" on public.manager_log;
create policy "manager log" on public.manager_log for select to authenticated
  using ((select public.manager_level()) > 0);

-- RPC --------------------------------------------------------------------------------
-- Новый месяц — копия другого: цели (без фактов) и незакрытые задачи со
-- сдвигом срока. Черновик может завести и руководитель.
create or replace function public.manager_month_copy(p_from date, p_to date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_from public.manager_months;
begin
  if public.manager_level() < 1 then raise exception 'Нет доступа'; end if;
  select * into v_from from public.manager_months where month = p_from;
  if not found then raise exception 'Месяца, который копируете, нет'; end if;
  if exists (select 1 from public.manager_months where month = p_to) then
    raise exception 'Этот месяц уже есть';
  end if;
  perform set_config('manager.rpc', 'on', true);
  insert into public.manager_months (month, base_salary, payee_id, preliminary)
  values (p_to, v_from.base_salary, v_from.payee_id, true);
  insert into public.manager_goals (month, title, details, owners, metric, studio_id, direction, unit, target,
                                    bonus, condition, hidden, sort_order)
  select p_to, title, details, owners, metric, studio_id, direction, unit, target, bonus, condition, hidden, sort_order
    from public.manager_goals where month = p_from;
  insert into public.manager_tasks (month, title, details, owners, due_on, status, bonus, sort_order, goal_id)
  select p_to, t.title, t.details, t.owners,
         case when t.due_on is null then null
              else least(p_to + (t.due_on - p_from), (p_to + interval '1 month - 1 day')::date) end,
         t.status, t.bonus, t.sort_order,
         (select g2.id from public.manager_goals g1
            join public.manager_goals g2 on g2.month = p_to and g2.title = g1.title and g2.sort_order = g1.sort_order
           where g1.id = t.goal_id limit 1)
    from public.manager_tasks t where t.month = p_from and t.status <> 'done';
  perform set_config('manager.rpc', '', true);
end;
$$;

-- Закрыть месяц: факты приходят со страницы ({id цели: число}) — те же, что на
-- экране; план, условие и сумму проверяет база.
create or replace function public.manager_month_close(p_month date, p_facts jsonb)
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
  if public.manager_level() < 2 then raise exception 'Месяц закрывает тот, кто утверждает цели'; end if;
  select * into m from public.manager_months where month = p_month for update;
  if not found then raise exception 'Месяца нет'; end if;
  if m.status <> 'approved' then raise exception 'Закрыть можно только утверждённый месяц'; end if;
  if (m.month + interval '1 month')::date > public.workday_today() then
    raise exception 'Месяц ещё не закончился';
  end if;
  perform set_config('manager.rpc', 'on', true);
  for g in select * from public.manager_goals where month = p_month and not hidden loop
    v_value := coalesce(g.manual_value, (p_facts->>g.id::text)::numeric);
    v_done := v_value is not null
      and (case when g.direction = 'gte' then v_value >= g.target else v_value <= g.target end)
      and (g.condition is null or g.condition_met);
    v_total := v_total + 1;
    if v_done then v_met := v_met + 1; v_bonus := v_bonus + g.bonus; end if;
    update public.manager_goals set closed_value = v_value, closed_done = v_done where id = g.id;
  end loop;
  v_bonus := v_bonus + coalesce((select sum(bonus) from public.manager_tasks
                                  where month = p_month and status = 'done'), 0);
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
   where month = p_month;
  perform set_config('manager.rpc', '', true);
  return v_bonus;
end;
$$;

-- Открыть снова: надбавка убирается, если её период ещё не выплачен.
create or replace function public.manager_month_reopen(p_month date)
returns void language plpgsql security definer set search_path = public as $$
declare
  m public.manager_months;
begin
  if public.manager_level() < 2 then raise exception 'Месяц открывает тот, кто утверждает цели'; end if;
  select * into m from public.manager_months where month = p_month for update;
  if not found or m.status <> 'closed' then raise exception 'Месяц не закрыт'; end if;
  if exists (select 1 from public.payroll_adjustments a
               join public.payroll_payouts p on p.trainer_id = a.trainer_id
                and a.adjusted_on between p.period_start and p.period_end
              where a.id = m.adjustment_id) then
    raise exception 'Премия уже выплачена с зарплатой: месяц открыть нельзя';
  end if;
  perform set_config('manager.rpc', 'on', true);
  update public.manager_goals set closed_value = null, closed_done = null where month = p_month;
  update public.manager_months
     set status = 'approved', closed_at = null, closed_by_name = null, closed_bonus = null, adjustment_id = null
   where month = p_month;
  delete from public.payroll_adjustments where id = m.adjustment_id;
  perform set_config('manager.rpc', '', true);
end;
$$;

revoke all on function public.manager_level(), public.manager_month_copy(date, date),
  public.manager_month_close(date, jsonb), public.manager_month_reopen(date),
  public.manager_guard_month(), public.manager_guard_item(), public.manager_log_write() from public, anon;
grant execute on function public.manager_level(), public.manager_month_copy(date, date),
  public.manager_month_close(date, jsonb), public.manager_month_reopen(date) to authenticated;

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
