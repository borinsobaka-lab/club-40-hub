-- Массаж (NEBA) в портале — решение владельца 2026-12-28. Отдельный бизнес,
-- раздел рейки «Массаж» над клубами. Устройство, переключение и что дальше —
-- MASSAGE.md.
--
-- До этого данные массажа жили одним файлом (data.json приватного
-- репозитория booking-system-data), писал его Cloudflare Worker
-- (репозиторий booking-system). Теперь источник правды — таблицы massage_*:
--   * портал пишет сюда RPC massage_* (права massage.view / massage.manage);
--   * Worker (витрина booking.neba.space, старая админка, письма и
--     напоминания) читает и пишет те же таблицы функциями massage_sync_* —
--     документом прежнего вида (massage_doc), с проверкой версии: параллельная
--     запись из портала не теряется и время не занимают дважды;
--   * письма о записях из портала шлёт тот же Worker — очередь massage_events.
-- Перенос data.json в таблицы делает сам Worker при первом обращении с ключом
-- (massage_sync_import): данных клиентов в репозитории нет.
--
-- Подарочные массажи: memberships.massages_count (сколько входит в
-- абонемент) и client_memberships.massages_left (остаток). Массаж списывается
-- при записи и возвращается при отмене (massage_gift_take / _return).

-- 1) Права ------------------------------------------------------------------------
insert into public.access_permissions (key, block, label, hint, scope, levels, target, sort_order) values
  ('massage.view', 'sections', 'Массаж: записи и расписание',
   'Раздел «Массаж»: записи клиентов, расписание массажистов, абонементы на массаж, отметки об оплате.',
   'network', '{on}', null, 150),
  ('massage.manage', 'sections', 'Массаж: управление и финансы',
   'Всё в разделе «Массаж»: финансы и выплаты, массажисты, услуги и цены, отзывы, настройки записи.',
   'network', '{on}', null, 151)
on conflict (key) do update
  set block = excluded.block, label = excluded.label, hint = excluded.hint, scope = excluded.scope,
      levels = excluded.levels, target = excluded.target, sort_order = excluded.sort_order;

create or replace function public.massage_has(_user_id uuid, _right text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when _user_id is null then false
    when exists (select 1 from public.access_user_rights where user_id = _user_id)
      then public.access_has_right(_user_id, _right)
    else exists (select 1 from public.user_roles where user_id = _user_id and role = 'owner')
  end
$$;
revoke all on function public.massage_has(uuid, text) from public, anon, authenticated;
grant execute on function public.massage_has(uuid, text) to service_role;

create or replace function public.auth_massage_can_manage()
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  return public.massage_has(auth.uid(), 'massage.manage');
end;
$$;
create or replace function public.auth_massage_can_view()
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  return public.massage_has(auth.uid(), 'massage.view') or public.massage_has(auth.uid(), 'massage.manage');
end;
$$;
revoke all on function public.auth_massage_can_manage(), public.auth_massage_can_view() from public, anon;
grant execute on function public.auth_massage_can_manage(), public.auth_massage_can_view()
  to authenticated, service_role;

-- 2) Подарочные массажи в абонементах клубов ---------------------------------------
alter table public.memberships
  add column if not exists massages_count int not null default 0;
alter table public.memberships drop constraint if exists memberships_massages_count_check;
alter table public.memberships add constraint memberships_massages_count_check
  check (massages_count between 0 and 100);
comment on column public.memberships.massages_count is
  'Сколько подарочных массажей (NEBA) входит в абонемент (0 — нет).';

alter table public.client_memberships
  add column if not exists massages_left int not null default 0;
alter table public.client_memberships drop constraint if exists client_memberships_massages_left_check;
alter table public.client_memberships add constraint client_memberships_massages_left_check
  check (massages_left >= 0);
comment on column public.client_memberships.massages_left is
  'Остаток подарочных массажей: списывается при записи на массаж, возвращается при отмене.';

-- Отдельным триггером: client_memberships_packages_fill не трогаем.
create or replace function public.client_memberships_massages_fill()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_kind text;
  v_count int;
begin
  select kind, massages_count into v_kind, v_count from public.memberships where id = new.membership_id;
  -- У переноса количества в номенклатуре нет — остаток как передали.
  if found and v_kind is distinct from 'carryover' then
    new.massages_left := coalesce(v_count, 0);
  end if;
  return new;
end;
$$;
drop trigger if exists client_memberships_massages_fill_bi on public.client_memberships;
create trigger client_memberships_massages_fill_bi before insert on public.client_memberships
  for each row execute function public.client_memberships_massages_fill();

-- 3) Таблицы ------------------------------------------------------------------------
-- id — текстовые, как в прежней системе: ссылки из писем (отмена, оценка)
-- подписаны по id записи и должны работать дальше.
create table if not exists public.massage_state (
  id boolean primary key default true check (id),
  -- Растёт при любой правке массажа: по ней Worker узнаёт, что его копия устарела.
  version bigint not null default 1,
  -- Данные перенесены из data.json; до этого портал ничего не пишет.
  ready_at timestamptz,
  -- Ключ Worker'а — только SHA-256; сам ключ показывается один раз.
  worker_key_hash text,
  worker_key_at timestamptz,
  worker_key_by text,
  worker_seen_at timestamptz
);
insert into public.massage_state (id) values (true) on conflict do nothing;

create table if not exists public.massage_settings (
  id boolean primary key default true check (id),
  brand_name jsonb not null default '{"en":"NEBA","ka":"NEBA","ru":"NEBA"}',
  brand_address jsonb not null default '{}',
  brand_avatar text,
  brand_banner text,
  phone text,
  whatsapp text,
  -- За сколько минут до начала закрывается запись клиентов (0 — не закрывается).
  min_lead_minutes int not null default 0 check (min_lead_minutes between 0 and 43200),
  -- Кабинет общий: одновременно идёт не больше сеансов, чем кабинетов.
  rooms int not null default 1 check (rooms between 1 and 50),
  payout_per_session numeric(10, 2) not null default 40 check (payout_per_session >= 0),
  -- Кому ещё писать о записях и отменах (кроме сотрудников прежней админки).
  notify_emails text[] not null default '{}'
);
insert into public.massage_settings (id) values (true) on conflict do nothing;

-- Учётки прежней админки (логин, соль и хэш пароля). Напрямую не читаются.
create table if not exists public.massage_users (
  id text primary key,
  role text not null default 'staff',
  username text not null default '',
  name text not null default '',
  email text,
  salt text,
  password_hash text,
  specialist_id text,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.massage_services (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  name jsonb not null default '{}',
  description jsonb not null default '{}',
  duration_min int not null default 60 check (duration_min between 5 and 720),
  price numeric(10, 2) not null default 0 check (price >= 0),
  image text,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  -- Удалённая остаётся: её название и цена нужны прошлым записям.
  deleted_at timestamptz
);

create table if not exists public.massage_specialists (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  first_name jsonb not null default '{}',
  last_name jsonb not null default '{}',
  role jsonb not null default '{}',
  bio jsonb not null default '{}',
  email text,
  avatar text,
  service_ids text[] not null default '{}',
  -- Своя ставка за сеанс; null — общая из настроек.
  payout_per_session numeric(10, 2) check (payout_per_session >= 0),
  inactive boolean not null default false,
  -- Карточка в «Сотрудниках» портала (массажист в приложении).
  trainer_id uuid references public.trainers(id) on delete set null,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.massage_days (
  specialist_id text not null references public.massage_specialists(id) on delete cascade,
  date date not null,
  -- [{"start":"10:00","end":"18:00"}]
  windows jsonb not null default '[]',
  breaks jsonb not null default '[]',
  primary key (specialist_id, date)
);
create index if not exists massage_days_date_idx on public.massage_days (date);

create table if not exists public.massage_memberships (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  client_name text,
  client_phone text not null,
  total int not null check (total between 1 and 1000),
  used int not null default 0,
  note text,
  start_date date not null default ((now() at time zone 'Asia/Tbilisi')::date),
  created_at timestamptz not null default now(),
  -- Продажа: сумма и способ (в прежней админке их не было — null).
  price numeric(10, 2) check (price >= 0),
  payment_method text check (payment_method in ('cash', 'card', 'transfer')),
  sold_on date,
  created_by_name text
);

create table if not exists public.massage_bookings (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  specialist_id text not null,
  service_id text not null,
  date date not null,
  start_time text not null check (start_time ~ '^\d{2}:\d{2}$'),
  end_time text not null check (end_time ~ '^\d{2}:\d{2}$'),
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  cancelled_at timestamptz,
  client_name text,
  client_phone text,
  client_email text,
  comment text,
  consent boolean not null default false,
  lang text,
  -- site — витрина, admin — прежняя админка, portal — портал, app — приложение.
  source text not null default 'portal' check (source in ('site', 'admin', 'portal', 'app')),
  reminder_sent_at timestamptz,
  review_request_sent_at timestamptz,
  review_submitted_at timestamptz,
  -- Абонемент на массаж (massage_memberships): клиент на месте не платит.
  membership boolean not null default false,
  membership_id text,
  membership_opt_out boolean not null default false,
  -- Подарочный массаж из абонемента клуба.
  gift boolean not null default false,
  gift_membership_id uuid references public.client_memberships(id) on delete set null,
  -- Карточка клиента клуба (внешний клиент — null).
  client_id uuid references public.clients(id) on delete set null,
  -- Снимки на момент записи: смена цены или ставки прошлое не меняет.
  price numeric(10, 2) not null,
  payout numeric(10, 2) not null,
  -- Выплачено массажисту.
  paid_at timestamptz,
  -- Оплата клиента.
  client_paid_at timestamptz,
  client_paid_amount numeric(10, 2) check (client_paid_amount >= 0),
  client_payment_method text check (client_payment_method in ('cash', 'card', 'transfer')),
  created_at timestamptz not null default now(),
  created_by_name text,
  cancelled_by_name text
);
create index if not exists massage_bookings_date_idx on public.massage_bookings (date, start_time);
create index if not exists massage_bookings_client_idx on public.massage_bookings (client_id);
create index if not exists massage_bookings_gift_idx
  on public.massage_bookings (gift_membership_id) where gift_membership_id is not null;

create table if not exists public.massage_reviews (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  specialist_id text not null,
  author_name text not null default '',
  rating int not null check (rating between 1 and 5),
  text text not null default '',
  date date not null default ((now() at time zone 'Asia/Tbilisi')::date),
  avatar text,
  created_at timestamptz not null default now()
);

create table if not exists public.massage_invites (
  email text primary key,
  last_at timestamptz not null default now(),
  count int not null default 1
);

-- Что сделали в портале и о чём Worker должен написать (письма) и что отметить
-- коммитом-уведомлением (подпись — сообщение в Telegram).
create table if not exists public.massage_events (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('created', 'cancelled', 'moved', 'invite', 'data')),
  booking_id text,
  payload jsonb not null default '{}',
  note text not null default '',
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  done_at timestamptz
);
create index if not exists massage_events_open_idx on public.massage_events (id) where done_at is null;

-- 4) Доступ: читают — право раздела, пишут — только функции --------------------------
do $$
declare
  t text;
begin
  foreach t in array array['massage_state', 'massage_settings', 'massage_users', 'massage_services',
    'massage_specialists', 'massage_days', 'massage_memberships', 'massage_bookings',
    'massage_reviews', 'massage_invites', 'massage_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
  foreach t in array array['massage_settings', 'massage_services', 'massage_specialists', 'massage_days',
    'massage_memberships', 'massage_bookings', 'massage_reviews', 'massage_invites'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "massage read" on public.%I', t);
    execute format('create policy "massage read" on public.%I for select to authenticated
                      using ((select public.auth_massage_can_view()))', t);
  end loop;
end;
$$;

-- 5) Версия --------------------------------------------------------------------------
create or replace function public.massage_bump()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.massage_state set version = version + 1 where id;
  return null;
end;
$$;
do $$
declare
  t text;
begin
  foreach t in array array['massage_settings', 'massage_users', 'massage_services', 'massage_specialists',
    'massage_days', 'massage_memberships', 'massage_bookings', 'massage_reviews', 'massage_invites'] loop
    execute format('drop trigger if exists massage_bump on public.%I', t);
    execute format('create trigger massage_bump after insert or update or delete on public.%I
                      for each statement execute function public.massage_bump()', t);
  end loop;
end;
$$;

-- 6) Помощники -----------------------------------------------------------------------
create or replace function public.massage_today()
returns date language sql stable set search_path = public as $$
  select (now() at time zone 'Asia/Tbilisi')::date
$$;

create or replace function public.massage_min(p text)
returns int language sql immutable set search_path = public as $$
  select split_part(p, ':', 1)::int * 60 + split_part(p, ':', 2)::int
$$;

create or replace function public.massage_hhmm(p int)
returns text language sql immutable set search_path = public as $$
  select lpad((least(greatest(p, 0), 1440) / 60)::text, 2, '0') || ':' ||
         lpad((least(greatest(p, 0), 1440) % 60)::text, 2, '0')
$$;

-- Последние 9 цифр — как phoneKey в worker/src/logic.js: код страны пишут по-разному.
create or replace function public.massage_phone_key(p text)
returns text language sql immutable set search_path = public as $$
  select case when length(d) >= 7 then right(d, 9) end
    from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x
$$;

create or replace function public.massage_ms(p timestamptz)
returns bigint language sql immutable set search_path = public as $$
  select round(extract(epoch from p) * 1000)::bigint
$$;

create or replace function public.massage_ts(p jsonb)
returns timestamptz language sql immutable set search_path = public as $$
  select case when jsonb_typeof(p) = 'number' then to_timestamp((p #>> '{}')::numeric / 1000.0) end
$$;

-- Текст из {en, ka, ru} (или строки): русский, иначе любой.
create or replace function public.massage_text(p jsonb)
returns text language sql immutable set search_path = public as $$
  select case jsonb_typeof(p)
    when 'string' then p #>> '{}'
    when 'object' then coalesce(nullif(btrim(p ->> 'ru'), ''), nullif(btrim(p ->> 'en'), ''), nullif(btrim(p ->> 'ka'), ''), '')
    else '' end
$$;

-- Интервалы дня: только верные пары «HH:MM», по порядку.
create or replace function public.massage_ranges(p jsonb)
returns jsonb language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('start', r ->> 'start', 'end', r ->> 'end') order by r ->> 'start'), '[]')
    from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]' end) r
   where r ->> 'start' ~ '^([01]\d|2[0-3]):[0-5]\d$' and r ->> 'end' ~ '^(([01]\d|2[0-3]):[0-5]\d|24:00)$'
     and r ->> 'start' < r ->> 'end'
$$;

create or replace function public.massage_master_name(p_id text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(btrim(public.massage_text(first_name) || ' ' || public.massage_text(last_name)), ''), 'без имени')
    from public.massage_specialists where id = p_id
$$;

create or replace function public.massage_rate(p_specialist text)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select payout_per_session from public.massage_specialists where id = p_specialist),
                  (select payout_per_session from public.massage_settings where id), 0)
$$;

-- Карточка клиента клуба по телефону или почте — только если она одна.
create or replace function public.massage_match_client(p_phone text, p_email text)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare
  v_key text := public.client_phone_key(p_phone);
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_ids uuid[];
begin
  if v_key is not null then
    select array_agg(id) into v_ids from (
      select c.id from public.clients c join public.studios s on s.id = c.studio_id and s.format = 'packages'
       where public.client_phone_key(c.phone) = v_key or public.client_phone_key(c.phone2) = v_key
       limit 2) x;
    if cardinality(v_ids) = 1 then return v_ids[1]; end if;
    -- Один номер у нескольких карточек — не угадываем.
    if v_ids is not null then return null; end if;
  end if;
  if v_email is not null then
    select array_agg(id) into v_ids from (
      select c.id from public.clients c join public.studios s on s.id = c.studio_id and s.format = 'packages'
       where lower(btrim(c.email)) = v_email
       limit 2) x;
    if cardinality(v_ids) = 1 then return v_ids[1]; end if;
  end if;
  return null;
end;
$$;

-- Подпись события — та же, что у Worker'а (bookingNote): уведомление в Telegram.
create or replace function public.massage_booking_note(p_prefix text, b public.massage_bookings)
returns text language sql stable security definer set search_path = public as $$
  select p_prefix || ': ' || coalesce(nullif(btrim(b.client_name), ''), 'без имени') || ' → ' ||
    coalesce(public.massage_master_name(b.specialist_id), 'мастер не указан') || ' · ' ||
    extract(day from b.date)::int || ' ' ||
    (array['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'])
      [extract(month from b.date)::int] || ', ' || b.start_time ||
    coalesce(' · ' || nullif((select public.massage_text(name) from public.massage_services where id = b.service_id), ''), '') ||
    case when b.gift then ' · подарочный' else '' end
$$;

-- Почему время не подходит (null — свободно). Правила — как isSlotFree в
-- worker/src/logic.js: рабочее окно, перерывы, записи мастера, общий кабинет.
create or replace function public.massage_slot_problem(
  p_specialist text, p_service text, p_date date, p_start text, p_except text default null)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  v_sp public.massage_specialists%rowtype;
  v_dur int;
  v_day public.massage_days%rowtype;
  v_from int;
  v_to int;
begin
  select * into v_sp from public.massage_specialists where id = p_specialist and deleted_at is null;
  if not found then return 'Массажист не найден'; end if;
  if v_sp.inactive then return 'Мастер больше не принимает записи'; end if;
  select duration_min into v_dur from public.massage_services where id = p_service and deleted_at is null;
  if not found then return 'Услуга не найдена'; end if;
  if not (p_service = any (v_sp.service_ids)) then return 'Этот массажист не делает выбранную услугу'; end if;
  if p_date is null or coalesce(p_start, '') !~ '^([01]\d|2[0-3]):[0-5]\d$' then
    return 'Укажите дату и время';
  end if;
  v_from := public.massage_min(p_start);
  v_to := v_from + v_dur;
  select * into v_day from public.massage_days where specialist_id = p_specialist and date = p_date;
  if not found or not exists (
    select 1 from jsonb_array_elements(v_day.windows) w
     where public.massage_min(w ->> 'start') <= v_from and v_to <= public.massage_min(w ->> 'end')) then
    return 'Массажист в это время не работает';
  end if;
  if exists (select 1 from jsonb_array_elements(v_day.breaks) w
     where public.massage_min(w ->> 'start') < v_to and v_from < public.massage_min(w ->> 'end')) then
    return 'В это время у массажиста перерыв';
  end if;
  if exists (select 1 from public.massage_bookings b
     where b.date = p_date and b.status = 'confirmed' and b.specialist_id = p_specialist
       and b.id is distinct from p_except
       and public.massage_min(b.start_time) < v_to and v_from < public.massage_min(b.end_time)) then
    return 'Это время уже занято';
  end if;
  if (select count(*) from public.massage_bookings b
       where b.date = p_date and b.status = 'confirmed' and b.id is distinct from p_except
         and public.massage_min(b.start_time) < v_to and v_from < public.massage_min(b.end_time))
     >= (select rooms from public.massage_settings where id) then
    return 'Кабинет в это время занят другим мастером';
  end if;
  return null;
end;
$$;

-- Абонементы на массаж: кто по какому ходит и сколько списано. Те же правила —
-- applyMemberships в worker/src/logic.js: меняете здесь — меняйте и там.
create or replace function public.massage_apply_memberships()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_today date := public.massage_today();
  m record;
  v_key text;
  v_spent int;
  v_free int;
  v_ahead text[];
  v_take text[];
  v_taken text[] := '{}';
begin
  -- Абонемент удалили или сменился телефон — отвязать; прошлое помечено дальше.
  update public.massage_bookings b
     set membership_id = null,
         membership = case when b.date >= v_today then false else b.membership end
   where b.membership_id is not null
     and coalesce(b.client_phone, '') <> ''
     and not exists (select 1 from public.massage_memberships mm
                      where mm.id = b.membership_id
                        and public.massage_phone_key(mm.client_phone) = public.massage_phone_key(b.client_phone));
  for m in select * from public.massage_memberships order by created_at, id loop
    v_key := public.massage_phone_key(m.client_phone);
    if v_key is null then continue; end if;
    select count(*) into v_spent from public.massage_bookings b
     where b.membership_id = m.id and b.status = 'confirmed' and b.date < v_today;
    v_free := greatest(0, m.total - v_spent);
    select coalesce(array_agg(b.id order by b.date, b.start_time, b.id), '{}') into v_ahead
      from public.massage_bookings b
     where b.status = 'confirmed' and b.date >= v_today and not b.gift
       and public.massage_phone_key(b.client_phone) = v_key
       and not (b.id = any (v_taken)) and not b.membership_opt_out
       and (b.membership_id = m.id or (b.membership_id is null and b.date >= m.start_date));
    v_take := v_ahead[1:v_free];
    v_taken := v_taken || v_take;
    update public.massage_bookings set membership = true, membership_id = m.id
     where id = any (v_take) and (membership_id is distinct from m.id or not membership);
    update public.massage_bookings set membership = false, membership_id = null
     where id = any (v_ahead) and not (id = any (v_take)) and membership_id = m.id;
    update public.massage_memberships set used = v_spent + cardinality(v_take)
     where id = m.id and used is distinct from v_spent + cardinality(v_take);
  end loop;
end;
$$;

-- 7) Подарочные массажи ----------------------------------------------------------------
-- Абонементы клиента, с которых можно списать массаж на дату. Отхоженный
-- («Закончился» по остатку тренировок) — годится, пока не вышел его срок.
create or replace function public.massage_gift_sources(p_client uuid, p_date date)
returns setof public.client_memberships language sql stable security definer set search_path = public as $$
  select cm.* from public.client_memberships cm
   where cm.client_id = p_client and cm.massages_left > 0
     and (cm.status in ('active', 'frozen', 'pending') or (cm.status = 'expired' and cm.ends_at is not null))
     and (cm.ends_at is null or cm.ends_at >= p_date)
   order by array_position(array['active', 'expired', 'frozen', 'pending'], cm.status),
            cm.ends_at nulls last, cm.created_at
$$;

create or replace function public.massage_gift_left(p_client uuid, p_date date default null)
returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(massages_left), 0)::int
    from public.massage_gift_sources(p_client, coalesce(p_date, public.massage_today()))
$$;

create or replace function public.massage_gift_take(p_client uuid, p_date date)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if p_client is null then
    raise exception 'Подарочный массаж — из абонемента клуба: выберите карточку клиента';
  end if;
  -- Обе записи одного клиента идут по очереди: последний массаж не спишут дважды.
  perform 1 from public.clients where id = p_client for update;
  select id into v_id from public.massage_gift_sources(p_client, p_date) limit 1;
  if v_id is null then
    raise exception 'У клиента нет подарочных массажей на эту дату';
  end if;
  update public.client_memberships set massages_left = massages_left - 1 where id = v_id;
  return v_id;
end;
$$;

-- Запись перестала быть подарочной или отменена — массаж возвращается.
-- Удалённая запись — тоже. Одно место на все пути (портал, витрина, прежняя
-- админка, отмена из письма).
create or replace function public.massage_bookings_gift_return()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.gift_membership_id is not null and old.status = 'confirmed' then
      update public.client_memberships set massages_left = massages_left + 1 where id = old.gift_membership_id;
    end if;
    return old;
  end if;
  if new.status = 'cancelled' and old.status = 'confirmed' or (old.gift and not new.gift) then
    -- Ссылку уже сняли (абонемент удаляют) — возвращать некуда.
    if new.gift_membership_id is not null and old.gift_membership_id is not null and old.status = 'confirmed' then
      update public.client_memberships set massages_left = massages_left + 1 where id = old.gift_membership_id;
    end if;
    new.gift_membership_id := null;
  end if;
  return new;
end;
$$;
drop trigger if exists massage_bookings_gift_return on public.massage_bookings;
create trigger massage_bookings_gift_return before update or delete on public.massage_bookings
  for each row execute function public.massage_bookings_gift_return();

-- Абонемент клуба вернули или удалили — будущие подарочные записи по нему
-- становятся обычными (клиент платит сам), прошедшие остаются подарочными.
create or replace function public.client_memberships_massage_release()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and not (new.status = 'refunded' and old.status is distinct from 'refunded') then
    return null;
  end if;
  update public.massage_bookings
     set gift = false, gift_membership_id = case when tg_op = 'DELETE' then null else gift_membership_id end
   where gift_membership_id = old.id and status = 'confirmed' and date >= public.massage_today();
  return case when tg_op = 'DELETE' then old end;
end;
$$;
drop trigger if exists client_memberships_massage_release_au on public.client_memberships;
create trigger client_memberships_massage_release_au after update of status on public.client_memberships
  for each row execute function public.client_memberships_massage_release();
drop trigger if exists client_memberships_massage_release_bd on public.client_memberships;
create trigger client_memberships_massage_release_bd before delete on public.client_memberships
  for each row execute function public.client_memberships_massage_release();

-- Запись: снимок цены и ставки, карточка клиента клуба.
create or replace function public.massage_bookings_bi()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.price is null then
    new.price := coalesce((select price from public.massage_services where id = new.service_id), 0);
  end if;
  if new.payout is null then
    new.payout := public.massage_rate(new.specialist_id);
  end if;
  if new.client_id is null then
    new.client_id := public.massage_match_client(new.client_phone, new.client_email);
  end if;
  return new;
end;
$$;
drop trigger if exists massage_bookings_bi on public.massage_bookings;
create trigger massage_bookings_bi before insert on public.massage_bookings
  for each row execute function public.massage_bookings_bi();

-- 8) Документ прежнего вида для Worker'а ----------------------------------------------
create or replace function public.massage_doc()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'version', 1,
    'users', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', id, 'role', role, 'username', username, 'name', name, 'email', email, 'salt', salt,
        'passwordHash', password_hash, 'specialistId', specialist_id,
        'createdAt', public.massage_ms(created_at))) order by sort_order, created_at), '[]')
      from public.massage_users),
    'brand', (select jsonb_build_object('name', brand_name, 'address', brand_address,
        'avatar', brand_avatar, 'banner', brand_banner) from public.massage_settings where id),
    'settings', (select jsonb_strip_nulls(jsonb_build_object('minLeadMinutes', min_lead_minutes, 'rooms', rooms,
        'phone', phone, 'whatsapp', whatsapp, 'payoutPerSession', payout_per_session))
      from public.massage_settings where id),
    'notifyEmails', (select to_jsonb(notify_emails) from public.massage_settings where id),
    'services', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'description', description,
        'durationMin', duration_min, 'price', price, 'image', image,
        'createdAt', public.massage_ms(created_at)) order by sort_order, created_at), '[]')
      from public.massage_services where deleted_at is null),
    'specialists', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'firstName', first_name,
        'lastName', last_name, 'role', role, 'bio', bio, 'avatar', avatar, 'serviceIds', to_jsonb(service_ids),
        'createdAt', public.massage_ms(created_at)) || jsonb_strip_nulls(jsonb_build_object('email', email,
        'payoutPerSession', payout_per_session, 'inactive', nullif(inactive, false)))
        order by sort_order, created_at), '[]')
      from public.massage_specialists where deleted_at is null),
    'schedules', (select coalesce(jsonb_agg(jsonb_build_object('specialistId', specialist_id, 'date', date,
        'windows', windows, 'breaks', breaks) order by date, specialist_id), '[]')
      from public.massage_days),
    'bookings', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', id, 'specialistId', specialist_id, 'serviceId', service_id, 'date', date,
        'start', start_time, 'end', end_time, 'status', status,
        'cancelledAt', public.massage_ms(cancelled_at),
        'clientName', client_name, 'clientPhone', client_phone, 'clientEmail', client_email,
        'comment', comment, 'consent', nullif(consent, false), 'lang', lang, 'source', source,
        'reminderSentAt', public.massage_ms(reminder_sent_at),
        'reviewRequestSentAt', public.massage_ms(review_request_sent_at),
        'reviewSubmittedAt', public.massage_ms(review_submitted_at),
        'paidAt', public.massage_ms(paid_at),
        -- Подарочный для прежней системы — «клиент не платит», и автоматика
        -- абонементов NEBA его не трогает.
        'gift', nullif(gift, false),
        'membership', nullif(membership or gift, false),
        'membershipId', membership_id,
        'membershipOptOut', nullif(membership_opt_out or gift, false),
        'createdAt', public.massage_ms(created_at))) order by created_at, id), '[]')
      from public.massage_bookings),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'specialistId', specialist_id,
        'authorName', author_name, 'rating', rating, 'text', text, 'date', date, 'avatar', avatar,
        'createdAt', public.massage_ms(created_at)) order by created_at, id), '[]')
      from public.massage_reviews),
    'clientInvites', (select coalesce(jsonb_agg(jsonb_build_object('email', email,
        'lastAt', public.massage_ms(last_at), 'count', count) order by last_at), '[]')
      from public.massage_invites),
    'memberships', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', id,
        'clientName', client_name, 'clientPhone', client_phone, 'total', total, 'used', used, 'note', note,
        'startDate', start_date, 'createdAt', public.massage_ms(created_at))) order by created_at, id), '[]')
      from public.massage_memberships)
  )
$$;

-- Записи из документа: новые — добавить, изменённые — обновить. Записи,
-- которых в документе нет, не удаляются никогда.
create or replace function public.massage_put_bookings(p jsonb, p_only_new boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.massage_bookings as t (
    id, specialist_id, service_id, date, start_time, end_time, status, cancelled_at,
    client_name, client_phone, client_email, comment, consent, lang, source,
    reminder_sent_at, review_request_sent_at, review_submitted_at, paid_at,
    membership, membership_id, membership_opt_out, created_at)
  select b ->> 'id', b ->> 'specialistId', b ->> 'serviceId', (b ->> 'date')::date, b ->> 'start', b ->> 'end',
         case when b ->> 'status' = 'cancelled' then 'cancelled' else 'confirmed' end,
         public.massage_ts(b -> 'cancelledAt'),
         b ->> 'clientName', b ->> 'clientPhone', b ->> 'clientEmail', b ->> 'comment',
         coalesce((b ->> 'consent')::boolean, false), b ->> 'lang',
         -- Согласие ставит только клиент на витрине — по нему и отличаем.
         case when b ->> 'source' in ('site', 'admin', 'portal', 'app') then b ->> 'source'
              when (b ->> 'consent')::boolean then 'site' else 'admin' end,
         public.massage_ts(b -> 'reminderSentAt'), public.massage_ts(b -> 'reviewRequestSentAt'),
         public.massage_ts(b -> 'reviewSubmittedAt'), public.massage_ts(b -> 'paidAt'),
         coalesce((b ->> 'membership')::boolean, false), b ->> 'membershipId',
         coalesce((b ->> 'membershipOptOut')::boolean, false),
         coalesce(public.massage_ts(b -> 'createdAt'), now())
    from jsonb_array_elements(coalesce(p, '[]')) b
   where not exists (select 1 from public.massage_bookings x where x.id = b ->> 'id');
  if p_only_new then return; end if;

  update public.massage_bookings t
     set status = d.status, cancelled_at = d.cancelled_at,
         reminder_sent_at = d.reminder_sent_at, review_request_sent_at = d.review_request_sent_at,
         review_submitted_at = d.review_submitted_at, paid_at = d.paid_at,
         -- Подарочной запись остаётся, пока в прежней админке не сняли метку.
         gift = t.gift and d.membership,
         membership = case when t.gift then false else d.membership end,
         membership_id = case when t.gift then null else d.membership_id end,
         membership_opt_out = case when t.gift and d.membership then t.membership_opt_out else d.opt_out end
    from (
      select b ->> 'id' as id,
             case when b ->> 'status' = 'cancelled' then 'cancelled' else 'confirmed' end as status,
             public.massage_ts(b -> 'cancelledAt') as cancelled_at,
             public.massage_ts(b -> 'reminderSentAt') as reminder_sent_at,
             public.massage_ts(b -> 'reviewRequestSentAt') as review_request_sent_at,
             public.massage_ts(b -> 'reviewSubmittedAt') as review_submitted_at,
             public.massage_ts(b -> 'paidAt') as paid_at,
             coalesce((b ->> 'membership')::boolean, false) as membership,
             b ->> 'membershipId' as membership_id,
             coalesce((b ->> 'membershipOptOut')::boolean, false) as opt_out
        from jsonb_array_elements(coalesce(p, '[]')) b) d
   where d.id = t.id
     and (t.status, public.massage_ms(t.cancelled_at), public.massage_ms(t.reminder_sent_at),
          public.massage_ms(t.review_request_sent_at), public.massage_ms(t.review_submitted_at),
          public.massage_ms(t.paid_at), t.membership or t.gift, t.membership_id,
          t.membership_opt_out or t.gift)
         is distinct from
         (d.status, public.massage_ms(d.cancelled_at), public.massage_ms(d.reminder_sent_at),
          public.massage_ms(d.review_request_sent_at), public.massage_ms(d.review_submitted_at),
          public.massage_ms(d.paid_at), d.membership, d.membership_id, d.opt_out);
end;
$$;

create or replace function public.massage_put_doc(p jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if jsonb_typeof(p -> 'brand') = 'object' then
    update public.massage_settings
       set brand_name = coalesce(nullif(p #> '{brand,name}', 'null'), brand_name),
           brand_address = coalesce(nullif(p #> '{brand,address}', 'null'), '{}'),
           brand_avatar = p #>> '{brand,avatar}', brand_banner = p #>> '{brand,banner}'
     where id;
  end if;
  if jsonb_typeof(p -> 'settings') = 'object' then
    update public.massage_settings
       set min_lead_minutes = coalesce((p #>> '{settings,minLeadMinutes}')::numeric::int, 0),
           rooms = greatest(1, coalesce((p #>> '{settings,rooms}')::numeric::int, 1)),
           phone = nullif(p #>> '{settings,phone}', ''), whatsapp = nullif(p #>> '{settings,whatsapp}', ''),
           payout_per_session = coalesce((p #>> '{settings,payoutPerSession}')::numeric, 40)
     where id;
  end if;

  insert into public.massage_users as t (id, role, username, name, email, salt, password_hash, specialist_id, sort_order, created_at)
  select u ->> 'id', coalesce(u ->> 'role', 'staff'), coalesce(u ->> 'username', ''), coalesce(u ->> 'name', ''),
         nullif(u ->> 'email', ''), u ->> 'salt', u ->> 'passwordHash', nullif(u ->> 'specialistId', ''), n,
         coalesce(public.massage_ts(u -> 'createdAt'), now())
    from jsonb_array_elements(coalesce(p -> 'users', '[]')) with ordinality x(u, n)
  on conflict (id) do update set role = excluded.role, username = excluded.username, name = excluded.name,
    email = excluded.email, salt = excluded.salt, password_hash = excluded.password_hash,
    specialist_id = excluded.specialist_id, sort_order = excluded.sort_order;
  delete from public.massage_users t
   where not exists (select 1 from jsonb_array_elements(coalesce(p -> 'users', '[]')) u where u ->> 'id' = t.id);

  insert into public.massage_services as t (id, name, description, duration_min, price, image, sort_order, created_at)
  select s ->> 'id', coalesce(s -> 'name', '{}'), coalesce(s -> 'description', '{}'),
         least(720, greatest(5, coalesce((s ->> 'durationMin')::numeric::int, 60))),
         greatest(0, coalesce((s ->> 'price')::numeric, 0)), s ->> 'image', n,
         coalesce(public.massage_ts(s -> 'createdAt'), now())
    from jsonb_array_elements(coalesce(p -> 'services', '[]')) with ordinality x(s, n)
  on conflict (id) do update set name = excluded.name, description = excluded.description,
    duration_min = excluded.duration_min, price = excluded.price, image = excluded.image,
    sort_order = excluded.sort_order, deleted_at = null;
  update public.massage_services t set deleted_at = now()
   where deleted_at is null
     and not exists (select 1 from jsonb_array_elements(coalesce(p -> 'services', '[]')) s where s ->> 'id' = t.id);

  insert into public.massage_specialists as t (id, first_name, last_name, role, bio, email, avatar, service_ids,
    payout_per_session, inactive, sort_order, created_at)
  select s ->> 'id', coalesce(s -> 'firstName', '{}'), coalesce(s -> 'lastName', '{}'), coalesce(s -> 'role', '{}'),
         coalesce(s -> 'bio', '{}'), nullif(s ->> 'email', ''), s ->> 'avatar',
         array(select jsonb_array_elements_text(coalesce(s -> 'serviceIds', '[]'))),
         (s ->> 'payoutPerSession')::numeric, coalesce((s ->> 'inactive')::boolean, false), n,
         coalesce(public.massage_ts(s -> 'createdAt'), now())
    from jsonb_array_elements(coalesce(p -> 'specialists', '[]')) with ordinality x(s, n)
  on conflict (id) do update set first_name = excluded.first_name, last_name = excluded.last_name,
    role = excluded.role, bio = excluded.bio, email = excluded.email, avatar = excluded.avatar,
    service_ids = excluded.service_ids, payout_per_session = excluded.payout_per_session,
    inactive = excluded.inactive, sort_order = excluded.sort_order, deleted_at = null;
  update public.massage_specialists t set deleted_at = now()
   where deleted_at is null
     and not exists (select 1 from jsonb_array_elements(coalesce(p -> 'specialists', '[]')) s where s ->> 'id' = t.id);

  -- Дни с пустыми окнами и перерывами не храним: это выходной.
  with days as (
    select distinct on (d ->> 'specialistId', d ->> 'date')
           d ->> 'specialistId' as specialist_id, (d ->> 'date')::date as date,
           public.massage_ranges(d -> 'windows') as windows, public.massage_ranges(d -> 'breaks') as breaks
      from jsonb_array_elements(coalesce(p -> 'schedules', '[]')) d
     where exists (select 1 from public.massage_specialists s where s.id = d ->> 'specialistId')
  ), gone as (
    delete from public.massage_days t
     where not exists (select 1 from days d where d.specialist_id = t.specialist_id and d.date = t.date
                          and (d.windows <> '[]' or d.breaks <> '[]'))
  )
  insert into public.massage_days as t (specialist_id, date, windows, breaks)
  select * from days where windows <> '[]' or breaks <> '[]'
  on conflict (specialist_id, date) do update set windows = excluded.windows, breaks = excluded.breaks;

  -- Абонементы — до записей. Сумму продажи прежняя админка не знает — не трогаем.
  insert into public.massage_memberships as t (id, client_name, client_phone, total, used, note, start_date, created_at)
  select m ->> 'id', m ->> 'clientName', coalesce(m ->> 'clientPhone', ''),
         least(1000, greatest(1, coalesce((m ->> 'total')::numeric::int, 1))), coalesce((m ->> 'used')::numeric::int, 0),
         m ->> 'note', coalesce((m ->> 'startDate')::date, public.massage_today()),
         coalesce(public.massage_ts(m -> 'createdAt'), now())
    from jsonb_array_elements(coalesce(p -> 'memberships', '[]')) m
  on conflict (id) do update set client_name = excluded.client_name, client_phone = excluded.client_phone,
    total = excluded.total, note = excluded.note;
  delete from public.massage_memberships t
   where not exists (select 1 from jsonb_array_elements(coalesce(p -> 'memberships', '[]')) m where m ->> 'id' = t.id);

  perform public.massage_put_bookings(p -> 'bookings', false);

  insert into public.massage_reviews as t (id, specialist_id, author_name, rating, text, date, avatar, created_at)
  select r ->> 'id', r ->> 'specialistId', coalesce(r ->> 'authorName', ''),
         least(5, greatest(1, round((r ->> 'rating')::numeric)::int)), coalesce(r ->> 'text', ''),
         coalesce((r ->> 'date')::date, public.massage_today()), r ->> 'avatar',
         coalesce(public.massage_ts(r -> 'createdAt'), now())
    from jsonb_array_elements(coalesce(p -> 'reviews', '[]')) r
  on conflict (id) do update set specialist_id = excluded.specialist_id, author_name = excluded.author_name,
    rating = excluded.rating, text = excluded.text, date = excluded.date, avatar = excluded.avatar;
  delete from public.massage_reviews t
   where not exists (select 1 from jsonb_array_elements(coalesce(p -> 'reviews', '[]')) r where r ->> 'id' = t.id);

  insert into public.massage_invites as t (email, last_at, count)
  select lower(btrim(i ->> 'email')), coalesce(public.massage_ts(i -> 'lastAt'), now()), coalesce((i ->> 'count')::numeric::int, 1)
    from jsonb_array_elements(coalesce(p -> 'clientInvites', '[]')) i
   where coalesce(btrim(i ->> 'email'), '') <> ''
  on conflict (email) do update set last_at = greatest(t.last_at, excluded.last_at), count = greatest(t.count, excluded.count);

  -- Ставку могли поменять в прежней админке.
  perform public.massage_rates_refresh();
  perform public.massage_apply_memberships();
end;
$$;

-- 9) Функции Worker'а ------------------------------------------------------------------
-- Открыты anon (Worker ходит с публичным ключом), пускает только ключ Worker'а.
create or replace function public.massage_sync_auth(p_key text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_hash text;
begin
  select worker_key_hash into v_hash from public.massage_state where id;
  if v_hash is null or length(coalesce(p_key, '')) < 32
     or encode(sha256(convert_to(p_key, 'UTF8')), 'hex') <> v_hash then
    raise exception using errcode = '42501', message = 'massage: неверный ключ';
  end if;
end;
$$;

create or replace function public.massage_sync_get(p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.massage_state%rowtype;
begin
  perform public.massage_sync_auth(p_key);
  select * into v from public.massage_state where id;
  if v.worker_seen_at is null or v.worker_seen_at < now() - interval '5 minutes' then
    -- Занято записью — отметим в другой раз, чтение не ждёт.
    update public.massage_state set worker_seen_at = now()
     where id and exists (select 1 from public.massage_state where id for update skip locked);
  end if;
  if v.ready_at is null then return jsonb_build_object('ready', false); end if;
  return jsonb_build_object('ready', true, 'version', v.version, 'data', public.massage_doc());
end;
$$;

-- Перенос data.json — один раз; второй вызов ничего не делает.
create or replace function public.massage_sync_import(p_key text, p_doc jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ready timestamptz;
begin
  perform public.massage_sync_auth(p_key);
  select ready_at into v_ready from public.massage_state where id for update;
  if v_ready is not null then return jsonb_build_object('ok', true, 'already', true); end if;
  -- Не прочитался файл — лучше ошибка, чем пустая база вместо данных.
  if jsonb_array_length(coalesce(p_doc -> 'users', '[]')) = 0
     or jsonb_array_length(coalesce(p_doc -> 'specialists', '[]')) = 0 then
    raise exception 'massage: в переносимых данных нет сотрудников или массажистов';
  end if;
  perform public.massage_put_doc(p_doc);
  update public.massage_state set ready_at = now() where id;
  return jsonb_build_object('ok', true, 'bookings', (select count(*) from public.massage_bookings));
end;
$$;

create or replace function public.massage_sync_put(p_key text, p_version bigint, p_doc jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.massage_state%rowtype;
begin
  perform public.massage_sync_auth(p_key);
  select * into v from public.massage_state where id for update;
  if v.ready_at is null then raise exception 'massage: данные ещё не перенесены'; end if;
  if v.version <> p_version then return jsonb_build_object('conflict', true); end if;
  perform public.massage_put_doc(p_doc);
  return jsonb_build_object('ok', true, 'version', (select version from public.massage_state where id));
end;
$$;

-- На сайте записались в момент переноса, уже после чтения data.json: добавить
-- записи, которых у нас нет.
create or replace function public.massage_sync_missing(p_key text, p_bookings jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_before int;
begin
  perform public.massage_sync_auth(p_key);
  perform 1 from public.massage_state where id for update;
  select count(*) into v_before from public.massage_bookings;
  perform public.massage_put_bookings(p_bookings, true);
  perform public.massage_apply_memberships();
  return (select count(*) from public.massage_bookings) - v_before;
end;
$$;

-- Взять события портала в работу; не доделанные за 5 минут отдаются снова.
create or replace function public.massage_sync_events(p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
begin
  perform public.massage_sync_auth(p_key);
  with pick as (
    select id from public.massage_events
     where done_at is null and (claimed_at is null or claimed_at < now() - interval '5 minutes')
       and created_at > now() - interval '1 day'
     order by id limit 20 for update skip locked
  ), upd as (
    update public.massage_events e set claimed_at = now() from pick where e.id = pick.id returning e.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'bookingId', booking_id,
           'payload', payload, 'note', note) order by id), '[]') into v from upd;
  return v;
end;
$$;

create or replace function public.massage_sync_events_done(p_key text, p_ids bigint[])
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.massage_sync_auth(p_key);
  update public.massage_events set done_at = now() where id = any (p_ids);
  delete from public.massage_events where created_at < now() - interval '90 days';
end;
$$;

-- 10) Функции портала --------------------------------------------------------------------
create or replace function public.massage_need(p_right text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (case when p_right = 'massage.manage' then public.auth_massage_can_manage()
               else public.auth_massage_can_view() end) then
    raise exception using errcode = '42501', message = 'Нет доступа к разделу «Массаж»';
  end if;
  -- Одна правка за раз: проверка «свободно ли время» и запись — без гонок.
  perform 1 from public.massage_state where id for update;
  if (select ready_at from public.massage_state where id) is null then
    raise exception 'Массаж ещё не подключён к порталу — «Массаж» → «Настройки» → «Подключение»';
  end if;
end;
$$;

create or replace function public.massage_me()
returns text language sql stable security definer set search_path = public as $$
  select nullif(btrim(full_name), '') from public.profiles where id = auth.uid()
$$;

create or replace function public.massage_event(p_kind text, p_booking text, p_note text, p_payload jsonb default '{}')
returns void language sql security definer set search_path = public as $$
  insert into public.massage_events (kind, booking_id, note, payload) values (p_kind, p_booking, p_note, p_payload)
$$;

create or replace function public.massage_is_future(b public.massage_bookings)
returns boolean language sql stable set search_path = public as $$
  select (b.date + make_interval(mins => public.massage_min(b.start_time))) > (now() at time zone 'Asia/Tbilisi')
$$;

create or replace function public.massage_status()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v public.massage_state%rowtype;
begin
  if not public.auth_massage_can_view() then return null; end if;
  select * into v from public.massage_state where id;
  return jsonb_build_object('ready', v.ready_at is not null, 'ready_at', v.ready_at,
    'has_key', v.worker_key_hash is not null, 'key_at', v.worker_key_at, 'key_by', v.worker_key_by,
    'seen_at', v.worker_seen_at, 'manage', public.auth_massage_can_manage(),
    'can_connect', public.massage_has(auth.uid(), 'portal.admin'),
    'events_open', (select count(*) from public.massage_events where done_at is null and created_at > now() - interval '1 day'));
end;
$$;

-- Ключ Worker'а: показывается один раз, в базе — только хэш. Прежний перестаёт
-- действовать.
create or replace function public.massage_worker_key_create()
returns text language plpgsql security definer set search_path = public as $$
declare
  v_key text := 'mk_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not public.massage_has(auth.uid(), 'portal.admin') then
    raise exception using errcode = '42501', message = 'Ключ создаёт только суперадминистратор';
  end if;
  update public.massage_state
     set worker_key_hash = encode(sha256(convert_to(v_key, 'UTF8')), 'hex'),
         worker_key_at = now(), worker_key_by = public.massage_me(), worker_seen_at = null
   where id;
  return v_key;
end;
$$;

create or replace function public.massage_booking_create(p jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_problem text;
  v_dur int;
  v_date date := (p ->> 'date')::date;
  v_client uuid := (p ->> 'client_id')::uuid;
  v_gift boolean := coalesce((p ->> 'gift')::boolean, false);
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
    client_name, client_phone, client_email, comment, lang, source, client_id, gift, gift_membership_id, created_by_name)
  values (p ->> 'specialist_id', p ->> 'service_id', v_date, p ->> 'start',
    public.massage_hhmm(public.massage_min(p ->> 'start') + v_dur),
    left(nullif(btrim(p ->> 'client_name'), ''), 200), left(nullif(btrim(p ->> 'client_phone'), ''), 60),
    left(nullif(lower(btrim(p ->> 'client_email')), ''), 200), left(nullif(btrim(p ->> 'comment'), ''), 1000),
    case when p ->> 'lang' in ('en', 'ka', 'ru') then p ->> 'lang' end, 'portal', v_client,
    v_gift, case when v_gift then public.massage_gift_take(v_client, v_date) end, public.massage_me())
  returning * into b;
  perform public.massage_apply_memberships();
  -- Запись задним числом — для учёта: писем о ней не шлём.
  perform public.massage_event(case when public.massage_is_future(b) then 'created' else 'data' end, b.id,
    public.massage_booking_note('Новая запись (из портала)', b));
  return b.id;
end;
$$;

create or replace function public.massage_booking_get(p_id text)
returns public.massage_bookings language plpgsql security definer set search_path = public as $$
declare
  b public.massage_bookings;
begin
  select * into b from public.massage_bookings where id = p_id for update;
  if b.id is null then raise exception 'Запись не найдена'; end if;
  return b;
end;
$$;

create or replace function public.massage_booking_cancel(p_id text)
returns void language plpgsql security definer set search_path = public as $$
declare
  b public.massage_bookings;
begin
  perform public.massage_need('massage.view');
  b := public.massage_booking_get(p_id);
  if b.status = 'cancelled' then return; end if;
  update public.massage_bookings set status = 'cancelled', cancelled_at = now(), cancelled_by_name = public.massage_me()
   where id = p_id;
  perform public.massage_apply_memberships();
  perform public.massage_event(case when public.massage_is_future(b) then 'cancelled' else 'data' end, b.id,
    public.massage_booking_note('Отмена записи', b));
end;
$$;

-- Перенос: другое время, массажист или услуга. Напоминание придёт заново.
create or replace function public.massage_booking_move(p_id text, p_specialist text, p_service text, p_date date, p_start text)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.massage_bookings;
  b public.massage_bookings;
  v_problem text;
  v_dur int;
begin
  perform public.massage_need('massage.view');
  o := public.massage_booking_get(p_id);
  if o.status = 'cancelled' then raise exception 'Запись отменена — создайте новую'; end if;
  if (o.specialist_id, o.service_id, o.date, o.start_time) = (p_specialist, p_service, p_date, p_start) then return; end if;
  v_problem := public.massage_slot_problem(p_specialist, p_service, p_date, p_start, p_id);
  if v_problem is not null then raise exception '%', v_problem; end if;
  if o.gift and o.gift_membership_id is not null and exists (
      select 1 from public.client_memberships where id = o.gift_membership_id and ends_at < p_date) then
    raise exception 'Абонемент с подарочным массажем закончится раньше этой даты';
  end if;
  select duration_min into v_dur from public.massage_services where id = p_service;
  update public.massage_bookings
     set specialist_id = p_specialist, service_id = p_service, date = p_date, start_time = p_start,
         end_time = public.massage_hhmm(public.massage_min(p_start) + v_dur),
         price = case when o.service_id = p_service then o.price
                      else (select price from public.massage_services where id = p_service) end,
         payout = case when o.specialist_id = p_specialist then o.payout else public.massage_rate(p_specialist) end,
         reminder_sent_at = null, review_request_sent_at = null
   where id = p_id returning * into b;
  perform public.massage_apply_memberships();
  perform public.massage_event(case when public.massage_is_future(b) then 'moved' else 'data' end, b.id,
    public.massage_booking_note('Перенос записи', b),
    jsonb_build_object('oldSpecialistId', o.specialist_id, 'oldDate', o.date, 'oldStart', o.start_time));
end;
$$;

-- Контакты, комментарий и карточка клиента.
create or replace function public.massage_booking_update(p_id text, p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.massage_bookings;
  v_client uuid;
begin
  perform public.massage_need('massage.view');
  o := public.massage_booking_get(p_id);
  v_client := case when p ? 'client_id' then (p ->> 'client_id')::uuid else o.client_id end;
  if o.gift and v_client is distinct from o.client_id then
    raise exception 'Запись подарочная — сначала смените оплату, потом клиента';
  end if;
  update public.massage_bookings
     set client_name = case when p ? 'client_name' then left(nullif(btrim(p ->> 'client_name'), ''), 200) else client_name end,
         client_phone = case when p ? 'client_phone' then left(nullif(btrim(p ->> 'client_phone'), ''), 60) else client_phone end,
         client_email = case when p ? 'client_email' then left(nullif(lower(btrim(p ->> 'client_email')), ''), 200) else client_email end,
         comment = case when p ? 'comment' then left(nullif(btrim(p ->> 'comment'), ''), 1000) else comment end,
         client_id = v_client
   where id = p_id;
  perform public.massage_apply_memberships();
  perform public.massage_event('data', p_id, 'Запись изменена');
end;
$$;

-- Чем оплачен сеанс: self — клиент платит сам, membership — абонемент на
-- массаж, gift — подарочный из абонемента клуба.
create or replace function public.massage_booking_set_kind(p_id text, p_kind text)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.massage_bookings;
  v_client uuid;
  v_cm uuid;
  v_m text;
begin
  perform public.massage_need('massage.view');
  o := public.massage_booking_get(p_id);
  if o.status = 'cancelled' then raise exception 'Запись отменена'; end if;
  if p_kind = (case when o.gift then 'gift' when o.membership then 'membership' else 'self' end) then return; end if;
  if p_kind = 'gift' then
    v_client := coalesce(o.client_id, public.massage_match_client(o.client_phone, o.client_email));
    v_cm := public.massage_gift_take(v_client, o.date);
    update public.massage_bookings
       set gift = true, gift_membership_id = v_cm, client_id = v_client, membership = false, membership_id = null,
           membership_opt_out = false, client_paid_at = null, client_paid_amount = null, client_payment_method = null
     where id = p_id;
  elsif p_kind = 'membership' then
    select id into v_m from public.massage_memberships
     where public.massage_phone_key(client_phone) = public.massage_phone_key(o.client_phone) and total > used
     order by created_at limit 1;
    update public.massage_bookings
       set gift = false, membership = true, membership_id = v_m, membership_opt_out = false,
           client_paid_at = null, client_paid_amount = null, client_payment_method = null
     where id = p_id;
  elsif p_kind = 'self' then
    -- Сняли руками — автоматика абонементов запись больше не трогает.
    update public.massage_bookings set gift = false, membership = false, membership_id = null, membership_opt_out = true
     where id = p_id;
  else
    raise exception 'Неизвестный вид оплаты';
  end if;
  perform public.massage_apply_memberships();
  perform public.massage_event('data', p_id, 'Запись: оплата изменена');
end;
$$;

-- Оплата клиента (p_method null — снять отметку).
create or replace function public.massage_booking_client_paid(p_id text, p_method text, p_amount numeric default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.massage_bookings;
begin
  perform public.massage_need('massage.view');
  o := public.massage_booking_get(p_id);
  if o.status = 'cancelled' then raise exception 'Запись отменена'; end if;
  if p_method is not null and (o.gift or o.membership) then
    raise exception 'Клиент за этот сеанс не платит';
  end if;
  update public.massage_bookings
     set client_payment_method = p_method,
         client_paid_amount = case when p_method is null then null else coalesce(p_amount, o.price) end,
         client_paid_at = case when p_method is null then null else coalesce(o.client_paid_at, now()) end
   where id = p_id;
end;
$$;

-- Выплата массажисту — одной или многим записям сразу.
create or replace function public.massage_bookings_payout(p_ids text[], p_paid boolean)
returns int language plpgsql security definer set search_path = public as $$
declare
  n int;
begin
  perform public.massage_need('massage.view');
  update public.massage_bookings set paid_at = case when p_paid then now() end
   where id = any (p_ids) and status = 'confirmed' and (paid_at is not null) <> p_paid;
  get diagnostics n = row_count;
  if n > 0 then perform public.massage_event('data', null, 'Выплаты массажистам: отметки изменены'); end if;
  return n;
end;
$$;

-- Расписание: только переданные дни. Пустой день — выходной. Записи, которые
-- окажутся вне рабочих часов, не отменяются — их число возвращается.
create or replace function public.massage_days_save(p_days jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare
  d jsonb;
  v_w jsonb;
  v_b jsonb;
  v_out int := 0;
begin
  perform public.massage_need('massage.view');
  if jsonb_array_length(p_days) > 400 then raise exception 'Слишком много дней за раз'; end if;
  for d in select * from jsonb_array_elements(p_days) loop
    if not exists (select 1 from public.massage_specialists where id = d ->> 'specialist_id' and deleted_at is null) then
      raise exception 'Массажист не найден';
    end if;
    v_w := public.massage_ranges(d -> 'windows');
    v_b := public.massage_ranges(d -> 'breaks');
    if v_w = '[]' then
      delete from public.massage_days where specialist_id = d ->> 'specialist_id' and date = (d ->> 'date')::date;
    else
      insert into public.massage_days (specialist_id, date, windows, breaks)
      values (d ->> 'specialist_id', (d ->> 'date')::date, v_w, v_b)
      on conflict (specialist_id, date) do update set windows = excluded.windows, breaks = excluded.breaks;
    end if;
    select v_out + count(*) into v_out from public.massage_bookings b
     where b.specialist_id = d ->> 'specialist_id' and b.date = (d ->> 'date')::date and b.status = 'confirmed'
       and not exists (select 1 from jsonb_array_elements(v_w) w
             where w ->> 'start' <= b.start_time and b.end_time <= w ->> 'end');
  end loop;
  perform public.massage_event('data', null, 'Расписание массажистов изменено');
  return v_out;
end;
$$;

create or replace function public.massage_membership_save(p jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_id text := nullif(p ->> 'id', '');
  v_total int := (p ->> 'total')::int;
  v_note text;
begin
  perform public.massage_need('massage.view');
  if public.massage_phone_key(p ->> 'client_phone') is null then raise exception 'Укажите телефон клиента'; end if;
  if v_total is null or v_total not between 1 and 1000 then raise exception 'Укажите количество посещений'; end if;
  if v_id is null then
    insert into public.massage_memberships (client_name, client_phone, total, note, price, payment_method, sold_on, created_by_name)
    values (left(nullif(btrim(p ->> 'client_name'), ''), 200), left(btrim(p ->> 'client_phone'), 60), v_total,
      left(nullif(btrim(p ->> 'note'), ''), 500), (p ->> 'price')::numeric, nullif(p ->> 'payment_method', ''),
      coalesce((p ->> 'sold_on')::date, public.massage_today()), public.massage_me())
    returning id into v_id;
    v_note := 'Новый абонемент';
  else
    update public.massage_memberships
       set client_name = left(nullif(btrim(p ->> 'client_name'), ''), 200), client_phone = left(btrim(p ->> 'client_phone'), 60),
           total = v_total, note = left(nullif(btrim(p ->> 'note'), ''), 500), price = (p ->> 'price')::numeric,
           payment_method = nullif(p ->> 'payment_method', ''), sold_on = coalesce((p ->> 'sold_on')::date, sold_on)
     where id = v_id;
    if not found then raise exception 'Абонемент не найден'; end if;
    v_note := 'Абонемент изменён';
  end if;
  perform public.massage_apply_memberships();
  perform public.massage_event('data', null, v_note || ': ' ||
    coalesce(nullif(btrim(p ->> 'client_name'), ''), 'клиент') || ' · посещений: ' || v_total);
  return v_id;
end;
$$;

create or replace function public.massage_membership_delete(p_id text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_name text;
begin
  perform public.massage_need('massage.view');
  delete from public.massage_memberships where id = p_id returning client_name into v_name;
  if not found then raise exception 'Абонемент не найден'; end if;
  perform public.massage_apply_memberships();
  perform public.massage_event('data', null, 'Абонемент удалён: ' || coalesce(v_name, 'клиент'));
end;
$$;

create or replace function public.massage_service_save(p jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_id text := nullif(p ->> 'id', '');
begin
  perform public.massage_need('massage.manage');
  if public.massage_text(p -> 'name') = '' then raise exception 'Укажите название услуги'; end if;
  if v_id is null then
    insert into public.massage_services (name, description, duration_min, price, image, sort_order)
    values (p -> 'name', coalesce(p -> 'description', '{}'), (p ->> 'duration_min')::int, (p ->> 'price')::numeric,
      p ->> 'image', (select coalesce(max(sort_order), 0) + 1 from public.massage_services))
    returning id into v_id;
    -- Новую услугу делают все действующие массажисты — как в прежней админке, убрать можно в их карточке.
    update public.massage_specialists set service_ids = service_ids || v_id where deleted_at is null and not inactive;
  else
    update public.massage_services
       set name = p -> 'name', description = coalesce(p -> 'description', '{}'),
           duration_min = (p ->> 'duration_min')::int, price = (p ->> 'price')::numeric, image = p ->> 'image'
     where id = v_id and deleted_at is null;
    if not found then raise exception 'Услуга не найдена'; end if;
  end if;
  perform public.massage_event('data', null, 'Услуга сохранена: ' || public.massage_text(p -> 'name'));
  return v_id;
end;
$$;

create or replace function public.massage_service_delete(p_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.massage_need('massage.manage');
  update public.massage_services set deleted_at = now() where id = p_id and deleted_at is null;
  update public.massage_specialists set service_ids = array_remove(service_ids, p_id) where p_id = any (service_ids);
  perform public.massage_event('data', null, 'Услуга удалена');
end;
$$;

create or replace function public.massage_specialist_save(p jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_id text := nullif(p ->> 'id', '');
  v_email text := nullif(lower(btrim(p ->> 'email')), '');
  v_services text[] := array(select jsonb_array_elements_text(coalesce(p -> 'service_ids', '[]')));
begin
  perform public.massage_need('massage.manage');
  if public.massage_text(p -> 'first_name') = '' then raise exception 'Укажите имя массажиста'; end if;
  if v_id is null then
    insert into public.massage_specialists (first_name, sort_order)
    values (p -> 'first_name', (select coalesce(max(sort_order), 0) + 1 from public.massage_specialists))
    returning id into v_id;
  end if;
  update public.massage_specialists
     set first_name = p -> 'first_name', last_name = coalesce(p -> 'last_name', '{}'), role = coalesce(p -> 'role', '{}'),
         bio = coalesce(p -> 'bio', '{}'), avatar = p ->> 'avatar', email = v_email, service_ids = v_services,
         payout_per_session = (p ->> 'payout_per_session')::numeric,
         inactive = coalesce((p ->> 'inactive')::boolean, false), trainer_id = (p ->> 'trainer_id')::uuid
   where id = v_id and deleted_at is null;
  if not found then raise exception 'Массажист не найден'; end if;
  -- Письма мастеру уходят на почту его учётки, а без неё — на почту карточки.
  update public.massage_users set email = v_email where specialist_id = v_id and email is distinct from v_email;
  perform public.massage_rates_refresh();
  perform public.massage_event('data', null, 'Массажист сохранён: ' || public.massage_text(p -> 'first_name'));
  return v_id;
end;
$$;

-- Новая ставка — сеансам, которые ещё впереди; проведённые не меняются.
create or replace function public.massage_rates_refresh()
returns void language sql security definer set search_path = public as $$
  update public.massage_bookings b set payout = public.massage_rate(b.specialist_id)
   where b.date >= public.massage_today() and b.status = 'confirmed' and b.paid_at is null
     and b.payout is distinct from public.massage_rate(b.specialist_id)
     and public.massage_is_future(b)
$$;

create or replace function public.massage_specialist_delete(p_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.massage_need('massage.manage');
  if exists (select 1 from public.massage_bookings where specialist_id = p_id) then
    raise exception 'У массажиста есть записи — деактивируйте его: история и выплаты сохранятся';
  end if;
  delete from public.massage_specialists where id = p_id;
  perform public.massage_event('data', null, 'Массажист удалён');
end;
$$;

create or replace function public.massage_reorder(p_what text, p_ids text[])
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.massage_need('massage.manage');
  if p_what = 'services' then
    update public.massage_services t set sort_order = array_position(p_ids, t.id) where t.id = any (p_ids);
  elsif p_what = 'specialists' then
    update public.massage_specialists t set sort_order = array_position(p_ids, t.id) where t.id = any (p_ids);
  end if;
  perform public.massage_event('data', null, 'Порядок изменён');
end;
$$;

create or replace function public.massage_review_save(p jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.massage_need('massage.manage');
  if btrim(coalesce(p ->> 'author_name', '')) = '' then raise exception 'Укажите имя автора'; end if;
  insert into public.massage_reviews as t (id, specialist_id, author_name, rating, text, date)
  values (coalesce(nullif(p ->> 'id', ''), replace(gen_random_uuid()::text, '-', '')), p ->> 'specialist_id',
    left(btrim(p ->> 'author_name'), 200), (p ->> 'rating')::int, left(btrim(coalesce(p ->> 'text', '')), 2000),
    coalesce((p ->> 'date')::date, public.massage_today()))
  on conflict (id) do update set specialist_id = excluded.specialist_id, author_name = excluded.author_name,
    rating = excluded.rating, text = excluded.text, date = excluded.date;
  perform public.massage_event('data', null, 'Отзыв сохранён');
end;
$$;

create or replace function public.massage_review_delete(p_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.massage_need('massage.manage');
  delete from public.massage_reviews where id = p_id;
  perform public.massage_event('data', null, 'Отзыв удалён');
end;
$$;

create or replace function public.massage_settings_save(p jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.massage_need('massage.manage');
  update public.massage_settings
     set brand_name = coalesce(p -> 'brand_name', brand_name), brand_address = coalesce(p -> 'brand_address', brand_address),
         brand_avatar = case when p ? 'brand_avatar' then p ->> 'brand_avatar' else brand_avatar end,
         brand_banner = case when p ? 'brand_banner' then p ->> 'brand_banner' else brand_banner end,
         phone = case when p ? 'phone' then nullif(btrim(p ->> 'phone'), '') else phone end,
         whatsapp = case when p ? 'whatsapp' then nullif(btrim(p ->> 'whatsapp'), '') else whatsapp end,
         min_lead_minutes = coalesce((p ->> 'min_lead_minutes')::int, min_lead_minutes),
         rooms = coalesce((p ->> 'rooms')::int, rooms),
         payout_per_session = coalesce((p ->> 'payout_per_session')::numeric, payout_per_session),
         notify_emails = case when p ? 'notify_emails' then array(
             select distinct lower(btrim(e)) from jsonb_array_elements_text(p -> 'notify_emails') e
              where btrim(e) ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') else notify_emails end
   where id;
  perform public.massage_rates_refresh();
  perform public.massage_event('data', null, 'Настройки записи изменены');
end;
$$;

-- Кому уходят письма о записях: сотрудники прежней админки (без паролей).
create or replace function public.massage_staff_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.auth_massage_can_manage() then return '[]'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'role', role, 'email', email,
            'specialist_id', specialist_id) order by sort_order), '[]') from public.massage_users);
end;
$$;

-- Приглашение вернуться: письмо шлёт Worker, не чаще раза в 14 дней.
create or replace function public.massage_invite(p_email text, p_name text, p_lang text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  perform public.massage_need('massage.manage');
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'Неверная почта'; end if;
  if exists (select 1 from public.massage_invites where email = v_email and last_at > now() - interval '14 days') then
    raise exception 'Этому клиенту приглашение уже отправляли за последние 14 дней';
  end if;
  insert into public.massage_invites as t (email) values (v_email)
  on conflict (email) do update set last_at = now(), count = t.count + 1;
  perform public.massage_event('invite', null, 'Приглашение вернуться: ' || coalesce(nullif(btrim(p_name), ''), 'клиент'),
    jsonb_build_object('email', v_email, 'name', left(coalesce(p_name, ''), 200),
      'lang', case when p_lang = 'ru' then 'ru' else 'en' end));
end;
$$;

-- Клиент клуба для записи: имя, телефон и сколько подарочных массажей осталось.
create or replace function public.massage_client_search(p_query text)
returns table (id uuid, name text, phone text, email text, gifts int)
language plpgsql stable security definer set search_path = public as $$
declare
  q text := btrim(coalesce(p_query, ''));
  v_digits text := regexp_replace(q, '\D', '', 'g');
begin
  if not public.auth_massage_can_view() or length(q) < 3 then return; end if;
  q := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
    select c.id, coalesce(nullif(btrim(concat_ws(' ', c.first_name, c.last_name)), ''), c.full_name), c.phone, c.email,
           public.massage_gift_left(c.id)
      from public.clients c join public.studios s on s.id = c.studio_id and s.format = 'packages'
     where (coalesce(c.last_name, '') || ' ' || coalesce(c.first_name, '') || ' ' || coalesce(c.full_name, '')) ilike q
        or concat_ws(' ', c.first_name, c.last_name) ilike q
        or c.email ilike q
        or (length(v_digits) >= 4 and regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') like '%' || v_digits || '%')
     order by 2 limit 12;
end;
$$;

-- Подарочные массажи: у кого есть и сколько (раздел «Абонементы») или по
-- переданным клиентам (карточка записи — и с нулём).
create or replace function public.massage_gifts(p_clients uuid[] default null)
returns table (client_id uuid, name text, phone text, email text, left_count int, used_count int, booked_count int, ends_at date)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.auth_massage_can_view() then return; end if;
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

-- 11) Права на функции: внутренние — никому, Worker'а — anon, портала — вошедшим ------
do $$
declare
  f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname as name from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public'
             and (p.proname like 'massage\_%' or p.proname in ('client_memberships_massages_fill', 'client_memberships_massage_release')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.name in ('massage_sync_get', 'massage_sync_import', 'massage_sync_put',
                  'massage_sync_missing', 'massage_sync_events', 'massage_sync_events_done') then
      execute format('grant execute on function %s to anon', f.sig);
    elsif f.name in ('massage_status', 'massage_worker_key_create', 'massage_booking_create', 'massage_booking_cancel',
                     'massage_booking_move', 'massage_booking_update', 'massage_booking_set_kind',
                     'massage_booking_client_paid', 'massage_bookings_payout', 'massage_days_save',
                     'massage_membership_save', 'massage_membership_delete', 'massage_service_save',
                     'massage_service_delete', 'massage_specialist_save', 'massage_specialist_delete',
                     'massage_reorder', 'massage_review_save', 'massage_review_delete', 'massage_settings_save',
                     'massage_staff_list', 'massage_invite', 'massage_client_search', 'massage_gifts') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end;
$$;

-- 12) «Абонементы» клубов: остаток подарочных массажей ----------------------------------
-- Актуальное определение вью — здесь (прежнее — 2026-10-20_packages_membership_transfer.sql).
create or replace view public.client_packages_list
with (security_invoker = true) as
select
  s.id,
  s.studio_id,
  s.client_id,
  s.membership_id,
  s.admin_name,
  s.trainer_id,
  s.trainer_name,
  s.sold_at,
  s.total_amount,
  s.sale_kind,
  s.comment,
  s.membership_note,
  s.created_at,
  coalesce(cl.last_name, '') || ' ' ||
  coalesce(cl.first_name, '') || ' ' ||
  coalesce(cl.full_name, '') || ' ' ||
  coalesce(cl.phone, '') || ' ' ||
  coalesce(cl.phone2, '') || ' ' ||
  coalesce(cl.email, '') || ' ' ||
  coalesce(m.name, '') || ' ' ||
  coalesce(s.trainer_name, '') || ' ' ||
  coalesce(s.admin_name, '') as search_text,
  case
    when cl.id is null then null
    else json_build_object(
      'id', cl.id,
      'full_name', cl.full_name,
      'first_name', cl.first_name,
      'last_name', cl.last_name,
      'phone', cl.phone,
      'email', cl.email
    )
  end as clients,
  case
    when m.id is null then null
    else json_build_object(
      'id', m.id,
      'name', m.name,
      'kind', m.kind,
      'visits_count', m.visits_count,
      'personal_count', m.personal_count,
      'diagnostics_count', m.diagnostics_count,
      'massages_count', m.massages_count
    )
  end as memberships,
  cm.status as membership_status,
  cm.visits_left,
  cm.personal_left,
  cm.ends_at,
  pay.payments,
  pay.paid_amount,
  pay.next_due_date,
  case
    when cm.status = 'refunded' or pay.refunded_count > 0 then 'refunded'
    when pay.unpaid_count = 0 then 'paid'
    when pay.next_due_date < (now() at time zone 'Asia/Tbilisi')::date then 'overdue'
    when pay.next_due_date <= (now() at time zone 'Asia/Tbilisi')::date + 2 then 'soon'
    else 'pending'
  end as payment_state,
  cm.started_at as membership_started_at,
  coalesce(cm.starts_on_first_visit, false) as starts_on_first_visit,
  s.source,
  s.promo_code,
  cm.diagnostics_left,
  case
    when s.onec_ref is not null then 'import'
    when s.source = 'mobile' then 'mobile'
    else 'admin'
  end as added_via,
  s.seller_id,
  case when m.kind = 'personal' then cm.personal_left else cm.visits_left end
    as balance_left,
  case
    when cm.status is null then null
    when cm.status = 'active' and coalesce(cm.starts_on_first_visit, false)
         and cm.started_at is null then 'awaiting'
    when cm.status = 'active' and cm.ends_at < (now() at time zone 'Asia/Tbilisi')::date
      then 'expired'
    else cm.status
  end as membership_state,
  -- 2026-10-20 (новые колонки — в конце: create or replace view не меняет
  -- порядок прежних): клуб продажи и переоформление.
  st.name as studio_name,
  s.transferred_from_name,
  s.transferred_at,
  -- 2026-12-28: остаток подарочных массажей.
  cm.massages_left
from public.sales s
join public.studios st on st.id = s.studio_id and st.format = 'packages'
left join public.clients cl on cl.id = s.client_id
left join public.memberships m on m.id = s.membership_id
left join lateral (
  select c.status, c.visits_left, c.personal_left, c.ends_at, c.started_at,
         c.starts_on_first_visit, c.diagnostics_left, c.massages_left
    from public.client_memberships c
   where c.sale_id = s.id
   order by c.created_at desc
   limit 1
) cm on true
cross join lateral (
  select
    case
      when count(i.id) = 0 then json_build_array(json_build_object(
        'id', null,
        'amount', s.total_amount,
        'due_date', s.sold_at,
        'paid', true,
        'paid_at', s.sold_at,
        'payment_method', s.payment_method,
        'refunded', false
      ))
      else json_agg(json_build_object(
        'id', i.id,
        'amount', i.amount,
        'due_date', i.due_date,
        'paid', i.paid,
        'paid_at', i.paid_at,
        'payment_method', i.payment_method,
        'refunded', i.refunded
      ) order by i.due_date, i.created_at)
    end as payments,
    case
      when count(i.id) = 0 then s.total_amount
      else coalesce(sum(i.amount) filter (where i.paid), 0)
    end as paid_amount,
    min(i.due_date) filter (where not i.paid and not i.refunded) as next_due_date,
    count(i.id) filter (where not i.paid and not i.refunded) as unpaid_count,
    count(i.id) filter (where i.refunded) as refunded_count
  from public.sale_installments i
  where i.sale_id = s.id
) pay;

-- 13) Роль и права ----------------------------------------------------------------------
select public.access_seed_role('massage_admin', 'Администратор массажа',
  'Раздел «Массаж»: записи, расписание массажистов, абонементы на массаж.', '#14b8a6', 98, false,
  array['massage.view']);

-- Суперадминистраторам новые сетевые права — сразу (portal.admin раскрыт во все).
do $$
declare
  v_uid uuid;
begin
  for v_uid in select user_id from public.access_user_rights where 'portal.admin' = any (rights) loop
    perform public.access_compile(v_uid);
  end loop;
end;
$$;
