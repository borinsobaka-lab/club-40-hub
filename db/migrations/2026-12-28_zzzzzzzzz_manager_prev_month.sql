-- «Настя» (бывший «Руководитель клуба») в «Дашборде»: прошлый месяц и
-- инструкция у цели (решение владельца 2026-12-28).
--
-- Прошлый месяц страница считает сама: у прошлого месяца есть такая же цель —
-- берётся её факт, нет — показатель портала. Руками — только чего в портале
-- нет: prev_input (число заявок прошлого месяца) и prev_value (само значение);
-- на премию они не влияют, вносит их и руководитель.
-- instruction — где и как смотреть показатель, копируется в новый месяц.

alter table public.manager_goals
  add column if not exists instruction text,
  add column if not exists prev_input numeric(12,2),
  add column if not exists prev_value numeric(12,2);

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
  insert into public.manager_goals (month, title, details, instruction, owners, metric, studio_id, direction, unit, target,
                                    bonus, condition, hidden, sort_order)
  select p_to, title, details, instruction, owners, metric, studio_id, direction, unit, target, bonus, condition, hidden, sort_order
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

update public.access_permissions
   set label = 'Раздел «Настя»: ведёт цели',
       hint = 'Раздел «Настя» дашборда: цели и премия руководителя, черновик месяца, факты и задачи. Утверждённые планы и суммы не меняет.'
 where key = 'manager.edit';
update public.access_permissions set label = 'Раздел «Настя»: утверждает' where key = 'manager.admin';

notify pgrst, 'reload schema';
