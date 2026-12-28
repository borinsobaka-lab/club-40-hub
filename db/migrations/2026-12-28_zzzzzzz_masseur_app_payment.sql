-- ============================================================================
-- Массаж: массажист вносит оплату клиента в мобильном приложении (решение
-- владельца 2026-12-28).
--
-- 1) Способ оплаты «QR» (безналичный расчёт по QR) — у сеансов и абонементов
--    на массаж; прежние «карта» и «перевод» остаются.
-- 2) masseur_session_complete — итог сеанса из приложения: состоялся (сумма от
--    клиента и способ) или клиент не пришёл. Только свой сеанс (app_masseur_of)
--    и до выплаты массажисту. Правила — те же, что у отметки в портале: тело
--    massage_booking_complete вынесено во внутреннюю massage_session_save.
-- 3) masseur_schedule + pending — начавшиеся сеансы без отметки, за все дни.
--
-- Финансы считаются по этим же отметкам: неотмеченный сеанс в доход и выплаты
-- не входит (2026-12-28_zzzzz_massage_sessions.sql).
-- Актуальные определения massage_booking_complete и masseur_schedule — здесь.
--
-- Идемпотентно. Выполняет мигратор при старте админки (db/migrate.ts).
-- ============================================================================

alter table public.massage_bookings drop constraint if exists massage_bookings_client_payment_method_check;
alter table public.massage_bookings add constraint massage_bookings_client_payment_method_check
  check (client_payment_method in ('cash', 'qr', 'card', 'transfer'));
alter table public.massage_memberships drop constraint if exists massage_memberships_payment_method_check;
alter table public.massage_memberships add constraint massage_memberships_payment_method_check
  check (payment_method in ('cash', 'qr', 'card', 'transfer'));

-- Итог сеанса без проверки, чей он, — её делают вызывающие. p_admin — правит и
-- после выплаты массажисту. Внутренняя.
create or replace function public.massage_session_save(
  p_id text, p_outcome text, p_kind text, p_amount numeric, p_method text, p_admin boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.massage_bookings;
  v_kind text;
  v_amount numeric;
  v_by_mark boolean;
begin
  o := public.massage_booking_get(p_id);
  if o.status = 'cancelled' then raise exception 'Запись отменена'; end if;
  if p_outcome is not null and p_outcome not in ('done', 'no_show') then raise exception 'Неизвестный итог сеанса'; end if;
  if p_outcome is not null and public.massage_is_future(o) then raise exception 'Сеанс ещё не начался'; end if;
  if o.paid_at is not null and not p_admin then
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
  if v_amount > 0 and (p_method is null or p_method not in ('cash', 'qr', 'card', 'transfer')) then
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
revoke all on function public.massage_session_save(text, text, text, numeric, text, boolean)
  from public, anon, authenticated;

create or replace function public.massage_booking_complete(
  p_id text, p_outcome text, p_kind text default null, p_amount numeric default null, p_method text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := public.massage_need_session(p_id);
begin
  perform public.massage_session_save(p_id, p_outcome, p_kind, p_amount, p_method, v_admin);
end;
$$;
revoke all on function public.massage_booking_complete(text, text, text, numeric, text) from public, anon;
grant execute on function public.massage_booking_complete(text, text, text, numeric, text) to authenticated, service_role;

-- Из приложения вид оплаты (абонемент, подарочный, пробный) не меняется — это
-- делает администратор в портале.
create or replace function public.masseur_session_complete(
  p_id text, p_outcome text, p_amount numeric default null, p_method text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_id text := public.app_masseur_of(auth.uid());
begin
  if v_id is null or not exists (select 1 from public.massage_bookings where id = p_id and specialist_id = v_id) then
    raise exception using errcode = '42501', message = 'Нет доступа к этой записи';
  end if;
  if p_outcome is null then raise exception 'Укажите итог сеанса'; end if;
  perform 1 from public.massage_state where id for update;
  perform public.massage_session_save(p_id, p_outcome, null, p_amount, p_method, false);
  update public.massage_bookings set outcome_by_name = public.massage_master_name(v_id)
   where id = p_id and outcome_by_name is null;
end;
$$;
revoke all on function public.masseur_session_complete(text, text, numeric, text) from public, anon;
grant execute on function public.masseur_session_complete(text, text, numeric, text) to authenticated, service_role;

create or replace function public.masseur_schedule(p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_id text := public.app_masseur_of(auth.uid());
  v_from date := public.massage_today();
  v_to date := public.massage_today() + least(greatest(coalesce(p_days, 30), 1), 92);
begin
  if v_id is null then return null; end if;
  return jsonb_build_object('today', v_from,
    'pending', coalesce((
      select jsonb_agg(public.masseur_booking_json(b) order by b.date, b.start_time, b.id)
        from public.massage_bookings b
       where b.specialist_id = v_id and b.status = 'confirmed' and b.outcome is null
         -- Уже выплаченный без отметки правит только администратор.
         and b.paid_at is null
         and b.date <= v_from and not public.massage_is_future(b)), '[]'::jsonb),
    'days', coalesce((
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

notify pgrst, 'reload schema';
