-- ============================================================================
-- Триггерные уведомления: перенос и снятая запись, возвраты, лимит (решение владельца 2026-12-29).
--
-- 1. Два блока (push_triggers.limited): «Сервисные» — о записи, оплате,
--    массаже, уходят всегда; «Возвраты и абонементы» (limited) — не больше 2
--    на клиента за любые 7 дней и не больше одного в день (по Тбилиси), все
--    вместе. Проверка — push_trigger_allowed, считает по push_trigger_log.
--    Не прошло по лимиту — не записано в журнал: уйдёт позже, если событие
--    ещё в своём окне. Подошло несколько — первым по priority (меньше —
--    важнее). «Оцените тренера» второе место не занимает: уходит, только
--    если за 7 дней не было ни одного. Лимит — у пакетного приложения;
--    числа повторены в админке (lib/push-triggers.ts, TRIGGER_LIMIT).
-- 2. Сервисные (включены):
--    class_rescheduled — у будущего занятия сменили время
--      (schedule_entries.rescheduled_at / rescheduled_from ставит триггер);
--    booking_removed — сотрудник снял запись клиента;
--    удаление будущего занятия — тот же «Занятие отменено» (class_cancelled),
--      триггер schedule_entries_delete_push_bd (в проходе занятия уже нет).
-- 3. Возвраты (ВЫКЛЮЧЕНЫ — владелец включает, проверив тексты):
--    membership_not_started, no_show_followup, cancelled_not_rebooked,
--    week_no_visits, lapsed_return, milestone (счёт — по посещениям в базе:
--    из 1С и купленной студии прежние тренировки не переносились, поэтому
--    текст — «в приложении уже N тренировок»).
-- Актуальные определения push_triggers_run и push_trigger_send — здесь.
--
-- Идемпотентно. Выполняет мигратор при старте админки (db/migrate.ts).
-- ============================================================================

-- 1. Блок и приоритет ---------------------------------------------------------

alter table public.push_triggers
  add column if not exists limited boolean not null default false,
  add column if not exists priority smallint not null default 100;

comment on column public.push_triggers.limited is
  '«Возвраты и абонементы»: действует лимит push_trigger_allowed. Из админки не меняется.';
comment on column public.push_triggers.priority is
  'Порядок в проходе: меньше — раньше (кому достанется место в лимите).';

create index if not exists push_trigger_log_user_idx
  on public.push_trigger_log (user_id, created_at desc);

-- 2. Перенос занятия ----------------------------------------------------------

alter table public.schedule_entries
  add column if not exists rescheduled_at timestamptz,
  add column if not exists rescheduled_from timestamptz;

comment on column public.schedule_entries.rescheduled_at is
  'Когда у будущего занятия сменили время (для пуша «Занятие перенесли»). Ставит триггер.';
comment on column public.schedule_entries.rescheduled_from is
  'Прежнее время начала — до переноса. Ставит триггер.';

create or replace function public.schedule_entries_rescheduled()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.rescheduled_at := null;
    new.rescheduled_from := null;
    return new;
  end if;
  new.rescheduled_at := old.rescheduled_at;
  new.rescheduled_from := old.rescheduled_from;
  if new.starts_at is distinct from old.starts_at then
    if old.starts_at <= now() or new.starts_at <= now() then
      -- Правка прошедшего занятия — не перенос.
      return new;
    end if;
    if old.rescheduled_at > now() - interval '2 minutes' then
      -- Поправили сразу после переноса: клиентам ещё не писали.
      if new.starts_at = old.rescheduled_from then
        new.rescheduled_at := null;
        new.rescheduled_from := null;
      else
        new.rescheduled_at := now();
      end if;
    else
      new.rescheduled_at := now();
      new.rescheduled_from := old.starts_at;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists schedule_entries_rescheduled_biu on public.schedule_entries;
create trigger schedule_entries_rescheduled_biu
  before insert or update of starts_at, rescheduled_at, rescheduled_from on public.schedule_entries
  for each row execute function public.schedule_entries_rescheduled();

-- 3. Тексты -------------------------------------------------------------------

insert into public.push_triggers (format, key, title, message, translations, action_url, params, enabled)
select 'packages', t.key, t.title, t.message, t.translations::jsonb, t.action_url, t.params::jsonb, t.enabled
  from (values
    ('class_rescheduled', 'Занятие перенесли',
     '{name}, «{class}» перенесли. Новое время: {when}. Было: {was}. Если не подходит, отмените запись в приложении.',
     '{"en": {"title": "Class time changed", "message": "{name}, {class} has been moved. New time: {when}. It was: {was}. If it doesn''t suit you, cancel your booking in the app."},
       "ka": {"title": "ვარჯიშის დრო შეიცვალა", "message": "{name}, „{class}“ ვარჯიშის დრო შეიცვალა. ახალი დრო: {when}. იყო: {was}. თუ არ გაწყობთ, გააუქმეთ ჩაწერა აპლიკაციაში."}}',
     '/', '{}', true),
    ('booking_removed', 'Запись отменена',
     '{name}, администратор отменил вашу запись на «{class}» {when}. Если это ошибка, напишите нам или запишитесь снова.',
     '{"en": {"title": "Booking cancelled", "message": "{name}, the studio has cancelled your booking for {class} {when}. If this is a mistake, message us or book again."},
       "ka": {"title": "ჩაწერა გაუქმდა", "message": "{name}, ადმინისტრატორმა გააუქმა თქვენი ჩაწერა „{class}“ ვარჯიშზე {when}. თუ ეს შეცდომაა, მოგვწერეთ ან ხელახლა ჩაეწერეთ."}}',
     '/schedule', '{}', true),
    ('membership_not_started', 'Пора на первую тренировку',
     '{name}, абонемент «{membership}» ждёт вас. Выберите удобное время и запишитесь на первую тренировку.',
     '{"en": {"title": "Time for your first class", "message": "{name}, your {membership} membership is waiting for you. Pick a convenient time and book your first class."},
       "ka": {"title": "პირველი ვარჯიშის დროა", "message": "{name}, აბონემენტი „{membership}“ გელოდებათ. აირჩიეთ მოსახერხებელი დრო და ჩაეწერეთ პირველ ვარჯიშზე."}}',
     '/schedule', '{"days": 5, "send_hour": 12}', false),
    ('no_show_followup', 'Жаль, что не увиделись',
     '{name}, вас не было на «{class}» {date}. Надеемся, всё хорошо. Выберите другое удобное время в расписании.',
     '{"en": {"title": "Sorry we missed you", "message": "{name}, we missed you at {class} on {date}. We hope all is well. Pick another time in the schedule."},
       "ka": {"title": "სამწუხაროა, რომ ვერ შევხვდით", "message": "{name}, {date} „{class}“ ვარჯიშზე ვერ გნახეთ. იმედია, ყველაფერი კარგადაა. აირჩიეთ სხვა მოსახერხებელი დრო განრიგში."}}',
     '/schedule', '{"send_hour": 12}', false),
    ('cancelled_not_rebooked', 'Подберём другое время?',
     '{name}, вы отменили запись на «{class}». Посмотрите расписание: возможно, подойдёт другой день.',
     '{"en": {"title": "Find another time?", "message": "{name}, you cancelled your booking for {class}. Take a look at the schedule: another day may suit you better."},
       "ka": {"title": "სხვა დრო შევარჩიოთ?", "message": "{name}, თქვენ გააუქმეთ ჩაწერა „{class}“ ვარჯიშზე. ნახეთ განრიგი: შესაძლოა, სხვა დღე მოგერგოთ."}}',
     '/schedule', '{"hours": 24}', false),
    ('week_no_visits', 'Неделя без тренировок',
     '{name}, последний раз вы были у нас {date}. Запишитесь на ближайшие дни, чтобы не терять ритм.',
     '{"en": {"title": "A week without training", "message": "{name}, your last class was on {date}. Book one in the coming days to keep your rhythm."},
       "ka": {"title": "ერთი კვირა ვარჯიშის გარეშე", "message": "{name}, ბოლოს ჩვენთან {date} იყავით. ჩაეწერეთ უახლოეს დღეებში, რომ რიტმი არ დაკარგოთ."}}',
     '/schedule', '{"days": 7, "send_hour": 12}', false),
    ('lapsed_return', 'Возвращайтесь на тренировки',
     '{name}, абонемент «{membership}» закончился {date}. Будем рады видеть вас снова: выберите новый в приложении.',
     '{"en": {"title": "Come back to class", "message": "{name}, your {membership} membership ended on {date}. We would love to see you again: choose a new one in the app."},
       "ka": {"title": "დაბრუნდით ვარჯიშებზე", "message": "{name}, აბონემენტი „{membership}“ დასრულდა {date}. მოხარული ვიქნებით თქვენი დაბრუნებით: აირჩიეთ ახალი აპლიკაციაში."}}',
     '/memberships', '{"days": 14, "send_hour": 12}', false),
    ('milestone', 'Уже {count} тренировок! 🎉',
     '{name}, в приложении уже {count} ваших тренировок. Отличный результат! Приведите подругу: когда она купит абонемент, вы обе получите по 2 тренировки.',
     '{"en": {"title": "{count} classes already! 🎉", "message": "{name}, you already have {count} classes in the app. Great result! Bring a friend: when she buys a membership, you both get 2 classes."},
       "ka": {"title": "უკვე {count} ვარჯიში! 🎉", "message": "{name}, აპლიკაციაში უკვე {count} თქვენი ვარჯიშია. შესანიშნავი შედეგია! მოიყვანეთ მეგობარი: როცა ის აბონემენტს შეიძენს, ორივე მიიღებთ 2-2 ვარჯიშს."}}',
     '/invite', '{"hours": 3}', false)
  ) as t(key, title, message, translations, action_url, params, enabled)
on conflict (format, key) do nothing;

update public.push_triggers p
   set limited = true, priority = v.priority
  from (values
    ('birthday', 1), ('membership_expiring', 2), ('visits_low', 3), ('visits_exhausted', 4),
    ('membership_ended', 5), ('trial_followup', 6), ('membership_not_started', 7),
    ('no_show_followup', 8), ('no_visits', 9), ('lapsed_return', 10), ('week_no_visits', 11),
    ('cancelled_not_rebooked', 12), ('milestone', 13), ('rate_trainer', 14)
  ) as v(key, priority)
 where p.format = 'packages' and p.key = v.key;

-- 4. Лимит --------------------------------------------------------------------

create or replace function public.push_trigger_allowed(p_trigger public.push_triggers, p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_week integer;
  v_today integer;
begin
  if not p_trigger.limited then
    return true;
  end if;
  select count(*),
         count(*) filter (
           where (lg.created_at at time zone 'Asia/Tbilisi')::date = (now() at time zone 'Asia/Tbilisi')::date)
    into v_week, v_today
    from public.push_trigger_log lg
    join public.push_triggers pt on pt.format = p_trigger.format and pt.key = lg.trigger_key and pt.limited
   where lg.user_id = p_user
     and lg.created_at > now() - interval '7 days';
  return v_today = 0
     and v_week < case when p_trigger.key = 'rate_trainer' then 1 else 2 end;
end;
$$;
revoke all on function public.push_trigger_allowed(public.push_triggers, uuid) from public, anon, authenticated;

-- Был на тренировке с момента p_since или записан на будущую — в клубах формата.
create or replace function public.push_client_came_or_booked(
  p_user uuid, p_format text, p_since timestamptz, p_now timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.schedule_bookings b
      join public.schedule_entries e on e.id = b.entry_id
      join public.studios s on s.id = e.studio_id and s.format = p_format
     where (b.user_id = p_user
            or b.client_id in (select c.id from public.clients c where c.user_id = p_user))
       and e.cancelled_at is null
       and coalesce(e.kind, 'group') in ('group', 'personal')
       and ((b.status = 'attended' and e.starts_at >= p_since)
            or (b.status in ('booked', 'waitlist') and e.starts_at > p_now))
  )
$$;
revoke all on function public.push_client_came_or_booked(uuid, text, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.push_trigger_send(
  p_trigger public.push_triggers,
  p_user uuid,
  p_studio uuid,
  p_ref text,
  p_vars jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_tr jsonb := '{}'::jsonb;
  v_lang text;
  v_title text;
  v_message text;
  v_devices integer;
begin
  if p_user is null or p_ref is null then
    return false;
  end if;

  -- Лимит «Возвратов и абонементов»: в журнал не пишем — уйдёт позже, если
  -- событие ещё в своём окне.
  if not public.push_trigger_allowed(p_trigger, p_user) then
    return false;
  end if;

  insert into public.push_trigger_log (trigger_key, user_id, ref)
  values (p_trigger.key, p_user, p_ref)
  on conflict do nothing;
  if not found then
    return false;
  end if;

  foreach v_lang in array array['en', 'ka'] loop
    v_title := nullif(btrim(p_trigger.translations -> v_lang ->> 'title'), '');
    v_message := nullif(btrim(p_trigger.translations -> v_lang ->> 'message'), '');
    if v_title is not null or v_message is not null then
      v_tr := v_tr || jsonb_build_object(v_lang, jsonb_strip_nulls(jsonb_build_object(
        'title', case when v_title is not null then public.push_trigger_render(v_title, p_vars -> v_lang) end,
        'message', case when v_message is not null then public.push_trigger_render(v_message, p_vars -> v_lang) end
      )));
    end if;
  end loop;

  select count(*) into v_devices
    from public.push_subscriptions
   where user_id = p_user
     and (app_format is null or app_format = p_trigger.format);

  insert into public.push_notifications (
    studio_id, studio_ids, title, message, action_url, translations, segments,
    status, scheduled_at, sent_at, finished_at, recipients_count, devices_count, trigger_key
  )
  values (
    p_studio,
    array[p_studio],
    public.push_trigger_render(p_trigger.title, p_vars -> 'ru'),
    nullif(public.push_trigger_render(p_trigger.message, p_vars -> 'ru'), ''),
    p_trigger.action_url,
    v_tr,
    '{}'::text[],
    case when v_devices = 0 then 'sent' else 'sending' end,
    now(),
    now(),
    case when v_devices = 0 then now() end,
    1,
    v_devices,
    p_trigger.key
  )
  returning id into v_id;

  insert into public.push_recipients (notification_id, user_id) values (v_id, p_user);

  insert into public.push_deliveries (notification_id, subscription_id, user_id)
  select v_id, s.id, s.user_id
    from public.push_subscriptions s
   where s.user_id = p_user
     and (s.app_format is null or s.app_format = p_trigger.format)
  on conflict do nothing;

  update public.push_trigger_log
     set notification_id = v_id
   where trigger_key = p_trigger.key and user_id = p_user and ref = p_ref;
  return true;
end;
$$;
revoke all on function public.push_trigger_send(public.push_triggers, uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.push_trigger_send(public.push_triggers, uuid, uuid, text, jsonb) to service_role;

-- 5. Удаление занятия — как отмена ---------------------------------------------
-- До удаления: занятие и записи ещё на месте. Удаление клуба (каскад) — без
-- пушей: клуба уже нет. Сбой уведомления удалению не мешает.

create or replace function public.schedule_entries_delete_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.push_triggers;
  r record;
begin
  if old.cancelled_at is not null
     or old.starts_at <= now()
     or coalesce(old.kind, 'group') not in ('group', 'personal', 'diagnostic') then
    return old;
  end if;
  begin
    select pt.* into t
      from public.push_triggers pt
      join public.studios s on s.id = old.studio_id and s.format = pt.format
     where pt.key = 'class_cancelled' and pt.enabled;
    if not found then
      return old;
    end if;
    for r in
      select distinct on (coalesce(b.user_id, c.user_id))
             coalesce(b.user_id, c.user_id) as user_id,
             coalesce(c.id, (select c2.id from public.clients c2
                              where c2.user_id = b.user_id order by c2.created_at limit 1)) as client_id
        from public.schedule_bookings b
        left join public.clients c on c.id = b.client_id
       where b.entry_id = old.id
         and b.status in ('booked', 'waitlist')
         and coalesce(b.user_id, c.user_id) is not null
       order by 1
    loop
      perform public.push_trigger_send(t, r.user_id, old.studio_id, old.id::text || ':deleted',
        public.push_trigger_vars(r.client_id, old.studio_id, old.id, null, null, '{}'::jsonb, now()));
    end loop;
  exception when others then
    raise warning 'Пуш об удалённом занятии %: %', old.id, sqlerrm;
  end;
  return old;
end;
$$;
revoke all on function public.schedule_entries_delete_push() from public, anon, authenticated;

drop trigger if exists schedule_entries_delete_push_bd on public.schedule_entries;
create trigger schedule_entries_delete_push_bd
  before delete on public.schedule_entries
  for each row execute function public.schedule_entries_delete_push();

-- 6. Проход -------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.push_triggers_run(p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t public.push_triggers;
  r record;
  v_sent integer := 0;
  v_today date := (p_now at time zone 'Asia/Tbilisi')::date;
  v_hour integer := extract(hour from (p_now at time zone 'Asia/Tbilisi'))::integer;
  -- Ночью не шлём необязательное — уйдёт утром (окна событий — сутки и больше).
  v_quiet boolean := v_hour < 9 or v_hour >= 22;
  v_daily boolean;
  v_n integer;
  v_max integer;
  v_vars jsonb;
  v_lang text;
  v_since timestamptz;
  v_year text := extract(year from (p_now at time zone 'Asia/Tbilisi'))::integer::text;
begin
  -- Два сервера при выкатке: второй просто пропускает проход.
  if not pg_try_advisory_xact_lock(hashtext('push_triggers_run')) then
    return 0;
  end if;

  delete from public.push_trigger_log where created_at < p_now - interval '400 days';

  for t in
    select * from public.push_triggers pt
     where pt.enabled
       and exists (select 1 from public.studios s where s.format = pt.format)
     -- Приоритет: за лимит (push_trigger_allowed) первым берётся важное.
     order by pt.format, pt.priority, pt.key
  loop
    v_daily := v_hour >= coalesce((t.params ->> 'send_hour')::integer, 11) and v_hour < 22;

    case t.key

    -- Напоминание о занятии за N часов (ночное — утром или накануне вечером).
    -- Записавшимся позже момента напоминания не шлём: они только что записались.
    when 'class_reminder' then
      v_n := coalesce((t.params ->> 'hours')::integer, 3);
      for r in
        select distinct on (u.user_id, b.entry_id)
               u.user_id, u.client_id, e.studio_id, b.entry_id, x.ref
          from public.schedule_bookings b
          join public.schedule_entries e on e.id = b.entry_id
          join public.studios s on s.id = e.studio_id and s.format = t.format
          left join public.clients c on c.id = b.client_id
          cross join lateral (
            select coalesce(b.user_id, c.user_id) as user_id,
                   coalesce(c.id, (select c2.id from public.clients c2
                                    where c2.user_id = b.user_id order by c2.created_at limit 1)) as client_id
          ) u
          -- Занятие перенесли — о новом времени напоминаем заново.
          cross join lateral (
            select b.entry_id::text || case when e.rescheduled_at is null then ''
                     else ':' || floor(extract(epoch from e.starts_at))::bigint::text end as ref
          ) x
         where b.status = 'booked'
           and e.cancelled_at is null
           and coalesce(e.kind, 'group') in ('group', 'personal', 'diagnostic')
           and e.starts_at > p_now
           and e.starts_at <= p_now + make_interval(hours => v_n + 13)
           and public.push_trigger_reminder_at(e.starts_at, v_n) <= p_now
           and coalesce(b.booked_at, b.created_at) <= public.push_trigger_reminder_at(e.starts_at, v_n)
           -- Перенесли ближе, чем за N часов, — хватит «Занятие перенесли».
           and (e.rescheduled_at is null
                or e.rescheduled_at <= public.push_trigger_reminder_at(e.starts_at, v_n))
           and u.user_id is not null
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = u.user_id and lg.ref = x.ref
           )
         order by u.user_id, b.entry_id
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.ref,
             public.push_trigger_vars(r.client_id, r.studio_id, r.entry_id, null, null, '{}', p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Записал не сам клиент (администратор в админке).
    when 'booked_for_client' then
      v_since := greatest(t.active_since, p_now - interval '6 hours');
      for r in
        select distinct on (u.user_id, b.entry_id)
               u.user_id, u.client_id, e.studio_id, b.entry_id, x.ref
          from public.schedule_bookings b
          join public.schedule_entries e on e.id = b.entry_id
          join public.studios s on s.id = e.studio_id and s.format = t.format
          left join public.clients c on c.id = b.client_id
          cross join lateral (
            select coalesce(b.user_id, c.user_id) as user_id,
                   coalesce(c.id, (select c2.id from public.clients c2
                                    where c2.user_id = b.user_id order by c2.created_at limit 1)) as client_id
          ) u
          cross join lateral (
            select b.id::text || ':' || floor(extract(epoch from b.booked_at))::bigint::text as ref
          ) x
         where b.status = 'booked'
           and b.booked_at >= v_since
           and b.booked_at <= p_now
           and b.booked_by is not null
           and b.booked_by is distinct from u.user_id
           and e.cancelled_at is null
           and e.starts_at > p_now
           and u.user_id is not null
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = u.user_id and lg.ref = x.ref
           )
         order by u.user_id, b.entry_id, b.booked_at desc
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.ref,
             public.push_trigger_vars(r.client_id, r.studio_id, r.entry_id, null, null, '{}', p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Клуб отменил занятие: записи переведены в «Отменено» тем же
    -- cancel_schedule_entry (cancelled_at записи = cancelled_at занятия).
    when 'class_cancelled' then
      v_since := greatest(t.active_since, p_now - interval '24 hours');
      for r in
        select distinct on (u.user_id, b.entry_id)
               u.user_id, u.client_id, e.studio_id, b.entry_id, x.ref
          from public.schedule_entries e
          join public.studios s on s.id = e.studio_id and s.format = t.format
          join public.schedule_bookings b on b.entry_id = e.id
          left join public.clients c on c.id = b.client_id
          cross join lateral (
            select coalesce(b.user_id, c.user_id) as user_id,
                   coalesce(c.id, (select c2.id from public.clients c2
                                    where c2.user_id = b.user_id order by c2.created_at limit 1)) as client_id
          ) u
          cross join lateral (
            select b.entry_id::text || ':' || floor(extract(epoch from e.cancelled_at))::bigint::text as ref
          ) x
         where e.cancelled_at >= v_since
           and e.cancelled_at <= p_now
           and e.starts_at > p_now
           and b.status = 'cancelled'
           and b.cancelled_at = e.cancelled_at
           and u.user_id is not null
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = u.user_id and lg.ref = x.ref
           )
         order by u.user_id, b.entry_id
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.ref,
             public.push_trigger_vars(r.client_id, r.studio_id, r.entry_id, null, null, '{}', p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Замена тренера — тем, кто записался до замены.
    when 'trainer_substitution' then
      v_since := greatest(t.active_since, p_now - interval '24 hours');
      for r in
        select distinct on (u.user_id, b.entry_id)
               u.user_id, u.client_id, e.studio_id, b.entry_id, x.ref
          from public.schedule_entry_substitutions su
          join public.schedule_entries e on e.id = su.entry_id
          join public.studios s on s.id = e.studio_id and s.format = t.format
          join public.schedule_bookings b on b.entry_id = e.id
          left join public.clients c on c.id = b.client_id
          cross join lateral (
            select coalesce(b.user_id, c.user_id) as user_id,
                   coalesce(c.id, (select c2.id from public.clients c2
                                    where c2.user_id = b.user_id order by c2.created_at limit 1)) as client_id
          ) u
          cross join lateral (select b.entry_id::text || ':' || su.trainer_id::text as ref) x
         where su.created_at >= v_since
           and su.created_at <= p_now
           and e.cancelled_at is null
           and e.starts_at > p_now
           and b.status = 'booked'
           and coalesce(b.booked_at, b.created_at) < su.created_at
           and u.user_id is not null
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = u.user_id and lg.ref = x.ref
           )
         order by u.user_id, b.entry_id, su.created_at desc
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.ref,
             public.push_trigger_vars(r.client_id, r.studio_id, r.entry_id, null, null, '{}', p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Абонемент по продаже (в админке или в приложении) выдан.
    when 'membership_activated' then
      v_since := greatest(t.active_since, p_now - interval '24 hours');
      for r in
        select distinct on (c.user_id, cm.id)
               c.user_id, c.id as client_id, cm.studio_id, cm.id as cm_id, cm.membership_id
          from public.client_memberships cm
          join public.clients c on c.id = cm.client_id
          join public.studios s on s.id = cm.studio_id and s.format = t.format
         where cm.sale_id is not null
           and cm.created_at >= v_since
           and cm.created_at <= p_now
           and cm.status in ('active', 'pending')
           and c.user_id is not null
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = c.user_id and lg.ref = cm.id::text
           )
         order by c.user_id, cm.id
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.cm_id::text,
             public.push_trigger_vars(r.client_id, r.studio_id, null, r.membership_id, null, '{}', p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Срок абонемента кончается через N дней, продления нет (ни ждущего, ни
    -- автопродления). Пробный — не в счёт.
    when 'membership_expiring' then
      continue when not v_daily;
      v_n := coalesce((t.params ->> 'days')::integer, 3);
      for r in
        select distinct on (c.user_id, cm.id)
               c.user_id, c.id as client_id, cm.studio_id, cm.id as cm_id, cm.membership_id, cm.ends_at
          from public.client_memberships cm
          join public.clients c on c.id = cm.client_id
          join public.studios s on s.id = cm.studio_id and s.format = t.format
          join public.memberships m on m.id = cm.membership_id
         where cm.status = 'active'
           and cm.ends_at between v_today and v_today + v_n
           and not coalesce(cm.auto_renew, false)
           and coalesce(m.kind, 'package') <> 'trial'
           and c.user_id is not null
           and not exists (
             select 1 from public.client_memberships nx
              where nx.client_id = cm.client_id
                and nx.id <> cm.id
                and coalesce(nx.balance_kind, 'group') = coalesce(cm.balance_kind, 'group')
                and nx.status in ('pending', 'active', 'frozen')
                and (nx.status = 'pending' or nx.ends_at is null or nx.ends_at > cm.ends_at)
           )
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = c.user_id and lg.ref = cm.id::text
           )
           and public.push_trigger_allowed(t, c.user_id)
         order by c.user_id, cm.id
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.cm_id::text,
             public.push_trigger_vars(r.client_id, r.studio_id, null, r.membership_id, r.ends_at,
               jsonb_build_object('days', (r.ends_at - v_today)::text), p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Срок абонемента вышел 1–3 дня назад, другого действующего нет.
    when 'membership_ended' then
      continue when not v_daily;
      for r in
        select distinct on (c.user_id, cm.id)
               c.user_id, c.id as client_id, cm.studio_id, cm.id as cm_id, cm.membership_id, cm.ends_at
          from public.client_memberships cm
          join public.clients c on c.id = cm.client_id
          join public.studios s on s.id = cm.studio_id and s.format = t.format
          join public.memberships m on m.id = cm.membership_id
         where cm.status in ('active', 'expired')
           and cm.ends_at between v_today - 3 and v_today - 1
           -- Закончился по сроку: отхоженный (остаток 0) — не «срок вышел».
           and coalesce(case when cm.balance_kind = 'personal' then cm.personal_left else cm.visits_left end, 1) > 0
           and cm.ends_at >= (t.active_since at time zone 'Asia/Tbilisi')::date - 1
           and coalesce(m.kind, 'package') <> 'trial'
           and c.user_id is not null
           and not exists (
             select 1 from public.client_memberships nx
              where nx.client_id = cm.client_id
                and nx.id <> cm.id
                and coalesce(nx.balance_kind, 'group') = coalesce(cm.balance_kind, 'group')
                and nx.status in ('pending', 'active', 'frozen')
           )
           -- О закончившихся тренировках уже сказали.
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key in (t.key, 'visits_exhausted')
                and lg.user_id = c.user_id and lg.ref = cm.id::text
           )
           and public.push_trigger_allowed(t, c.user_id)
         order by c.user_id, cm.id
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.cm_id::text,
             public.push_trigger_vars(r.client_id, r.studio_id, null, r.membership_id, r.ends_at, '{}', p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Пакетные: после списания осталось N тренировок или меньше (не ноль).
    when 'visits_low', 'visits_exhausted' then
      continue when v_quiet;
      v_n := coalesce((t.params ->> 'left')::integer, 2);
      v_since := greatest(t.active_since, p_now - interval '3 days');
      for r in
        select distinct on (c.user_id, cm.id)
               c.user_id, c.id as client_id, cm.studio_id, cm.id as cm_id, cm.membership_id,
               case when cm.balance_kind = 'personal' then cm.personal_left else cm.visits_left end as balance
          from public.client_memberships cm
          join public.clients c on c.id = cm.client_id
          join public.studios s on s.id = cm.studio_id and s.format = t.format
          join public.memberships m on m.id = cm.membership_id
         -- Пробное и разовое посещение (2026-10-15_zz_packages_single_visit.sql) — не в счёт.
         where coalesce(m.kind, 'package') not in ('trial', 'single')
           and c.user_id is not null
           and case when t.key = 'visits_low'
                    then cm.status = 'active'
                         and (case when cm.balance_kind = 'personal' then cm.personal_left else cm.visits_left end)
                             between 1 and v_n
                         -- У абонемента переноса количества в номенклатуре нет.
                         and (m.kind = 'carryover'
                              or (case when cm.balance_kind = 'personal' then cm.personal_left else cm.visits_left end)
                                 < coalesce(case when cm.balance_kind = 'personal' then m.personal_count else m.visits_count end, 0))
                    else cm.status in ('active', 'expired')
                         and (case when cm.balance_kind = 'personal' then cm.personal_left else cm.visits_left end) = 0
               end
           -- Тренировка списана недавно (после включения триггера).
           and exists (
             select 1 from public.schedule_bookings b
               join public.schedule_entries e on e.id = b.entry_id
              where b.charged_membership_id = cm.id
                and b.status in ('attended', 'no_show')
                and coalesce(b.charged_balance, '') <> 'diagnostic'
                and e.starts_at >= v_since
                and e.starts_at <= p_now
           )
           -- Продление уже куплено.
           and not exists (
             select 1 from public.client_memberships nx
              where nx.client_id = cm.client_id
                and nx.id <> cm.id
                and coalesce(nx.balance_kind, 'group') = coalesce(cm.balance_kind, 'group')
                and nx.status in ('pending', 'active', 'frozen')
           )
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = c.user_id and lg.ref = cm.id::text
           )
           and public.push_trigger_allowed(t, c.user_id)
         order by c.user_id, cm.id
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.cm_id::text,
             public.push_trigger_vars(r.client_id, r.studio_id, null, r.membership_id, null,
               jsonb_build_object('left', r.balance::text), p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Через N часов после пробной тренировки, если абонемент ещё не купили.
    -- Окно — 48 часов после момента отправки (ночь его не съедает).
    when 'trial_followup' then
      continue when v_quiet;
      v_n := coalesce((t.params ->> 'hours')::integer, 3);
      v_since := greatest(t.active_since, p_now - make_interval(hours => v_n + 48));
      for r in
        select distinct on (u.user_id, cm.id)
               u.user_id, cm.client_id, e.studio_id, cm.id as cm_id
          from public.schedule_bookings b
          join public.client_memberships cm on cm.id = b.charged_membership_id
          join public.memberships m on m.id = cm.membership_id and m.kind = 'trial'
          join public.schedule_entries e on e.id = b.entry_id
          join public.studios s on s.id = e.studio_id and s.format = t.format
          join public.clients c on c.id = cm.client_id
          cross join lateral (select coalesce(b.user_id, c.user_id) as user_id) u
         where b.status = 'attended'
           and coalesce(e.ends_at, e.starts_at + interval '1 hour') >= v_since
           and coalesce(e.ends_at, e.starts_at + interval '1 hour') + make_interval(hours => v_n) <= p_now
           and u.user_id is not null
           and not exists (
             select 1 from public.client_memberships nx
               join public.memberships nm on nm.id = nx.membership_id
              where nx.client_id = cm.client_id
                and nx.id <> cm.id
                and coalesce(nm.kind, 'package') <> 'trial'
                and nx.created_at > cm.created_at
           )
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = u.user_id and lg.ref = cm.id::text
           )
           and public.push_trigger_allowed(t, u.user_id)
         order by u.user_id, cm.id
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.cm_id::text,
             public.push_trigger_vars(r.client_id, r.studio_id, null, null, null, '{}', p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Через N часов после посещения — оценить тренера (раз на тренера, пока
    -- клиент его не оценил). Окно — как у пробной.
    when 'rate_trainer' then
      continue when v_quiet;
      v_n := coalesce((t.params ->> 'hours')::integer, 2);
      v_since := greatest(t.active_since, p_now - make_interval(hours => v_n + 48));
      for r in
        select distinct on (u.user_id, tr.trainer_id)
               u.user_id, u.client_id, e.studio_id, b.entry_id, tr.trainer_id
          from public.schedule_bookings b
          join public.schedule_entries e on e.id = b.entry_id
          join public.studios s on s.id = e.studio_id and s.format = t.format
          left join public.clients c on c.id = b.client_id
          cross join lateral (
            select coalesce(b.user_id, c.user_id) as user_id,
                   coalesce(c.id, (select c2.id from public.clients c2
                                    where c2.user_id = b.user_id order by c2.created_at limit 1)) as client_id
          ) u
          cross join lateral (
            select coalesce(
              (select su.trainer_id from public.schedule_entry_substitutions su
                where su.entry_id = e.id order by su.created_at desc limit 1),
              (select et.trainer_id from public.schedule_entry_trainers et
                 join public.trainers tt on tt.id = et.trainer_id
                where et.entry_id = e.id order by tt.full_name limit 1)
            ) as trainer_id
          ) tr
          join public.trainers trn on trn.id = tr.trainer_id
         where b.status = 'attended'
           and coalesce(trn.role, 'trainer') in ('trainer', 'masseur')
           and coalesce(e.ends_at, e.starts_at + interval '1 hour') >= v_since
           and coalesce(e.ends_at, e.starts_at + interval '1 hour') + make_interval(hours => v_n) <= p_now
           and u.user_id is not null
           -- После пробного важнее «После пробной тренировки»: два за день не уйдут.
           and not (t.limited
                    and exists (select 1 from public.push_triggers tf
                                 where tf.format = t.format and tf.key = 'trial_followup' and tf.enabled)
                    and exists (select 1 from public.client_memberships tc
                                  join public.memberships tm on tm.id = tc.membership_id
                                 where tc.id = b.charged_membership_id and tm.kind = 'trial'))
           and not exists (
             select 1 from public.trainer_reviews rv
              where rv.trainer_id = tr.trainer_id and rv.user_id = u.user_id
           )
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = u.user_id and lg.ref = tr.trainer_id::text
           )
           and public.push_trigger_allowed(t, u.user_id)
         order by u.user_id, tr.trainer_id, e.starts_at desc
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.trainer_id::text,
             public.push_trigger_vars(r.client_id, r.studio_id, r.entry_id, null, null, '{}', p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Платёж по рассрочке через N дней (0 — в день платежа) или просрочен
    -- на N дней (неделю после — не напоминаем).
    when 'installment_due', 'installment_overdue' then
      continue when not v_daily;
      v_n := coalesce((t.params ->> 'days')::integer, 1);
      for r in
        select distinct on (c.user_id, i.id)
               c.user_id, c.id as client_id, sa.studio_id, i.id as installment_id,
               sa.membership_id, i.due_date, i.amount
          from public.sale_installments i
          join public.sales sa on sa.id = i.sale_id
          join public.clients c on c.id = sa.client_id
          join public.studios s on s.id = sa.studio_id and s.format = t.format
         where not i.paid
           and not coalesce(i.refunded, false)
           and c.user_id is not null
           and case when t.key = 'installment_due'
                    then i.due_date between v_today and v_today + v_n
                    else i.due_date between v_today - v_n - 7 and v_today - greatest(v_n, 1)
               end
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = c.user_id and lg.ref = i.id::text
           )
         order by c.user_id, i.id
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.installment_id::text,
             public.push_trigger_vars(r.client_id, r.studio_id, null, r.membership_id, r.due_date,
               jsonb_build_object('amount', trim_scale(r.amount)::text), p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- С действующим абонементом, но без посещений N дней (неделю после — не
    -- пишем) и без будущих записей — в клубах формата триггера. Диагностика
    -- тела — не тренировка.
    when 'no_visits', 'week_no_visits' then
      continue when not v_daily;
      v_n := coalesce((t.params ->> 'days')::integer, case when t.key = 'no_visits' then 14 else 7 end);
      -- «Неделя без тренировок» уступает «Давно не был», когда подошёл его срок.
      v_max := v_n + 7;
      if t.key = 'week_no_visits' then
        select least(v_max, coalesce((nv.params ->> 'days')::integer, 14) - 1) into v_max
          from public.push_triggers nv
         where nv.format = t.format and nv.key = 'no_visits' and nv.enabled;
        v_max := coalesce(v_max, v_n + 7);
      end if;
      for r in
        with live as (
          select distinct on (c.user_id)
                 c.user_id, c.id as client_id, c.studio_id
            from public.client_memberships cm
            join public.clients c on c.id = cm.client_id
            join public.studios s on s.id = c.studio_id and s.format = t.format
           where cm.status = 'active'
             and c.user_id is not null
           order by c.user_id, c.created_at
        ),
        -- Последнее посещение. Записи раньше окна не нужны: если последнее
        -- посещение раньше окна, клиент и так не подходит.
        visits as (
          select coalesce(b.user_id, bc.user_id) as user_id,
                 max((e.starts_at at time zone 'Asia/Tbilisi')::date) as visit_date
            from public.schedule_bookings b
            join public.schedule_entries e on e.id = b.entry_id
            join public.studios es on es.id = e.studio_id and es.format = t.format
            left join public.clients bc on bc.id = b.client_id
           where b.status = 'attended'
             and coalesce(e.kind, 'group') <> 'diagnostic'
             and e.starts_at >= ((v_today - v_n - 7)::timestamp at time zone 'Asia/Tbilisi')
           group by 1
        )
        select live.user_id, live.client_id, live.studio_id, v.visit_date,
               v.visit_date::text || ':' || t.format as ref
          from live
          join visits v on v.user_id = live.user_id
         where v.visit_date between v_today - v_max and v_today - v_n
           -- Новый триггер: только те, у кого срок наступил после включения.
           and (t.key = 'no_visits'
                or v.visit_date + v_n >= (t.active_since at time zone 'Asia/Tbilisi')::date)
           -- Уже писали (прежний ref — без формата).
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = live.user_id
                and lg.ref in (v.visit_date::text || ':' || t.format, v.visit_date::text)
           )
           and not exists (
             select 1 from public.schedule_bookings b
               join public.schedule_entries e on e.id = b.entry_id
               join public.studios es on es.id = e.studio_id and es.format = t.format
               left join public.clients bc on bc.id = b.client_id
              where b.status = 'booked'
                and e.starts_at > p_now
                and e.cancelled_at is null
                and coalesce(b.user_id, bc.user_id) = live.user_id
           )
           and public.push_trigger_allowed(t, live.user_id)
         order by live.user_id
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.ref,
             public.push_trigger_vars(r.client_id, r.studio_id, null, null, r.visit_date,
               jsonb_build_object('days', (v_today - r.visit_date)::text), p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- День рождения: карточка клиента или анкета приложения. Раз в год в
    -- каждом приложении (прежний ref — год без формата).
    when 'birthday' then
      continue when not v_daily;
      for r in
        select distinct on (c.user_id)
               c.user_id, c.id as client_id, c.studio_id
          from public.clients c
          join public.studios s on s.id = c.studio_id and s.format = t.format
          left join public.member_profiles mp on mp.user_id = c.user_id
         where c.user_id is not null
           and to_char(coalesce(c.birthday, mp.birth_date), 'MM-DD') = to_char(v_today, 'MM-DD')
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = c.user_id
                and lg.ref in (v_year || ':' || t.format, v_year)
           )
           and public.push_trigger_allowed(t, c.user_id)
         order by c.user_id, c.created_at
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, v_year || ':' || t.format,
             public.push_trigger_vars(r.client_id, r.studio_id, null, null, null, '{}', p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Занятие перенесли на другое время — записанным до переноса. Ждём 2 минуты:
    -- поправили ещё раз — уйдёт итоговое время, вернули как было — ничего.
    when 'class_rescheduled' then
      v_since := greatest(t.active_since, p_now - interval '24 hours');
      for r in
        select distinct on (u.user_id, b.entry_id)
               u.user_id, u.client_id, e.studio_id, b.entry_id, e.rescheduled_from, x.ref
          from public.schedule_entries e
          join public.studios s on s.id = e.studio_id and s.format = t.format
          join public.schedule_bookings b on b.entry_id = e.id
          left join public.clients c on c.id = b.client_id
          cross join lateral (
            select coalesce(b.user_id, c.user_id) as user_id,
                   coalesce(c.id, (select c2.id from public.clients c2
                                    where c2.user_id = b.user_id order by c2.created_at limit 1)) as client_id
          ) u
          cross join lateral (
            select b.entry_id::text || ':' || floor(extract(epoch from e.rescheduled_at))::bigint::text as ref
          ) x
         where e.rescheduled_at >= v_since
           and e.rescheduled_at <= p_now - interval '2 minutes'
           and e.cancelled_at is null
           and e.starts_at > p_now
           and coalesce(e.kind, 'group') in ('group', 'personal', 'diagnostic')
           and b.status = 'booked'
           and coalesce(b.booked_at, b.created_at) <= e.rescheduled_at
           and u.user_id is not null
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = u.user_id and lg.ref = x.ref
           )
         order by u.user_id, b.entry_id
         limit 500
      loop
        v_vars := public.push_trigger_vars(r.client_id, r.studio_id, r.entry_id, null, null, '{}', p_now);
        foreach v_lang in array array['ru', 'en', 'ka'] loop
          v_vars := jsonb_set(v_vars, array[v_lang, 'was'],
                              to_jsonb(public.push_trigger_when(r.rescheduled_from, v_lang, p_now)));
        end loop;
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.ref, v_vars) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Сотрудник снял запись клиента с будущего занятия (само занятие в силе).
    -- 2 минуты — на случай, если сняли по ошибке и записали снова.
    when 'booking_removed' then
      v_since := greatest(t.active_since, p_now - interval '6 hours');
      for r in
        select distinct on (u.user_id, b.entry_id)
               u.user_id, u.client_id, e.studio_id, b.entry_id, x.ref
          from public.schedule_bookings b
          join public.schedule_entries e on e.id = b.entry_id
          join public.studios s on s.id = e.studio_id and s.format = t.format
          left join public.clients c on c.id = b.client_id
          cross join lateral (
            select coalesce(b.user_id, c.user_id) as user_id,
                   coalesce(c.id, (select c2.id from public.clients c2
                                    where c2.user_id = b.user_id order by c2.created_at limit 1)) as client_id
          ) u
          cross join lateral (
            select b.id::text || ':' || floor(extract(epoch from b.cancelled_at))::bigint::text as ref
          ) x
         where b.status = 'cancelled'
           and b.cancelled_at >= v_since
           and b.cancelled_at <= p_now - interval '2 minutes'
           and b.cancelled_by_kind = 'admin'
           and b.cancelled_by is not null
           and e.cancelled_at is null
           and e.starts_at > p_now
           and u.user_id is not null
           and b.cancelled_by is distinct from u.user_id
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = u.user_id and lg.ref = x.ref
           )
         order by u.user_id, b.entry_id, b.cancelled_at desc
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.ref,
             public.push_trigger_vars(r.client_id, r.studio_id, r.entry_id, null, null, '{}', p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Купили абонемент (групповые), но за N дней ни разу не пришли и не
    -- записаны. Неделю после — не пишем.
    when 'membership_not_started' then
      continue when not v_daily;
      v_n := coalesce((t.params ->> 'days')::integer, 5);
      for r in
        select distinct on (c.user_id)
               c.user_id, c.id as client_id, cm.studio_id, cm.id as cm_id, cm.membership_id
          from public.client_memberships cm
          join public.clients c on c.id = cm.client_id
          join public.studios s on s.id = cm.studio_id and s.format = t.format
          join public.memberships m on m.id = cm.membership_id
          cross join lateral (
            select (cm.created_at at time zone 'Asia/Tbilisi')::date + v_n as due_on
          ) d
         where cm.status = 'active'
           and cm.sale_id is not null
           and cm.balance_kind = 'group'
           and coalesce(cm.visits_left, 1) > 0
           and coalesce(m.kind, 'package') = 'package'
           and c.user_id is not null
           and d.due_on between v_today - 7 and v_today
           and d.due_on >= (t.active_since at time zone 'Asia/Tbilisi')::date
           and not exists (select 1 from public.schedule_bookings cb where cb.charged_membership_id = cm.id)
           and not public.push_client_came_or_booked(c.user_id, t.format, cm.created_at, p_now)
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = c.user_id and lg.ref = cm.id::text
           )
           and public.push_trigger_allowed(t, c.user_id)
         order by c.user_id, cm.created_at desc
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.cm_id::text,
             public.push_trigger_vars(r.client_id, r.studio_id, null, r.membership_id, null,
               jsonb_build_object('days', v_n::text), p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Не пришли (сотрудник отметил «Не посетил» без уважительной причины) — на
    -- следующий день, если с тех пор не были и не записаны.
    when 'no_show_followup' then
      continue when not v_daily;
      for r in
        select distinct on (u.user_id)
               u.user_id, u.client_id, e.studio_id, b.entry_id
          from public.schedule_bookings b
          join public.schedule_entries e on e.id = b.entry_id
          join public.studios s on s.id = e.studio_id and s.format = t.format
          left join public.clients c on c.id = b.client_id
          cross join lateral (
            select coalesce(b.user_id, c.user_id) as user_id,
                   coalesce(c.id, (select c2.id from public.clients c2
                                    where c2.user_id = b.user_id order by c2.created_at limit 1)) as client_id
          ) u
         where b.status = 'no_show'
           and b.no_show_excused = false
           and e.cancelled_at is null
           and coalesce(e.kind, 'group') = 'group'
           and e.starts_at >= t.active_since
           and (e.starts_at at time zone 'Asia/Tbilisi')::date between v_today - 3 and v_today - 1
           and u.user_id is not null
           and not public.push_client_came_or_booked(u.user_id, t.format, e.starts_at, p_now)
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = u.user_id and lg.ref = b.entry_id::text
           )
           -- Не чаще раза в неделю: несколько событий подряд — одно уведомление.
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = u.user_id
                and lg.created_at > now() - interval '7 days'
           )
           and public.push_trigger_allowed(t, u.user_id)
         order by u.user_id, e.starts_at desc
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.entry_id::text,
             public.push_trigger_vars(r.client_id, r.studio_id, r.entry_id, null, null, '{}', p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Клиент отменил запись сам и за N часов не записался снова; тренировки в
    -- абонементе есть. Окно — 48 часов после момента отправки.
    when 'cancelled_not_rebooked' then
      continue when v_quiet;
      v_n := coalesce((t.params ->> 'hours')::integer, 24);
      v_since := greatest(t.active_since, p_now - make_interval(hours => v_n + 48));
      for r in
        select distinct on (u.user_id)
               u.user_id, u.client_id, e.studio_id, b.entry_id, x.ref
          from public.schedule_bookings b
          join public.schedule_entries e on e.id = b.entry_id
          join public.studios s on s.id = e.studio_id and s.format = t.format
          left join public.clients c on c.id = b.client_id
          cross join lateral (
            select coalesce(b.user_id, c.user_id) as user_id,
                   coalesce(c.id, (select c2.id from public.clients c2
                                    where c2.user_id = b.user_id order by c2.created_at limit 1)) as client_id
          ) u
          cross join lateral (
            select b.id::text || ':' || floor(extract(epoch from b.cancelled_at))::bigint::text as ref
          ) x
         where b.status = 'cancelled'
           and b.cancelled_by_kind = 'client'
           and b.cancelled_at >= v_since
           and b.cancelled_at <= p_now - make_interval(hours => v_n)
           and coalesce(e.kind, 'group') = 'group'
           and u.user_id is not null
           and exists (
             select 1 from public.client_memberships cm
               join public.clients cc on cc.id = cm.client_id
              where cc.user_id = u.user_id
                and cm.status = 'active'
                and cm.balance_kind = 'group'
                and coalesce(cm.visits_left, 1) > 0
                and (cm.ends_at is null or cm.ends_at >= v_today)
           )
           and not public.push_client_came_or_booked(u.user_id, t.format, b.cancelled_at, p_now)
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = u.user_id and lg.ref = x.ref
           )
           -- Не чаще раза в неделю: несколько событий подряд — одно уведомление.
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = u.user_id
                and lg.created_at > now() - interval '7 days'
           )
           and public.push_trigger_allowed(t, u.user_id)
         order by u.user_id, b.cancelled_at desc
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.ref,
             public.push_trigger_vars(r.client_id, r.studio_id, r.entry_id, null, null, '{}', p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Последний абонемент закончился N дней назад (по сроку или последней
    -- тренировкой), нового нет, не были и не записаны. Неделю после — не пишем.
    when 'lapsed_return' then
      continue when not v_daily;
      v_n := coalesce((t.params ->> 'days')::integer, 14);
      for r in
        with ended as (
          select distinct on (c.user_id)
                 c.user_id, c.id as client_id, cm.studio_id, cm.id as cm_id, cm.membership_id,
                 case when cm.ends_at < v_today then cm.ends_at
                      else (select max((e.starts_at at time zone 'Asia/Tbilisi')::date)
                              from public.schedule_bookings b
                              join public.schedule_entries e on e.id = b.entry_id
                             where b.charged_membership_id = cm.id) end as ended_on
            from public.client_memberships cm
            join public.clients c on c.id = cm.client_id
            join public.studios s on s.id = cm.studio_id and s.format = t.format
            join public.memberships m on m.id = cm.membership_id
           where coalesce(m.kind, 'package') not in ('trial', 'single')
             and (cm.status = 'expired' or (cm.status = 'active' and cm.ends_at < v_today))
             and c.user_id is not null
           order by c.user_id, cm.created_at desc
        )
        select l.*
          from ended l
         where l.ended_on between v_today - v_n - 7 and v_today - v_n
           and l.ended_on + v_n >= (t.active_since at time zone 'Asia/Tbilisi')::date
           and not exists (
             select 1 from public.client_memberships a
               join public.clients ac on ac.id = a.client_id
               join public.memberships ma on ma.id = a.membership_id
              where ac.user_id = l.user_id
                and coalesce(ma.kind, 'package') not in ('trial', 'single')
                and (a.status in ('frozen', 'pending')
                     or (a.status = 'active' and (a.ends_at is null or a.ends_at >= v_today)))
           )
           and not public.push_client_came_or_booked(
                 l.user_id, t.format, (l.ended_on + 1)::timestamp at time zone 'Asia/Tbilisi', p_now)
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = l.user_id and lg.ref = l.cm_id::text
           )
           and public.push_trigger_allowed(t, l.user_id)
         order by l.user_id
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.cm_id::text,
             public.push_trigger_vars(r.client_id, r.studio_id, null, r.membership_id, r.ended_on, '{}', p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    -- Юбилейная тренировка: 10-я, 25-я, 50-я… посещённая (по данным портала),
    -- через N часов после занятия. Окно — 48 часов.
    when 'milestone' then
      continue when v_quiet;
      v_n := coalesce((t.params ->> 'hours')::integer, 3);
      v_since := greatest(t.active_since, p_now - make_interval(hours => v_n + 48));
      for r in
        with visits as (
          select u.user_id, u.client_id, e.studio_id, b.entry_id, e.starts_at,
                 coalesce(e.ends_at, e.starts_at + interval '1 hour') as ended_at
            from public.schedule_bookings b
            join public.schedule_entries e on e.id = b.entry_id
            join public.studios s on s.id = e.studio_id and s.format = t.format
          left join public.clients c on c.id = b.client_id
          cross join lateral (
            select coalesce(b.user_id, c.user_id) as user_id,
                   coalesce(c.id, (select c2.id from public.clients c2
                                    where c2.user_id = b.user_id order by c2.created_at limit 1)) as client_id
          ) u
           where b.status = 'attended'
             and coalesce(e.kind, 'group') in ('group', 'personal')
             and u.user_id is not null
        ),
        numbered as (
          select v.*, row_number() over (partition by v.user_id order by v.starts_at, v.entry_id) as n
            from visits v
           where v.user_id in (select x.user_id from visits x where x.ended_at >= v_since)
        )
        select distinct on (v.user_id) v.user_id, v.client_id, v.studio_id, v.entry_id, v.n
          from numbered v
         where (v.n in (10, 25, 50) or v.n % 100 = 0)
           and v.ended_at >= v_since
           and v.ended_at + make_interval(hours => v_n) <= p_now
           and not exists (
             select 1 from public.push_trigger_log lg
              where lg.trigger_key = t.key and lg.user_id = v.user_id and lg.ref = v.n::text
           )
           and public.push_trigger_allowed(t, v.user_id)
         order by v.user_id, v.n desc
         limit 500
      loop
        if public.push_trigger_send(t, r.user_id, r.studio_id, r.n::text,
             public.push_trigger_vars(r.client_id, r.studio_id, r.entry_id, null, null,
               jsonb_build_object('count', r.n::text), p_now)) then
          v_sent := v_sent + 1;
        end if;
      end loop;

    else
      null;
    end case;
  end loop;

  return v_sent;
end;
$function$;
revoke all on function public.push_triggers_run(timestamptz) from public, anon, authenticated;
grant execute on function public.push_triggers_run(timestamptz) to service_role;

notify pgrst, 'reload schema';
