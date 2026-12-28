-- Массаж: сеанс состоялся, сколько внёс клиент, пробные, вход массажиста
-- (решение владельца 2026-12-28; устройство — MASSAGE.md).
--
-- outcome — чем кончился сеанс: done — состоялся, no_show — клиент не пришёл,
-- null — ещё не отмечен. Отмечает массажист (свои) или администратор одной
-- функцией massage_booking_complete: вид оплаты, сумма, способ. Финансы
-- считают отмеченное. Прежние сеансы, прошедшие до этой миграции, — done с
-- пустым outcome_at: оплату тогда не вели, их доход — по цене записи.

-- 1) Колонки ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'massage_bookings' and column_name = 'outcome') then
    return;
  end if;
  alter table public.massage_bookings
    add column outcome text check (outcome in ('done', 'no_show')),
    add column outcome_at timestamptz,
    add column outcome_by_name text,
    add column trial boolean not null default false;
  update public.massage_bookings set outcome = 'done'
   where status = 'confirmed'
     and date + make_interval(mins => public.massage_min(end_time)) <= now() at time zone 'Asia/Tbilisi';
end;
$$;
comment on column public.massage_bookings.outcome is
  'done — состоялся, no_show — не пришёл, null — не отмечен. done без outcome_at — прошёл до появления отметок.';
comment on column public.massage_bookings.trial is
  'Пробный сеанс: по умолчанию бесплатно, сумму вводят руками.';

create or replace function public.massage_bookings_outcome()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- В прежней админке пробный пометили «по абонементу» — он больше не пробный.
  if new.membership or new.gift then new.trial := false; end if;
  -- Перенесли — это другой сеанс, его ещё не было.
  if (new.date, new.start_time) is distinct from (old.date, old.start_time) then
    new.outcome := null;
    new.outcome_at := null;
    new.outcome_by_name := null;
  end if;
  -- Выплату отметили в прежней админке — значит, сеанс состоялся.
  if new.paid_at is not null and old.paid_at is null and new.outcome is null
     and new.status = 'confirmed' and not public.massage_is_future(new) then
    new.outcome := 'done';
    new.outcome_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists massage_bookings_outcome on public.massage_bookings;
create trigger massage_bookings_outcome before update on public.massage_bookings
  for each row execute function public.massage_bookings_outcome();

-- 2) Массажист видит только своё ----------------------------------------------------
insert into public.access_permissions (key, block, label, hint, scope, levels, target, sort_order) values
  ('massage.own', 'sections', 'Массаж: свои сеансы',
   'Для массажиста: свои записи и расписание, отметка «сеанс состоялся» и сумма от клиента. Почта входа — та же, что в карточке массажиста.',
   'network', '{on}', null, 149)
on conflict (key) do update
  set block = excluded.block, label = excluded.label, hint = excluded.hint, scope = excluded.scope,
      levels = excluded.levels, target = excluded.target, sort_order = excluded.sort_order;
select public.access_seed_role('massage_master', 'Массажист',
  'Свои записи на массаж: отметить, что сеанс состоялся, и сумму от клиента.', '#0d9488', 99, false,
  array['massage.own']);

-- Карточки массажиста вошедшего: по почте входа.
create or replace function public.auth_massage_own_ids()
returns text[] language plpgsql stable security definer set search_path = public as $$
begin
  if not public.massage_has(auth.uid(), 'massage.own') then return '{}'; end if;
  return coalesce((select array_agg(s.id) from public.massage_specialists s
                     join auth.users u on lower(btrim(u.email)) = lower(btrim(s.email))
                    where u.id = auth.uid() and s.deleted_at is null), '{}');
end;
$$;
revoke all on function public.auth_massage_own_ids() from public, anon;
grant execute on function public.auth_massage_own_ids() to authenticated, service_role;

drop policy if exists "massage own" on public.massage_bookings;
create policy "massage own" on public.massage_bookings for select to authenticated
  using (specialist_id = any ((select public.auth_massage_own_ids())::text[]));
drop policy if exists "massage own" on public.massage_days;
create policy "massage own" on public.massage_days for select to authenticated
  using (specialist_id = any ((select public.auth_massage_own_ids())::text[]));
drop policy if exists "massage own" on public.massage_specialists;
create policy "massage own" on public.massage_specialists for select to authenticated
  using (id = any ((select public.auth_massage_own_ids())::text[]));
drop policy if exists "massage own" on public.massage_services;
create policy "massage own" on public.massage_services for select to authenticated
  using (cardinality((select public.auth_massage_own_ids())::text[]) > 0);

create or replace function public.massage_status()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v public.massage_state%rowtype;
begin
  if not public.auth_massage_can_view() then
    if not public.massage_has(auth.uid(), 'massage.own') then return null; end if;
    return jsonb_build_object('ready', (select ready_at is not null from public.massage_state where id),
      'manage', false, 'can_connect', false, 'own', true,
      'linked', cardinality(public.auth_massage_own_ids()) > 0);
  end if;
  select * into v from public.massage_state where id;
  return jsonb_build_object('ready', v.ready_at is not null, 'ready_at', v.ready_at,
    'has_key', v.worker_key_hash is not null, 'key_at', v.worker_key_at, 'key_by', v.worker_key_by,
    'seen_at', v.worker_seen_at, 'manage', public.auth_massage_can_manage(),
    'can_connect', public.massage_has(auth.uid(), 'portal.admin'), 'own', false, 'linked', true,
    'events_open', (select count(*) from public.massage_events where done_at is null and created_at > now() - interval '1 day'));
end;
$$;

-- Подарочные массажи: массажисту — только по клиентам его записей.
create or replace function public.massage_gifts(p_clients uuid[] default null)
returns table (client_id uuid, name text, phone text, email text, left_count int, used_count int, booked_count int, ends_at date)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.auth_massage_can_view() and (p_clients is null or exists (
      select 1 from unnest(p_clients) c
       where not exists (select 1 from public.massage_bookings b
                          where b.client_id = c and b.specialist_id = any (public.auth_massage_own_ids())))) then
    return;
  end if;
  return query
    with src as (
      select cm.client_id as cid, sum(cm.massages_left)::int as n, max(cm.ends_at) as till
        from public.client_memberships cm
       where cm.massages_left > 0 and (p_clients is null or cm.client_id = any (p_clients))
         and (cm.status in ('active', 'frozen', 'pending') or (cm.status = 'expired' and cm.ends_at is not null))
         and (cm.ends_at is null or cm.ends_at >= public.massage_today())
       group by cm.client_id
    ), used as (
      select b.client_id as cid, count(*) filter (where b.date < public.massage_today())::int as done,
             count(*) filter (where b.date >= public.massage_today())::int as ahead
        from public.massage_bookings b
       where b.gift and b.status = 'confirmed' and b.client_id is not null
         and (p_clients is null or b.client_id = any (p_clients))
       group by b.client_id
    )
    select c.id, coalesce(nullif(btrim(concat_ws(' ', c.first_name, c.last_name)), ''), c.full_name), c.phone, c.email,
           coalesce(src.n, 0), coalesce(used.done, 0), coalesce(used.ahead, 0), src.till
      from public.clients c left join src on src.cid = c.id left join used on used.cid = c.id
     where case when p_clients is null then src.cid is not null or used.cid is not null else c.id = any (p_clients) end
     order by 2;
end;
$$;

-- 3) Отметка о сеансе ------------------------------------------------------------------
-- Кто отмечает: администратор — любой, массажист — свой. true — администратор.
create or replace function public.massage_need_session(p_id text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if public.auth_massage_can_view() then
    perform public.massage_need('massage.view');
    return true;
  end if;
  if not exists (select 1 from public.massage_bookings
                  where id = p_id and specialist_id = any (public.auth_massage_own_ids())) then
    raise exception using errcode = '42501', message = 'Нет доступа к этой записи';
  end if;
  perform 1 from public.massage_state where id for update;
  return false;
end;
$$;

-- Вид оплаты без проверки прав — её делают вызывающие функции.
create or replace function public.massage_set_kind(p_id text, p_kind text)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.massage_bookings;
  v_client uuid;
  v_cm uuid;
  v_m text;
begin
  o := public.massage_booking_get(p_id);
  if o.status = 'cancelled' then raise exception 'Запись отменена'; end if;
  if p_kind = (case when o.gift then 'gift' when o.membership then 'membership' when o.trial then 'trial' else 'self' end) then return; end if;
  if p_kind = 'gift' then
    v_client := coalesce(o.client_id, public.massage_match_client(o.client_phone, o.client_email));
    v_cm := public.massage_gift_take(v_client, o.date);
    update public.massage_bookings
       set gift = true, trial = false, gift_membership_id = v_cm, client_id = v_client, membership = false, membership_id = null,
           membership_opt_out = false, client_paid_at = null, client_paid_amount = null, client_payment_method = null
     where id = p_id;
  elsif p_kind = 'membership' then
    select id into v_m from public.massage_memberships
     where public.massage_phone_key(client_phone) = public.massage_phone_key(o.client_phone) and total > used
     order by created_at limit 1;
    update public.massage_bookings
       set gift = false, trial = false, membership = true, membership_id = v_m, membership_opt_out = false,
           client_paid_at = null, client_paid_amount = null, client_payment_method = null
     where id = p_id;
  elsif p_kind in ('self', 'trial') then
    -- Сняли руками — автоматика абонементов запись больше не трогает.
    update public.massage_bookings
       set trial = p_kind = 'trial', gift = false, membership = false, membership_id = null, membership_opt_out = true
     where id = p_id;
  else
    raise exception 'Неизвестный вид оплаты';
  end if;
  perform public.massage_apply_memberships();
end;
$$;

create or replace function public.massage_booking_set_kind(p_id text, p_kind text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.massage_need('massage.view');
  perform public.massage_set_kind(p_id, p_kind);
  perform public.massage_event('data', p_id, 'Запись: оплата изменена');
end;
$$;

-- Итог сеанса одной кнопкой: состоялся (вид оплаты, сумма, способ), клиент не
-- пришёл или null — снять отметку. Сумма по умолчанию: клиент платит сам — цена
-- записи, иначе 0; доплату можно вписать при любом виде.
create or replace function public.massage_booking_complete(
  p_id text, p_outcome text, p_kind text default null, p_amount numeric default null, p_method text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.massage_bookings;
  v_admin boolean;
  v_kind text;
  v_amount numeric;
  v_by_mark boolean;
begin
  v_admin := public.massage_need_session(p_id);
  o := public.massage_booking_get(p_id);
  if o.status = 'cancelled' then raise exception 'Запись отменена'; end if;
  if p_outcome is not null and p_outcome not in ('done', 'no_show') then raise exception 'Неизвестный итог сеанса'; end if;
  if p_outcome is not null and public.massage_is_future(o) then raise exception 'Сеанс ещё не начался'; end if;
  if o.paid_at is not null and not v_admin then
    raise exception 'Сеанс уже оплачен вам — исправить отметку может администратор';
  end if;
  if o.paid_at is not null and p_outcome is distinct from 'done' then
    raise exception 'Массажисту за этот сеанс уже выплачено — сначала снимите отметку о выплате';
  end if;

  if p_outcome is distinct from 'done' then
    -- Деньги, внесённые этой же отметкой, снимаются вместе с ней, предоплата остаётся.
    v_by_mark := o.outcome = 'done' and o.client_paid_at is not distinct from o.outcome_at;
    update public.massage_bookings
       set outcome = p_outcome, outcome_at = case when p_outcome is not null then now() end,
           outcome_by_name = case when p_outcome is not null then public.massage_me() end,
           client_paid_at = case when v_by_mark then null else client_paid_at end,
           client_paid_amount = case when v_by_mark then null else client_paid_amount end,
           client_payment_method = case when v_by_mark then null else client_payment_method end,
           -- Не пришедшего об отзыве не просим: Worker пропускает тех, кому письмо «ушло».
           review_request_sent_at = case
             when p_outcome = 'no_show' then coalesce(review_request_sent_at, now())
             when o.outcome = 'no_show' and review_request_sent_at = o.outcome_at then null
             else review_request_sent_at end,
           membership_opt_out = membership_opt_out or (p_outcome is not null and not membership and not gift)
     where id = p_id;
    return;
  end if;

  if p_kind is not null then
    perform public.massage_set_kind(p_id, p_kind);
    o := public.massage_booking_get(p_id);
  end if;
  v_kind := case when o.gift then 'gift' when o.membership then 'membership' when o.trial then 'trial' else 'self' end;
  v_amount := coalesce(p_amount, case when v_kind = 'self' then o.price else 0 end);
  if v_amount < 0 or v_amount > 100000 then raise exception 'Проверьте сумму'; end if;
  if v_amount > 0 and (p_method is null or p_method not in ('cash', 'card', 'transfer')) then
    raise exception 'Выберите, как клиент заплатил';
  end if;
  update public.massage_bookings
     set outcome = 'done',
         outcome_at = case when o.outcome = 'done' then coalesce(o.outcome_at, now()) else now() end,
         outcome_by_name = public.massage_me(),
         client_paid_at = case when v_amount > 0 or v_kind in ('self', 'trial')
                               then coalesce(o.client_paid_at, case when o.outcome = 'done' then o.outcome_at end, now()) end,
         client_paid_amount = case when v_amount > 0 or v_kind in ('self', 'trial') then v_amount end,
         client_payment_method = case when v_amount > 0 then p_method end,
         review_request_sent_at = case when o.outcome = 'no_show' and review_request_sent_at = o.outcome_at then null
                                       else review_request_sent_at end,
         -- Оплаченный сеанс новый абонемент уже не спишет.
         membership_opt_out = membership_opt_out or v_kind in ('self', 'trial')
   where id = p_id;
end;
$$;

-- Выплата — только за состоявшийся сеанс.
create or replace function public.massage_bookings_payout(p_ids text[], p_paid boolean)
returns int language plpgsql security definer set search_path = public as $$
declare
  n int;
begin
  perform public.massage_need('massage.view');
  update public.massage_bookings set paid_at = case when p_paid then now() end
   where id = any (p_ids) and status = 'confirmed' and (outcome = 'done' or not p_paid) and (paid_at is not null) <> p_paid;
  get diagnostics n = row_count;
  if n > 0 then perform public.massage_event('data', null, 'Выплаты массажистам: отметки изменены'); end if;
  return n;
end;
$$;

-- Пробный сеанс — сразу при записи.
create or replace function public.massage_booking_create(p jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_problem text;
  v_dur int;
  v_date date := (p ->> 'date')::date;
  v_client uuid := (p ->> 'client_id')::uuid;
  v_gift boolean := coalesce((p ->> 'gift')::boolean, false);
  v_trial boolean := not v_gift and coalesce((p ->> 'trial')::boolean, false);
  b public.massage_bookings;
begin
  perform public.massage_need('massage.view');
  v_problem := public.massage_slot_problem(p ->> 'specialist_id', p ->> 'service_id', v_date, p ->> 'start');
  if v_problem is not null then raise exception '%', v_problem; end if;
  select duration_min into v_dur from public.massage_services where id = p ->> 'service_id';
  if v_client is null then
    v_client := public.massage_match_client(p ->> 'client_phone', p ->> 'client_email');
  end if;
  insert into public.massage_bookings (specialist_id, service_id, date, start_time, end_time,
    client_name, client_phone, client_email, comment, lang, source, client_id, gift, gift_membership_id, trial, membership_opt_out, created_by_name)
  values (p ->> 'specialist_id', p ->> 'service_id', v_date, p ->> 'start',
    public.massage_hhmm(public.massage_min(p ->> 'start') + v_dur),
    left(nullif(btrim(p ->> 'client_name'), ''), 200), left(nullif(btrim(p ->> 'client_phone'), ''), 60),
    left(nullif(lower(btrim(p ->> 'client_email')), ''), 200), left(nullif(btrim(p ->> 'comment'), ''), 1000),
    case when p ->> 'lang' in ('en', 'ka', 'ru') then p ->> 'lang' end, 'portal', v_client,
    v_gift, case when v_gift then public.massage_gift_take(v_client, v_date) end, v_trial, v_trial, public.massage_me())
  returning * into b;
  perform public.massage_apply_memberships();
  -- Запись задним числом — для учёта: писем о ней не шлём.
  perform public.massage_event(case when public.massage_is_future(b) then 'created' else 'data' end, b.id,
    public.massage_booking_note('Новая запись (из портала)', b));
  return b.id;
end;
$$;

-- 4) Права ----------------------------------------------------------------------------
revoke all on function public.massage_bookings_outcome(), public.massage_need_session(text),
  public.massage_set_kind(text, text) from public, anon, authenticated;
revoke all on function public.massage_booking_complete(text, text, text, numeric, text) from public, anon;
grant execute on function public.massage_booking_complete(text, text, text, numeric, text) to authenticated, service_role;

do $$
declare
  v_uid uuid;
begin
  for v_uid in select user_id from public.access_user_rights where 'portal.admin' = any (rights) loop
    perform public.access_compile(v_uid);
  end loop;
end;
$$;
