-- ============================================================================
-- Массажист в мобильном приложении — «Мои записи» и «Выплаты» (решение
-- владельца 2026-12-28; пакетное приложение Lady Stretch).
--
-- app_masseur_links — «этот пользователь приложения — массажист»: карточка
-- клиента ↔ массажист раздела «Массаж» (massage_specialists). Устроена как
-- app_admin_links, но открывает телефоны клиентов массажа и суммы, поэтому
-- ставит её только управляющий массажем (massage.manage), а не любой
-- сотрудник клуба; видит — кому открыт «Массаж» (massage.view).
--
-- RPC приложения (только о себе, app_masseur_of):
--   masseur_app_me — я массажист? имя, фото, ставка за сеанс;
--   masseur_schedule(p_days) — рабочие дни с сегодняшнего (часы, перерывы) и
--     записи: клиент, телефон, почта, комментарий, услуга, чем оплачено;
--   masseur_payouts(p_shift) — месяц (0 — текущий, −1 — прошлый…): сеансы, за
--     каждый — сколько начислено и выплачено ли, итоги. Правило то же, что в
--     «Финансах» массажа: начисляется только за «состоялся».
--
-- Идемпотентно. Выполняет мигратор при старте админки (db/migrate.ts).
-- ============================================================================

create table if not exists public.app_masseur_links (
  client_id uuid primary key references public.clients(id) on delete cascade,
  specialist_id text not null references public.massage_specialists(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists app_masseur_links_specialist_idx
  on public.app_masseur_links (specialist_id);
comment on table public.app_masseur_links is
  'Пользователь мобильного приложения — массажист: карточка клиента ↔ massage_specialists (2026-12-28_zzzzzz_masseur_app.sql).';

alter table public.app_masseur_links enable row level security;
revoke all on public.app_masseur_links from public, anon, authenticated;
grant select, insert, update, delete on public.app_masseur_links to authenticated;
grant all on public.app_masseur_links to service_role;

drop policy if exists "app_masseur_links read" on public.app_masseur_links;
create policy "app_masseur_links read" on public.app_masseur_links
  for select to authenticated
  using ((select public.auth_massage_can_view()) and exists (
    select 1 from public.clients c
     where c.id = app_masseur_links.client_id
       and c.studio_id = any ((select public.auth_network_studio_ids())::uuid[])));
drop policy if exists "app_masseur_links manage" on public.app_masseur_links;
create policy "app_masseur_links manage" on public.app_masseur_links
  for all to authenticated
  using ((select public.auth_massage_can_manage()) and exists (
    select 1 from public.clients c
     where c.id = app_masseur_links.client_id
       and c.studio_id = any ((select public.auth_network_studio_ids())::uuid[])))
  with check ((select public.auth_massage_can_manage()) and exists (
    select 1 from public.clients c
     where c.id = app_masseur_links.client_id
       and c.studio_id = any ((select public.auth_network_studio_ids())::uuid[])));

create or replace function public.app_masseur_links_biu()
returns trigger language plpgsql set search_path = public as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  return new;
end;
$$;
drop trigger if exists app_masseur_links_biu on public.app_masseur_links;
create trigger app_masseur_links_biu
  before insert or update on public.app_masseur_links
  for each row execute function public.app_masseur_links_biu();

-- Массажист вызывающего (учётная запись → карточка → массажист); нет или
-- удалён — null. Отключённый от записи — остаётся: ему видны выплаты.
create or replace function public.app_masseur_of(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select l.specialist_id
    from public.app_masseur_links l
    join public.clients c on c.id = l.client_id
    join public.massage_specialists s on s.id = l.specialist_id and s.deleted_at is null
   where p_user is not null and c.user_id = p_user
   order by l.created_at
   limit 1
$$;
revoke all on function public.app_masseur_of(uuid) from public, anon, authenticated;
grant execute on function public.app_masseur_of(uuid) to service_role;

create or replace function public.masseur_app_me()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('specialist_id', s.id, 'first_name', s.first_name, 'last_name', s.last_name,
                            'rate', public.massage_rate(s.id))
    from public.massage_specialists s
   where s.id = public.app_masseur_of(auth.uid())
$$;

-- Запись для приложения: чем оплачен сеанс, итог, сколько внёс клиент. Внутренняя.
create or replace function public.masseur_booking_json(b public.massage_bookings)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', b.id, 'date', b.date, 'start_time', b.start_time, 'end_time', b.end_time,
    'service', (select s.name from public.massage_services s where s.id = b.service_id),
    'client_name', nullif(btrim(b.client_name), ''),
    'client_phone', nullif(btrim(b.client_phone), ''),
    'client_email', nullif(btrim(b.client_email), ''),
    'comment', nullif(btrim(b.comment), ''),
    'kind', case when b.gift then 'gift' when b.membership then 'membership' when b.trial then 'trial' else 'self' end,
    'price', b.price, 'payout', b.payout,
    'started', not public.massage_is_future(b),
    'outcome', b.outcome,
    -- Прошёл до появления отметок: сколько внёс клиент, не записывали.
    'legacy', b.outcome is not distinct from 'done' and b.outcome_at is null,
    'client_paid', case when b.client_paid_at is not null then coalesce(b.client_paid_amount, b.price) end,
    'client_method', b.client_payment_method,
    'paid', b.paid_at is not null)
$$;
revoke all on function public.masseur_booking_json(public.massage_bookings) from public, anon, authenticated;

create or replace function public.masseur_schedule(p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_id text := public.app_masseur_of(auth.uid());
  v_from date := public.massage_today();
  v_to date := public.massage_today() + least(greatest(coalesce(p_days, 30), 1), 92);
begin
  if v_id is null then return null; end if;
  return jsonb_build_object('today', v_from, 'days', coalesce((
    select jsonb_agg(jsonb_build_object(
             'date', d.day,
             'windows', coalesce(w.windows, '[]'::jsonb),
             'breaks', coalesce(w.breaks, '[]'::jsonb),
             'bookings', coalesce((
               select jsonb_agg(public.masseur_booking_json(b) order by b.start_time, b.id)
                 from public.massage_bookings b
                where b.specialist_id = v_id and b.date = d.day and b.status = 'confirmed'), '[]'::jsonb)
           ) order by d.day)
      from (select x.date as day from public.massage_days x
             where x.specialist_id = v_id and x.date between v_from and v_to
               and jsonb_array_length(x.windows) > 0
            union
            select b.date from public.massage_bookings b
             where b.specialist_id = v_id and b.date between v_from and v_to and b.status = 'confirmed') d
      left join public.massage_days w on w.specialist_id = v_id and w.date = d.day), '[]'::jsonb));
end;
$$;

create or replace function public.masseur_payouts(p_shift integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_id text := public.app_masseur_of(auth.uid());
  v_shift integer := least(greatest(coalesce(p_shift, 0), -24), 0);
  v_from date := (date_trunc('month', public.massage_today()) + make_interval(months => v_shift))::date;
  v_to date := (v_from + interval '1 month - 1 day')::date;
begin
  if v_id is null then return null; end if;
  return (
    select jsonb_build_object(
      'shift', v_shift, 'period_from', v_from, 'period_to', v_to,
      'rate', public.massage_rate(v_id),
      'sessions', coalesce(jsonb_agg(public.masseur_booking_json(b) order by b.date desc, b.start_time desc, b.id)
                    filter (where b.outcome is not null or not public.massage_is_future(b)), '[]'::jsonb),
      'done_count', count(*) filter (where b.outcome = 'done'),
      'total', coalesce(sum(b.payout) filter (where b.outcome = 'done'), 0),
      'paid', coalesce(sum(b.payout) filter (where b.outcome = 'done' and b.paid_at is not null), 0),
      'waiting_count', count(*) filter (where b.outcome is null and not public.massage_is_future(b)),
      'upcoming_count', count(*) filter (where b.outcome is null and public.massage_is_future(b)),
      -- Не выплачено за всё время: выплата может прийти позже своего месяца.
      'due_all', (select coalesce(sum(x.payout), 0) from public.massage_bookings x
                   where x.specialist_id = v_id and x.status = 'confirmed' and x.outcome = 'done' and x.paid_at is null))
      from public.massage_bookings b
     where b.specialist_id = v_id and b.status = 'confirmed' and b.date between v_from and v_to);
end;
$$;

revoke all on function public.masseur_app_me(), public.masseur_schedule(integer), public.masseur_payouts(integer) from public, anon;
grant execute on function public.masseur_app_me(), public.masseur_schedule(integer), public.masseur_payouts(integer)
  to authenticated, service_role;

notify pgrst, 'reload schema';
