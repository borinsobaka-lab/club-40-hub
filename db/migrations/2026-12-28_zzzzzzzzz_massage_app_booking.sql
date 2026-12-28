-- ============================================================================
-- Запись на массаж в мобильном приложении и пуши о массаже (решение владельца
-- 2026-12-28; пакетное приложение Lady Stretch).
--
-- 1. RPC приложения — только вошедшему клиенту пакетного клуба, о себе:
--      massage_app_catalog() — услуги и массажисты (фото, рейтинг);
--      massage_app_slots(p_days) — свободное время, как на booking.neba.space:
--        шаг 30 минут от начала окна, без перерывов, записей мастера и занятых
--        кабинетов, не ближе min_lead_minutes;
--      massage_app_book(p) — записаться (source = 'app', client_id — своя
--        карточка); подарочный массаж списывается сразу. Письма шлёт Worker —
--        событие massage_events, как у записей из портала;
--      massage_app_my() — свои предстоящие записи и остаток подарочных;
--      massage_app_cancel(p_id) — отменить свою будущую запись.
-- 2. Пуши (строки push_triggers, только packages, сразу включены): клиенту —
--    записан, перенесли, отменили, напоминание; массажисту (app_masseur_links)
--    — новая запись, перенос, отмена. Срабатывают на саму запись, откуда бы её
--    ни сделали: приложение, сайт, портал, прежняя админка. Напоминание —
--    massage_push_reminders(), её зовёт сервер админки раз в минуту.
--
-- Идемпотентно. Выполняет мигратор при старте админки (db/migrate.ts).
-- ============================================================================

-- 1) Общее -----------------------------------------------------------------------------

-- Текст «Массажа» на языке: язык → английский → русский → грузинский.
create or replace function public.massage_tr(p jsonb, p_lang text)
returns text language sql immutable set search_path = public as $$
  select case jsonb_typeof(p)
    when 'string' then p #>> '{}'
    when 'object' then coalesce(nullif(btrim(p ->> p_lang), ''), nullif(btrim(p ->> 'en'), ''),
                                nullif(btrim(p ->> 'ru'), ''), nullif(btrim(p ->> 'ka'), ''), '')
    else '' end
$$;

create or replace function public.massage_starts_at(p_date date, p_start text)
returns timestamptz language sql stable set search_path = public as $$
  select (p_date + make_interval(mins => public.massage_min(p_start))) at time zone 'Asia/Tbilisi'
$$;

-- Карточка вызывающего в пакетных клубах; нет — null.
create or replace function public.massage_app_client()
returns uuid language sql stable security definer set search_path = public as $$
  select c.id from public.clients c
    join public.studios s on s.id = c.studio_id and s.format = 'packages'
   where auth.uid() is not null and c.user_id = auth.uid()
   order by c.created_at limit 1
$$;

-- Свободное время мастеров. Правила — те же, что в massage_slot_problem и на
-- сайте записи (freeSlots), плюс предел «не позже чем за N минут».
create or replace function public.massage_free_slots(p_from date, p_to date, p_specialist text default null)
returns table (specialist_id text, service_id text, date date, start_time text)
language sql stable security definer set search_path = public set jit = off as $$
  with cfg as (
    select rooms, now() + make_interval(mins => min_lead_minutes) as since from public.massage_settings where id
  ), busy as materialized (
    select b.specialist_id, b.date, public.massage_min(b.start_time) as f, public.massage_min(b.end_time) as t
      from public.massage_bookings b
     where b.status = 'confirmed' and b.date between p_from and p_to
  ), days as materialized (
    select d.specialist_id, d.date, public.massage_min(w ->> 'start') as f, public.massage_min(w ->> 'end') as t,
           array(select int4range(public.massage_min(x ->> 'start'), public.massage_min(x ->> 'end'))
                   from jsonb_array_elements(d.breaks) x
                  where public.massage_min(x ->> 'start') < public.massage_min(x ->> 'end')) as breaks
      from public.massage_days d cross join lateral jsonb_array_elements(d.windows) w
     where d.date between p_from and p_to and (p_specialist is null or d.specialist_id = p_specialist)
  ), cand as (
    select sp.id as sp, sv.id as sv, d.date, g.m as f, g.m + sv.duration_min as t
      from days d
      join public.massage_specialists sp on sp.id = d.specialist_id and sp.deleted_at is null and not sp.inactive
      join public.massage_services sv on sv.id = any (sp.service_ids) and sv.deleted_at is null
     cross join lateral generate_series(d.f, d.t - sv.duration_min, 30) g(m)
     cross join cfg
     where (d.date + make_interval(mins => g.m)) at time zone 'Asia/Tbilisi' > now()
       and (d.date + make_interval(mins => g.m)) at time zone 'Asia/Tbilisi' >= cfg.since
       and not int4range(g.m, g.m + sv.duration_min) && any (d.breaks)
  )
  select c.sp, c.sv, c.date, public.massage_hhmm(c.f)
    from cand c left join busy b on b.date = c.date and b.f < c.t and c.f < b.t
   group by c.sp, c.sv, c.date, c.f
  having count(*) filter (where b.specialist_id = c.sp) = 0
     and count(b.date) < (select rooms from cfg)
$$;

-- 2) Каталог и время --------------------------------------------------------------------

create or replace function public.massage_app_catalog()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if public.massage_app_client() is null or (select ready_at from public.massage_state where id) is null then
    return null;
  end if;
  return jsonb_build_object(
    'address', (select brand_address from public.massage_settings where id),
    'services', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'description', s.description,
               'durationMin', s.duration_min, 'price', s.price, 'image', s.image) order by s.sort_order, s.created_at)
        from public.massage_services s where s.deleted_at is null), '[]'),
    'specialists', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'firstName', s.first_name, 'lastName', s.last_name,
               'role', s.role, 'avatar', s.avatar, 'serviceIds', s.service_ids, 'inactive', s.inactive,
               'trainerId', s.trainer_id,
               -- Рейтинг сотрудника клуба уже включает отзывы с сайта записи.
               'ratingAvg', case when t.id is not null then t.rating_avg else r.avg end,
               'ratingCount', case when t.id is not null then coalesce(t.rating_count, 0) else r.cnt end)
               order by s.inactive, s.sort_order, s.created_at)
        from public.massage_specialists s
        left join public.trainers t on t.id = s.trainer_id
       cross join lateral (select round(avg(rating), 2) as avg, count(*) as cnt
                             from public.massage_reviews x where x.specialist_id = s.id) r
       where s.deleted_at is null), '[]'));
end;
$$;

-- {"<массажист>": {"<услуга>": {"2026-10-16": ["10:00", …]}}}
create or replace function public.massage_app_slots(p_days integer default 62)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from date := public.massage_today();
  v_to date := v_from + least(greatest(coalesce(p_days, 62), 1), 92);
begin
  if public.massage_app_client() is null or (select ready_at from public.massage_state where id) is null then
    return null;
  end if;
  return jsonb_build_object('today', v_from, 'to', v_to, 'slots', coalesce((
    select jsonb_object_agg(x.specialist_id, x.j) from (
      select y.specialist_id, jsonb_object_agg(y.service_id, y.j) as j from (
        select z.specialist_id, z.service_id, jsonb_object_agg(z.date, z.j) as j from (
          select f.specialist_id, f.service_id, f.date, jsonb_agg(f.start_time order by f.start_time) as j
            from public.massage_free_slots(v_from, v_to) f group by 1, 2, 3) z
         group by 1, 2) y
       group by 1) x), '{}'));
end;
$$;

-- 3) Запись, свои записи, отмена ---------------------------------------------------------

create or replace function public.massage_app_booking_json(b public.massage_bookings)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', b.id, 'specialistId', b.specialist_id, 'serviceId', b.service_id,
    'date', b.date, 'start', b.start_time, 'end', b.end_time,
    'startsAt', public.massage_starts_at(b.date, b.start_time),
    'endsAt', public.massage_starts_at(b.date, b.end_time),
    'service', (select s.name from public.massage_services s where s.id = b.service_id),
    'firstName', sp.first_name, 'lastName', sp.last_name, 'trainerId', sp.trainer_id,
    'photo', (select t.photo_url from public.trainers t where t.id = sp.trainer_id),
    -- Картинка внутри строки (data:) — сотни килобайт: списку записей не нужна.
    'avatar', case when sp.avatar not like 'data:%' then sp.avatar end,
    'price', b.price,
    'kind', case when b.gift then 'gift' when b.membership then 'membership' when b.trial then 'trial' else 'self' end,
    'clientPaid', case when b.client_paid_at is not null then coalesce(b.client_paid_amount, b.price) end,
    'address', c.brand_address, 'phone', c.phone)
    from public.massage_settings c
    left join public.massage_specialists sp on sp.id = b.specialist_id
   where c.id
$$;

create or replace function public.massage_app_my()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_client uuid := public.massage_app_client();
begin
  if v_client is null or (select ready_at from public.massage_state where id) is null then
    return jsonb_build_object('gifts', 0, 'bookings', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'gifts', public.massage_gift_left(v_client),
    'bookings', coalesce((
      select jsonb_agg(public.massage_app_booking_json(b) order by b.date, b.start_time)
        from public.massage_bookings b
       where b.client_id = v_client and b.status = 'confirmed' and b.outcome is null
         and b.date >= public.massage_today() and public.massage_starts_at(b.date, b.end_time) > now()), '[]'));
end;
$$;

-- p: specialistId, serviceId, date, start, name, phone, email, comment, consent,
-- lang, gift. Ответ: {ok, booking} или {ok: false, reason}: no_client, data,
-- consent, limit, taken, no_gift.
create or replace function public.massage_app_book(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_client uuid := public.massage_app_client();
  v_gift boolean := coalesce((p ->> 'gift')::boolean, false);
  v_name text := nullif(btrim(p ->> 'name'), '');
  v_phone text := nullif(btrim(p ->> 'phone'), '');
  v_email text := nullif(lower(btrim(p ->> 'email')), '');
  v_date date;
  v_dur int;
  b public.massage_bookings;
begin
  if v_client is null then return jsonb_build_object('ok', false, 'reason', 'no_client'); end if;
  if not coalesce((p ->> 'consent')::boolean, false) then return jsonb_build_object('ok', false, 'reason', 'consent'); end if;
  if v_name is null or length(regexp_replace(coalesce(v_phone, ''), '\D', '', 'g')) not between 7 and 15
     or coalesce(v_email, '') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
     or coalesce(p ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$'
     or coalesce(p ->> 'start', '') !~ '^([01]\d|2[0-3]):[0-5]\d$' then
    return jsonb_build_object('ok', false, 'reason', 'data');
  end if;
  v_date := (p ->> 'date')::date;

  -- Одна запись за раз: проверка «свободно ли время» и запись — без гонок.
  perform 1 from public.massage_state where id for update;
  if (select ready_at from public.massage_state where id) is null then
    return jsonb_build_object('ok', false, 'reason', 'taken');
  end if;
  if not exists (select 1 from public.massage_free_slots(v_date, v_date, p ->> 'specialistId') f
                  where f.service_id = p ->> 'serviceId' and f.start_time = p ->> 'start') then
    return jsonb_build_object('ok', false, 'reason', 'taken');
  end if;
  -- Один клиент не занимает всё расписание.
  if (select count(*) from public.massage_bookings x
       where x.client_id = v_client and x.status = 'confirmed' and public.massage_is_future(x)) >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;
  if v_gift and not exists (select 1 from public.massage_gift_sources(v_client, v_date)) then
    return jsonb_build_object('ok', false, 'reason', 'no_gift');
  end if;

  select duration_min into v_dur from public.massage_services where id = p ->> 'serviceId';
  insert into public.massage_bookings (specialist_id, service_id, date, start_time, end_time,
    client_name, client_phone, client_email, comment, consent, lang, source, client_id, gift, gift_membership_id)
  values (p ->> 'specialistId', p ->> 'serviceId', v_date, p ->> 'start',
    public.massage_hhmm(public.massage_min(p ->> 'start') + v_dur),
    left(v_name, 200), left(v_phone, 60), left(v_email, 200), left(nullif(btrim(p ->> 'comment'), ''), 1000), true,
    case when p ->> 'lang' in ('en', 'ka', 'ru') then p ->> 'lang' end, 'app', v_client,
    v_gift, case when v_gift then public.massage_gift_take(v_client, v_date) end)
  returning * into b;
  perform public.massage_apply_memberships();
  perform public.massage_event('created', b.id, public.massage_booking_note('Новая запись (из приложения)', b));
  select * into b from public.massage_bookings where id = b.id;
  return jsonb_build_object('ok', true, 'booking', public.massage_app_booking_json(b));
end;
$$;

-- Отменить свою запись, пока сеанс не начался. {ok} или {ok: false, reason}:
-- not_found (нет, чужая или уже отменена), started.
create or replace function public.massage_app_cancel(p_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_client uuid := public.massage_app_client();
  b public.massage_bookings;
begin
  perform 1 from public.massage_state where id for update;
  select * into b from public.massage_bookings where id = p_id and client_id = v_client for update;
  if b.id is null or b.status = 'cancelled' then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not public.massage_is_future(b) then return jsonb_build_object('ok', false, 'reason', 'started'); end if;
  update public.massage_bookings set status = 'cancelled', cancelled_at = now(), cancelled_by_name = 'Клиент (приложение)'
   where id = p_id;
  perform public.massage_apply_memberships();
  perform public.massage_event('cancelled', b.id, public.massage_booking_note('Отмена записи (клиент, приложение)', b));
  return jsonb_build_object('ok', true);
end;
$$;

-- 4) Пуши ------------------------------------------------------------------------------

insert into public.push_triggers (format, key, title, message, translations, action_url, params, enabled)
values
  ('packages', 'massage_booked', 'Вы записаны на массаж',
   '{name}, ждём вас на «{service}» {when}. Массажист — {master}.',
   '{"en": {"title": "Your massage is booked", "message": "{name}, see you at {service} {when}. Your therapist is {master}."},
     "ka": {"title": "თქვენ ჩაწერილი ხართ მასაჟზე", "message": "{name}, გელოდებით: {service}, {when}. მასაჟისტი — {master}."}}',
   '/', '{}', true),
  ('packages', 'massage_moved', 'Запись на массаж перенесена',
   '{name}, новое время: «{service}» {when}. Массажист — {master}.',
   '{"en": {"title": "Your massage was rescheduled", "message": "{name}, the new time: {service} {when}. Your therapist is {master}."},
     "ka": {"title": "მასაჟის დრო შეიცვალა", "message": "{name}, ახალი დრო: {service}, {when}. მასაჟისტი — {master}."}}',
   '/', '{}', true),
  ('packages', 'massage_cancelled', 'Запись на массаж отменена',
   '{name}, запись на «{service}» {when} отменена. Выбрать другое время можно в приложении.',
   '{"en": {"title": "Your massage was cancelled", "message": "{name}, your booking for {service} {when} was cancelled. You can choose another time in the app."},
     "ka": {"title": "მასაჟზე ჩაწერა გაუქმდა", "message": "{name}, ჩაწერა გაუქმდა: {service}, {when}. სხვა დროის არჩევა აპლიკაციაში შეგიძლიათ."}}',
   '/schedule?tab=massage', '{}', true),
  ('packages', 'massage_reminder', 'Скоро массаж',
   '{name}, ждём вас на «{service}» {when}. Массажист — {master}.',
   '{"en": {"title": "Your massage is coming up", "message": "{name}, see you at {service} {when}. Your therapist is {master}."},
     "ka": {"title": "მასაჟი მალე დაიწყება", "message": "{name}, გელოდებით: {service}, {when}. მასაჟისტი — {master}."}}',
   '/', '{"hours": 3}', true),
  ('packages', 'masseur_booked', 'Новая запись на массаж',
   '{client} — «{service}» {when}.',
   '{"en": {"title": "New massage booking", "message": "{client} — {service} {when}."},
     "ka": {"title": "ახალი ჩაწერა მასაჟზე", "message": "{client} — {service}, {when}."}}',
   '/', '{}', true),
  ('packages', 'masseur_moved', 'Запись перенесена',
   '{client} — «{service}», новое время: {when}.',
   '{"en": {"title": "Booking rescheduled", "message": "{client} — {service}, new time: {when}."},
     "ka": {"title": "ჩაწერის დრო შეიცვალა", "message": "{client} — {service}, ახალი დრო: {when}."}}',
   '/', '{}', true),
  ('packages', 'masseur_cancelled', 'Запись отменена',
   '{client} — «{service}» {when}: запись отменена.',
   '{"en": {"title": "Booking cancelled", "message": "{client} — {service} {when}: the booking was cancelled."},
     "ka": {"title": "ჩაწერა გაუქმდა", "message": "{client} — {service}, {when}: ჩაწერა გაუქმდა."}}',
   '/', '{}', true)
on conflict (format, key) do nothing;

-- Пуш о записи: клиенту (карточка записи) или массажисту (все его карточки).
create or replace function public.massage_push(p_key text, b public.massage_bookings, p_ref text, p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = public as $$
declare
  t public.push_triggers;
  sp public.massage_specialists;
  v_service jsonb;
  v_ts timestamptz := public.massage_starts_at(b.date, b.start_time);
  v_vars jsonb;
  v_sent integer := 0;
  u record;
  l text;
begin
  select * into t from public.push_triggers where format = 'packages' and key = p_key and enabled;
  if not found then return 0; end if;
  select * into sp from public.massage_specialists where id = b.specialist_id;
  select name into v_service from public.massage_services where id = b.service_id;
  for u in
    select c.id as client_id, c.user_id, c.studio_id from public.clients c
      join public.studios s on s.id = c.studio_id and s.format = 'packages'
     where c.user_id is not null
       and case when p_key like 'masseur\_%'
                then c.id in (select client_id from public.app_masseur_links where specialist_id = b.specialist_id)
                else c.id = b.client_id end
  loop
    -- Отменил сам в приложении — пуш об этом ему не нужен.
    if p_key = 'massage_cancelled' and u.user_id = auth.uid() then continue; end if;
    v_vars := public.push_trigger_vars(u.client_id, u.studio_id, null, null, null, '{}'::jsonb, p_now);
    foreach l in array array['ru', 'en', 'ka'] loop
      v_vars := jsonb_set(v_vars, array[l], (v_vars -> l) || jsonb_build_object(
        'service', public.massage_tr(v_service, l),
        'master', btrim(public.massage_tr(sp.first_name, l) || ' ' || public.massage_tr(sp.last_name, l)),
        'client', coalesce(nullif(btrim(b.client_name), ''),
                           case l when 'en' then 'Client' when 'ka' then 'კლიენტი' else 'Клиент' end),
        'when', public.push_trigger_when(v_ts, l, p_now),
        'date', to_char(b.date, 'DD.MM'), 'time', b.start_time));
    end loop;
    if public.push_trigger_send(t, u.user_id, u.studio_id, p_ref, v_vars) then v_sent := v_sent + 1; end if;
  end loop;
  return v_sent;
end;
$$;

create or replace function public.massage_bookings_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_ref text := new.id || ':' || extract(epoch from clock_timestamp())::text;
begin
  if tg_op = 'INSERT' then
    -- Перенос базы и правки задним числом — без пушей.
    if new.status = 'confirmed' and public.massage_is_future(new) and new.created_at > now() - interval '1 hour' then
      perform public.massage_push('massage_booked', new, new.id);
      perform public.massage_push('masseur_booked', new, new.id);
    end if;
  elsif new.status = 'cancelled' and old.status = 'confirmed' then
    if public.massage_is_future(old) then
      perform public.massage_push('massage_cancelled', old, v_ref);
      perform public.massage_push('masseur_cancelled', old, v_ref);
    end if;
  elsif new.status = 'confirmed' and public.massage_is_future(new)
     and (new.date, new.start_time, new.specialist_id) is distinct from (old.date, old.start_time, old.specialist_id) then
    perform public.massage_push('massage_moved', new, v_ref);
    if new.specialist_id = old.specialist_id then
      perform public.massage_push('masseur_moved', new, v_ref);
    else
      -- Другой мастер: прежнему — отмена, новому — новая запись.
      perform public.massage_push('masseur_cancelled', old, v_ref);
      perform public.massage_push('masseur_booked', new, v_ref);
    end if;
  end if;
  return null;
exception when others then
  -- Пуш не должен помешать самой записи.
  raise warning 'massage_bookings_push %: %', new.id, sqlerrm;
  return null;
end;
$$;
drop trigger if exists massage_bookings_push_aiu on public.massage_bookings;
create trigger massage_bookings_push_aiu
  after insert or update of status, date, start_time, specialist_id on public.massage_bookings
  for each row execute function public.massage_bookings_push();

-- Напоминание клиенту за N часов (ночное — утром или накануне вечером).
-- Записанным или перенесённым позже этого момента не приходит.
create or replace function public.massage_push_reminders(p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_hours integer;
  v_sent integer := 0;
  b public.massage_bookings;
begin
  select coalesce((params ->> 'hours')::integer, 3) into v_hours
    from public.push_triggers where format = 'packages' and key = 'massage_reminder' and enabled;
  if v_hours is null then return 0; end if;
  if not pg_try_advisory_xact_lock(hashtext('massage_push_reminders')) then return 0; end if;
  for b in
    select x.* from public.massage_bookings x
     cross join lateral (select public.massage_starts_at(x.date, x.start_time) as ts) s
     cross join lateral (select public.push_trigger_reminder_at(s.ts, v_hours) as at) r
     where x.status = 'confirmed' and x.client_id is not null
       and x.date between (p_now at time zone 'Asia/Tbilisi')::date and (p_now at time zone 'Asia/Tbilisi')::date + 5
       and s.ts > p_now and r.at <= p_now and x.created_at <= r.at
       and not exists (select 1 from public.push_trigger_log g
                        where (g.trigger_key = 'massage_reminder' and g.ref = x.id || ':' || x.date || ':' || x.start_time)
                           or (g.trigger_key = 'massage_moved' and g.ref like x.id || ':%' and g.created_at > r.at))
     limit 500
  loop
    v_sent := v_sent + public.massage_push('massage_reminder', b, b.id || ':' || b.date || ':' || b.start_time, p_now);
  end loop;
  return v_sent;
end;
$$;

-- 5) Права ------------------------------------------------------------------------------
revoke all on function public.massage_app_client(), public.massage_free_slots(date, date, text),
  public.massage_app_booking_json(public.massage_bookings),
  public.massage_push(text, public.massage_bookings, text, timestamptz), public.massage_bookings_push(),
  public.massage_push_reminders(timestamptz) from public, anon, authenticated;
grant execute on function public.massage_push_reminders(timestamptz) to service_role;
revoke all on function public.massage_app_catalog(), public.massage_app_slots(integer), public.massage_app_my(),
  public.massage_app_book(jsonb), public.massage_app_cancel(text) from public, anon;
grant execute on function public.massage_app_catalog(), public.massage_app_slots(integer), public.massage_app_my(),
  public.massage_app_book(jsonb), public.massage_app_cancel(text) to authenticated, service_role;

notify pgrst, 'reload schema';
