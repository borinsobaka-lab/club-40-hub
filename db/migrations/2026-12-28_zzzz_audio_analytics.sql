-- «Аудиоаналитика» в портале — решение владельца 2026-12-28: отдельный сервис
-- (репозиторий audio-analitics) закрывается, раздел живёт здесь. Что
-- перенесено, устройство, подключение и что дальше — AUDIO_ANALYTICS.md.
--
-- Приложение на стойке пишет смену и отправляет её частями в сервис
-- integrations/audio-analytics (https://audio.base40.fit). Сервис хранит файлы
-- в Cloudflare R2, по нажатию «Обработать» распознаёт речь, делит смену на
-- разговоры и оценивает их по метрикам. Всё, кроме самих файлов, — здесь:
--   * таблицы audio_* напрямую не читает никто, кроме сервиса (роль
--     audio_worker): портал работает функциями audio_*, они сами проверяют
--     права (расшифровки разговоров — самое чувствительное, что тут есть);
--   * очередь разбора — статус смены (queued), сервис берёт её отсюда;
--   * запись и сборки приложения отдаёт сервис — по одноразовому пропуску
--     (audio_ticket): своих входов и паролей у него нет;
--   * точки продажи — клубы, менеджеры — администраторы справочника
--     «Сотрудники»: отдельных списков, как в прежнем сервисе, нет.

-- 1) Права ------------------------------------------------------------------------
insert into public.access_permissions (key, block, label, hint, scope, levels, target, sort_order) values
  ('audio.own', 'sections', 'Аудиоаналитика: свои смены',
   'Раздел «Аудиоаналитика»: только свои записанные смены, их разбор и договорённости.',
   'network', '{on}', null, 160),
  ('audio.view', 'sections', 'Аудиоаналитика: все смены',
   'Записи и разборы смен всех сотрудников во всех клубах, итоги договорённостей.',
   'network', '{on}', null, 161),
  ('audio.manage', 'sections', 'Аудиоаналитика: управление',
   'Всё в разделе: запуск разбора (стоит денег), удаление смен, метрики, приложение записи, настройки.',
   'network', '{on}', null, 162)
on conflict (key) do update
  set block = excluded.block, label = excluded.label, hint = excluded.hint, scope = excluded.scope,
      levels = excluded.levels, target = excluded.target, sort_order = excluded.sort_order;

-- Вне модели прав (нет строки access_user_rights) — владелец клуба.
create or replace function public.audio_has(_user_id uuid, _right text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when _user_id is null then false
    when exists (select 1 from public.access_user_rights where user_id = _user_id)
      then public.access_has_right(_user_id, _right)
    else exists (select 1 from public.user_roles where user_id = _user_id and role = 'owner')
  end
$$;

create or replace function public.audio_can_manage()
returns boolean language sql stable security definer set search_path = public as $$
  select public.audio_has(auth.uid(), 'audio.manage')
$$;
create or replace function public.audio_can_view_all()
returns boolean language sql stable security definer set search_path = public as $$
  select public.audio_has(auth.uid(), 'audio.view') or public.audio_has(auth.uid(), 'audio.manage')
$$;
create or replace function public.audio_can_open()
returns boolean language sql stable security definer set search_path = public as $$
  select public.audio_can_view_all() or public.audio_has(auth.uid(), 'audio.own')
$$;

-- 2) Таблицы ------------------------------------------------------------------------
create table if not exists public.audio_settings (
  id boolean primary key default true check (id),
  -- Ключ приложения записи: в базе — только SHA-256, сам ключ показывается один раз.
  app_key_hash text,
  app_key_at timestamptz,
  app_key_by text,
  -- Клубы, которых нет в списке приложения.
  hidden_studio_ids uuid[] not null default '{}',
  -- Пишет сервис: свой адрес, когда был на связи, чего ему не хватает.
  service_url text,
  service_seen_at timestamptz,
  service_problems text[] not null default '{}'
);
insert into public.audio_settings (id) values (true) on conflict do nothing;

-- Кто из людей портала — какой сотрудник справочника (для «своих» смен).
create table if not exists public.audio_people (
  user_id uuid primary key references auth.users(id) on delete cascade,
  trainer_id uuid not null references public.trainers(id) on delete cascade
);

-- Точки прежнего сервиса: приложения, собранные до переезда, присылают их id.
create table if not exists public.audio_studio_aliases (
  legacy_id uuid primary key,
  studio_id uuid not null references public.studios(id) on delete cascade
);

create table if not exists public.audio_recordings (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios(id) on delete cascade,
  trainer_id uuid references public.trainers(id) on delete set null,
  -- Снимок имени: сотрудник ушёл из справочника — смена подписана.
  trainer_name text not null default '',
  -- День смены по часам компьютера на стойке.
  date date not null,
  -- recording — пишется, uploaded — ждёт запуска, queued — в очереди,
  -- processing — разбирается, done — готово, error — ошибка.
  status text not null default 'recording'
    check (status in ('recording', 'uploaded', 'queued', 'processing', 'done', 'error')),
  status_detail text not null default '',
  status_changed_at timestamptz not null default now(),
  -- Очередь: распознать речь заново, попытки, живой ли разбор (раз в 30 с).
  full_rerun boolean not null default false,
  queued_at timestamptz,
  attempts int not null default 0,
  heartbeat_at timestamptz,
  audio_key text,
  total_duration_s double precision,
  speech_duration_s double precision,
  created_at timestamptz not null default now(),
  -- Итоги смены.
  dialogs_total int not null default 0,
  sales_count int not null default 0,
  summary jsonb,
  -- Стоимость последнего разбора и из чего она сложилась.
  asr_seconds double precision,
  llm_input_tokens bigint not null default 0,
  llm_output_tokens bigint not null default 0,
  llm_calls int not null default 0,
  cost_usd double precision
);
create index if not exists audio_recordings_date_idx on public.audio_recordings (date desc, created_at desc);
create index if not exists audio_recordings_trainer_idx on public.audio_recordings (trainer_id, date);
create index if not exists audio_recordings_studio_idx on public.audio_recordings (studio_id, date);
create index if not exists audio_recordings_queue_idx on public.audio_recordings (queued_at)
  where status in ('queued', 'processing');

create table if not exists public.audio_segments (
  recording_id uuid not null references public.audio_recordings(id) on delete cascade,
  idx int not null check (idx >= 0),
  key text not null,
  uploaded_at timestamptz not null default now(),
  primary key (recording_id, idx)
);

create table if not exists public.audio_transcripts (
  recording_id uuid primary key references public.audio_recordings(id) on delete cascade,
  provider text not null default 'elevenlabs',
  language text not null default '',
  -- Слова с таймкодами — файлом в хранилище: пересчёт берёт их оттуда.
  key text,
  text text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.audio_metrics (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 255),
  prompt text not null check (char_length(prompt) between 10 and 60000),
  scale_max int not null default 10 check (scale_max between 2 and 100),
  active boolean not null default true,
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.audio_dialogs (
  id uuid primary key default gen_random_uuid(),
  recording_id uuid not null references public.audio_recordings(id) on delete cascade,
  start_s double precision not null,
  end_s double precision not null,
  type text not null check (type in ('sale', 'consultation', 'refusal', 'service', 'irrelevant')),
  brief text not null default ''
);
create index if not exists audio_dialogs_recording_idx on public.audio_dialogs (recording_id, start_s);

create table if not exists public.audio_turns (
  id bigint generated always as identity primary key,
  dialog_id uuid not null references public.audio_dialogs(id) on delete cascade,
  speaker text not null default '',
  is_manager boolean,
  start_s double precision not null,
  end_s double precision not null,
  text text not null
);
create index if not exists audio_turns_dialog_idx on public.audio_turns (dialog_id, start_s);

create table if not exists public.audio_evaluations (
  dialog_id uuid not null references public.audio_dialogs(id) on delete cascade,
  metric_id uuid not null references public.audio_metrics(id) on delete cascade,
  recording_id uuid not null references public.audio_recordings(id) on delete cascade,
  applicable boolean not null default false,
  score int,
  good jsonb not null default '[]',
  bad jsonb not null default '[]',
  comment text not null default '',
  primary key (dialog_id, metric_id)
);
create index if not exists audio_evaluations_recording_idx on public.audio_evaluations (recording_id);
create index if not exists audio_evaluations_metric_idx on public.audio_evaluations (metric_id);

-- «Согласен / не согласен» с оценкой. Разговоры при пересчёте создаются
-- заново — голос остаётся (dialog_id пустеет, место помнит dialog_start_s):
-- по несогласиям правят промпт, и пересчёт не должен их стирать.
create table if not exists public.audio_feedback (
  id uuid primary key default gen_random_uuid(),
  recording_id uuid not null references public.audio_recordings(id) on delete cascade,
  dialog_id uuid references public.audio_dialogs(id) on delete set null,
  dialog_start_s double precision,
  metric_id uuid not null references public.audio_metrics(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  author_name text not null default '',
  subject_name text not null default '',
  agree boolean not null,
  comment text not null default '' check (char_length(comment) <= 2000),
  created_at timestamptz not null default now()
);
create unique index if not exists audio_feedback_one_vote
  on public.audio_feedback (dialog_id, metric_id, user_id);
create index if not exists audio_feedback_recording_idx on public.audio_feedback (recording_id);
create index if not exists audio_feedback_metric_idx on public.audio_feedback (metric_id);

-- Договорённости по итогам смены: незакрытая всплывает в следующих сменах
-- того же сотрудника.
create table if not exists public.audio_agreements (
  id uuid primary key default gen_random_uuid(),
  recording_id uuid not null references public.audio_recordings(id) on delete cascade,
  trainer_id uuid references public.trainers(id) on delete set null,
  trainer_name text not null default '',
  day_date date not null,
  dialog_id uuid references public.audio_dialogs(id) on delete set null,
  dialog_start_s double precision,
  text text not null check (char_length(btrim(text)) between 3 and 2000),
  status text not null default 'open' check (status in ('open', 'done', 'missed', 'cancelled')),
  resolved_at timestamptz,
  resolved_by_name text not null default '',
  resolved_recording_id uuid references public.audio_recordings(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_by_name text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists audio_agreements_recording_idx on public.audio_agreements (recording_id);
create index if not exists audio_agreements_open_idx on public.audio_agreements (trainer_id, day_date)
  where status = 'open';

-- Сборки приложения записи: их раздаёт автообновление.
create table if not exists public.audio_releases (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('darwin', 'windows')),
  version text not null check (version ~ '^\d+\.\d+\.\d+'),
  notes text not null default '',
  key text not null,
  signature text not null,
  size_bytes bigint not null default 0,
  published boolean not null default true,
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  unique (platform, version)
);

-- Файлы удалённых смен и сборок — сервис стирает их из хранилища.
create table if not exists public.audio_file_purge (
  id bigint generated always as identity primary key,
  prefix text not null,
  created_at timestamptz not null default now(),
  attempts int not null default 0,
  next_at timestamptz not null default now(),
  last_error text
);

-- Пропуск к сервису: слушать запись смены или выложить сборку.
create table if not exists public.audio_tickets (
  token_hash text primary key,
  kind text not null check (kind in ('audio', 'release')),
  recording_id uuid references public.audio_recordings(id) on delete cascade,
  user_name text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

do $$
declare
  t text;
begin
  foreach t in array array['audio_settings', 'audio_people', 'audio_studio_aliases', 'audio_recordings',
    'audio_segments', 'audio_transcripts', 'audio_metrics', 'audio_dialogs', 'audio_turns', 'audio_evaluations',
    'audio_feedback', 'audio_agreements', 'audio_releases', 'audio_file_purge', 'audio_tickets'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end;
$$;

-- 3) Триггеры -----------------------------------------------------------------------
create or replace function public.audio_recordings_status_bu()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status or new.status_detail is distinct from old.status_detail then
    new.status_changed_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists audio_recordings_status_bu on public.audio_recordings;
create trigger audio_recordings_status_bu before update on public.audio_recordings
  for each row execute function public.audio_recordings_status_bu();

-- Удалили смену (и вместе с клубом) или сборку — файлы в очередь на стирание.
create or replace function public.audio_files_purge_ad()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.audio_file_purge (prefix)
  values (case when tg_table_name = 'audio_releases' then to_jsonb(old) ->> 'key' else 'recordings/' || old.id || '/' end);
  return null;
end;
$$;
drop trigger if exists audio_recordings_purge_ad on public.audio_recordings;
create trigger audio_recordings_purge_ad after delete on public.audio_recordings
  for each row execute function public.audio_files_purge_ad();
drop trigger if exists audio_releases_purge_ad on public.audio_releases;
create trigger audio_releases_purge_ad after delete on public.audio_releases
  for each row execute function public.audio_files_purge_ad();

-- 4) Помощники ----------------------------------------------------------------------
create or replace function public.audio_need(p_level text)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not (case p_level when 'manage' then public.audio_can_manage()
                       when 'view' then public.audio_can_view_all()
                       else public.audio_can_open() end) then
    raise exception using errcode = '42501', message = 'Нет доступа к разделу «Аудиоаналитика»';
  end if;
end;
$$;

create or replace function public.audio_me()
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(btrim(full_name), ''), 'Сотрудник') from public.profiles where id = auth.uid()
$$;

-- Сотрудник справочника за человеком портала: отмечен в настройках раздела
-- или связан с администратором в приложении клуба (app_admin_links).
create or replace function public.audio_my_trainer()
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce((select trainer_id from public.audio_people where user_id = auth.uid()),
                  public.app_admin_of(auth.uid()))
$$;

-- Разбор потерян: сервис не отмечался 10 минут (сам он вернёт смену в работу через 5).
create or replace function public.audio_is_stale(r public.audio_recordings)
returns boolean language sql stable set search_path = public as $$
  select r.status = 'processing' and coalesce(r.heartbeat_at, r.status_changed_at) < now() - interval '10 minutes'
$$;

-- Смена, если вызывающий может её видеть. Чужая — «не найдена», а не «нельзя».
create or replace function public.audio_visible(p_id uuid)
returns public.audio_recordings language plpgsql stable security definer set search_path = public as $$
declare
  r public.audio_recordings;
begin
  perform public.audio_need('open');
  select * into r from public.audio_recordings where id = p_id;
  if r.id is null or not (public.audio_can_view_all() or coalesce(r.trainer_id = public.audio_my_trainer(), false)) then
    raise exception using errcode = 'P0002', message = 'Смена не найдена';
  end if;
  return r;
end;
$$;

-- Метрики смены: сколько раз сработала, средняя оценка.
create or replace function public.audio_metric_stats(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('metric_id', q.id, 'name', q.name, 'scale_max', q.scale_max,
           'triggered', q.n, 'avg_score', q.score) order by q.position, q.name), '[]')
    from (select m.id, m.name, m.scale_max, m.position,
                 count(*) filter (where e.applicable) as n,
                 round(avg(e.score) filter (where e.applicable), 1) as score
            from public.audio_evaluations e join public.audio_metrics m on m.id = e.metric_id
           where e.recording_id = p_id
           group by m.id) q
$$;

create or replace function public.audio_recording_json(r public.audio_recordings)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', r.id, 'studio_id', r.studio_id,
      'studio_name', (select name from public.studios where id = r.studio_id),
      'trainer_id', r.trainer_id,
      'trainer_name', coalesce((select full_name from public.trainers where id = r.trainer_id), nullif(r.trainer_name, '')),
      'date', r.date, 'status', r.status, 'status_detail', r.status_detail,
      'status_changed_at', r.status_changed_at, 'stale', public.audio_is_stale(r),
      'total_duration_s', r.total_duration_s, 'speech_duration_s', r.speech_duration_s,
      'created_at', r.created_at, 'has_audio', r.audio_key is not null)
    -- Расходы видит только тот, кто ими управляет.
    || case when public.audio_can_manage() then jsonb_build_object(
      'cost_usd', r.cost_usd, 'asr_seconds', r.asr_seconds, 'llm_calls', r.llm_calls,
      'llm_input_tokens', r.llm_input_tokens, 'llm_output_tokens', r.llm_output_tokens) else '{}'::jsonb end
$$;

create or replace function public.audio_agreement_json(a public.audio_agreements)
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(a) - 'created_by' - 'trainer_name' || jsonb_build_object(
    'mine', coalesce(a.created_by = auth.uid(), false),
    'trainer_name', coalesce((select full_name from public.trainers where id = a.trainer_id), a.trainer_name))
$$;

-- 5) Чтение -------------------------------------------------------------------------
create or replace function public.audio_status()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.audio_settings%rowtype;
  v_all boolean := public.audio_can_view_all();
  v_trainer uuid := public.audio_my_trainer();
begin
  if not public.audio_can_open() then return null; end if;
  select * into s from public.audio_settings where id;
  return jsonb_build_object(
    'can_manage', public.audio_can_manage(), 'can_view_all', v_all, 'trainer_id', v_trainer,
    'service_url', s.service_url, 'service_seen_at', s.service_seen_at,
    'service_online', coalesce(s.service_seen_at > now() - interval '3 minutes', false),
    'service_problems', case when public.audio_can_manage() then to_jsonb(s.service_problems) else '[]'::jsonb end,
    'has_key', s.app_key_hash is not null, 'key_at', s.app_key_at, 'key_by', s.app_key_by,
    'open_agreements', (select count(*) from public.audio_agreements a
                         where a.status = 'open' and (v_all or a.trainer_id = v_trainer)));
end;
$$;

-- Клубы и сотрудники для фильтров и настроек.
create or replace function public.audio_directory()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.audio_need('open');
  return jsonb_build_object(
    'studios', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'address', s.address,
                         'hidden', s.id = any (c.hidden_studio_ids)) order by s.name), '[]')
                  from public.studios s cross join public.audio_settings c),
    'trainers', case when not public.audio_can_view_all() then '[]'::jsonb else (
        select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.full_name) order by t.full_name), '[]')
          from public.trainers t
         where t.role in ('admin', 'senior_admin')
            or exists (select 1 from public.audio_recordings r where r.trainer_id = t.id)) end);
end;
$$;

create or replace function public.audio_days(
  p_studios uuid[] default null, p_trainer uuid default null, p_status text default null,
  p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_all boolean := public.audio_can_view_all();
  v_trainer uuid := public.audio_my_trainer();
begin
  perform public.audio_need('open');
  return (
    with rows as (
      select r.* from public.audio_recordings r
       where (v_all or r.trainer_id = v_trainer)
         and (coalesce(cardinality(p_studios), 0) = 0 or r.studio_id = any (p_studios))
         and (p_trainer is null or r.trainer_id = p_trainer)
         and (p_status is null
              or (p_status = 'work' and r.status in ('queued', 'processing'))
              or r.status = p_status)
    ), page as (
      select * from rows order by date desc, created_at desc
       limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'total', (select count(*) from rows),
      'live', (select count(*) from rows where status = 'recording'),
      'waiting', (select count(*) from rows where status = 'uploaded'),
      'rows', (select coalesce(jsonb_agg(public.audio_recording_json(p::public.audio_recordings)
                 || jsonb_build_object('metrics', public.audio_metric_stats(p.id),
                                       'dialogs_total', p.dialogs_total, 'sales_count', p.sales_count)
                 order by p.date desc, p.created_at desc), '[]') from page p)));
end;
$$;

create or replace function public.audio_report(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.audio_recordings := public.audio_visible(p_id);
begin
  return jsonb_build_object(
    'recording', public.audio_recording_json(r),
    'dialogs_total', r.dialogs_total, 'sales_count', r.sales_count, 'summary', r.summary,
    'metrics', public.audio_metric_stats(p_id),
    'dialogs', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'start_s', d.start_s, 'end_s', d.end_s,
          'type', d.type, 'brief', d.brief,
          'evaluations', (select coalesce(jsonb_agg(jsonb_build_object('metric_id', m.id, 'metric_name', m.name,
                'scale_max', m.scale_max, 'applicable', e.applicable, 'score', e.score, 'good', e.good, 'bad', e.bad,
                'comment', e.comment) order by m.position, m.name), '[]')
              from public.audio_evaluations e join public.audio_metrics m on m.id = e.metric_id
             where e.dialog_id = d.id)) order by d.start_s), '[]')
        from public.audio_dialogs d where d.recording_id = p_id),
    'feedback', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'dialog_id', f.dialog_id,
          'metric_id', f.metric_id, 'agree', f.agree, 'comment', f.comment, 'author_name', f.author_name,
          'mine', coalesce(f.user_id = auth.uid(), false)) order by f.created_at), '[]')
        from public.audio_feedback f where f.recording_id = p_id and f.dialog_id is not null),
    'agreements', (select coalesce(jsonb_agg(public.audio_agreement_json(a) order by a.created_at), '[]')
        from public.audio_agreements a where a.recording_id = p_id),
    -- Незакрытое с прошлых смен: сегодняшняя договорённость — ещё не долг.
    'carried', (select coalesce(jsonb_agg(public.audio_agreement_json(a) order by a.day_date desc, a.created_at), '[]')
        from public.audio_agreements a
       where a.trainer_id = r.trainer_id and a.status = 'open' and a.day_date < r.date));
end;
$$;

create or replace function public.audio_turns_of(p_dialog uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_recording uuid := (select recording_id from public.audio_dialogs where id = p_dialog);
begin
  perform public.audio_visible(v_recording);
  return (select coalesce(jsonb_agg(jsonb_build_object('speaker', t.speaker, 'is_manager', t.is_manager,
            'start_s', t.start_s, 'text', t.text) order by t.start_s, t.id), '[]')
            from public.audio_turns t where t.dialog_id = p_dialog);
end;
$$;

-- Показатели набора смен. Конверсия — по сумме, а не среднее дневных: иначе
-- день с одним разговором весит столько же, сколько день с двадцатью.
create or replace function public.audio_totals(r public.audio_recordings[])
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('shifts', count(*), 'dialogs', coalesce(sum(x.dialogs_total), 0),
      'sales', coalesce(sum(x.sales_count), 0),
      'conversion', round(sum(x.sales_count)::numeric / nullif(sum(x.dialogs_total), 0), 4),
      'speech_seconds', coalesce(sum(x.speech_duration_s), 0))
    || case when public.audio_can_manage()
            then jsonb_build_object('cost_usd', coalesce(sum(x.cost_usd), 0)) else '{}'::jsonb end
    from unnest(r) x
$$;

-- Дашборд: период рядом с предыдущим такой же длины.
create or replace function public.audio_summary(
  p_from date, p_to date, p_trainer uuid default null, p_studios uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_all boolean := public.audio_can_view_all();
  v_trainer uuid := p_trainer;
  v_prev_from date;
begin
  perform public.audio_need('open');
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Конец периода раньше начала'; end if;
  if p_to - p_from >= 730 then raise exception 'Период длиннее двух лет'; end if;
  if not v_all then
    v_trainer := public.audio_my_trainer();
    if v_trainer is null then
      return jsonb_build_object('unlinked', true);
    end if;
  end if;
  v_prev_from := p_from - (p_to - p_from + 1);
  return (
    with recs as (
      select r as rec, r.id, r.trainer_id, r.date, r.date >= p_from as cur
        from public.audio_recordings r
       where r.status = 'done' and r.date between v_prev_from and p_to
         and (v_trainer is null or r.trainer_id = v_trainer)
         and (coalesce(cardinality(p_studios), 0) = 0 or r.studio_id = any (p_studios))
    ), scores as (
      select e.metric_id, recs.trainer_id, recs.date, recs.cur, sum(e.score)::numeric as s, count(e.score) as n
        from recs join public.audio_evaluations e on e.recording_id = recs.id
       where e.applicable and e.score is not null
       group by 1, 2, 3, 4
    ), people as (
      select trainer_id, array_agg(rec) as recs, max((rec).trainer_name) as snapshot from recs where cur group by 1
    ), by_person as (
      select sc.trainer_id, sc.metric_id,
             round(sum(s) filter (where cur) / nullif(sum(n) filter (where cur), 0), 1) as score,
             round(sum(s) filter (where not cur) / nullif(sum(n) filter (where not cur), 0), 1) as prev,
             coalesce(sum(n) filter (where cur), 0) as n
        from scores sc group by 1, 2
    ), by_metric as (
      select sc.metric_id,
             round(sum(s) filter (where cur) / nullif(sum(n) filter (where cur), 0), 1) as score,
             round(sum(s) filter (where not cur) / nullif(sum(n) filter (where not cur), 0), 1) as prev,
             coalesce(sum(n) filter (where cur), 0) as n
        from scores sc group by 1
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to, 'prev_from', v_prev_from, 'prev_to', p_from - 1,
      'totals', public.audio_totals((select array_agg(rec) from recs where cur)),
      'previous', public.audio_totals((select array_agg(rec) from recs where not cur)),
      'metrics', (select coalesce(jsonb_agg(jsonb_build_object('metric_id', m.id, 'name', m.name,
            'scale_max', m.scale_max, 'triggered', b.n, 'avg_score', b.score, 'prev_avg_score', b.prev)
            order by m.position, m.name), '[]')
          from by_metric b join public.audio_metrics m on m.id = b.metric_id),
      'people', (select coalesce(jsonb_agg(jsonb_build_object('trainer_id', p.trainer_id,
            'name', coalesce(t.full_name, nullif(p.snapshot, ''), 'Сотрудник не указан'),
            'totals', public.audio_totals(p.recs),
            'metrics', (select coalesce(jsonb_agg(jsonb_build_object('metric_id', m.id, 'name', m.name,
                  'scale_max', m.scale_max, 'triggered', b.n, 'avg_score', b.score, 'prev_avg_score', b.prev)
                  order by m.position, m.name), '[]')
                from by_person b join public.audio_metrics m on m.id = b.metric_id
               where b.trainer_id is not distinct from p.trainer_id and b.n > 0))
            order by (select sum(x.dialogs_total) from unnest(p.recs) x) desc, t.full_name), '[]')
          from people p left join public.trainers t on t.id = p.trainer_id),
      'trend', (select coalesce(jsonb_agg(jsonb_build_object('date', d.date, 'totals', public.audio_totals(d.recs),
            'scores', (select coalesce(jsonb_object_agg(q.metric_id, q.score), '{}')
                         from (select sc.metric_id, round(sum(sc.s) / sum(sc.n), 1) as score from scores sc
                                where sc.cur and sc.date = d.date group by 1) q)) order by d.date), '[]')
          from (select date, array_agg(rec) as recs from recs where cur group by 1) d)));
end;
$$;

-- 6) Смены: завершить, разобрать, удалить -----------------------------------------------
-- Смена, которую приложение не закрыло само (вылет, закрытый ноутбук).
create or replace function public.audio_finish(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.audio_recordings;
begin
  perform public.audio_need('manage');
  select * into r from public.audio_recordings where id = p_id for update;
  if r.id is null then raise exception 'Смена не найдена'; end if;
  if r.status <> 'recording' then raise exception 'Запись этой смены уже завершена'; end if;
  if not exists (select 1 from public.audio_segments where recording_id = p_id) then
    raise exception 'Приложение не загрузило ни одной части записи — такую смену можно только удалить';
  end if;
  update public.audio_recordings
     set status = 'uploaded', status_detail = 'Завершена вручную из портала' where id = p_id;
end;
$$;

-- Разбор запускают руками: за пустые дни и проверки микрофона платить незачем.
-- p_full — распознать речь заново; иначе берётся расшифровка прошлого раза.
create or replace function public.audio_process(p_id uuid, p_full boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.audio_recordings;
begin
  perform public.audio_need('manage');
  select * into r from public.audio_recordings where id = p_id for update;
  if r.id is null then raise exception 'Смена не найдена'; end if;
  if r.status = 'recording' then raise exception 'Запись смены ещё не завершена'; end if;
  if r.status = 'queued' or (r.status = 'processing' and not public.audio_is_stale(r)) then
    raise exception 'Смена уже в очереди на разбор';
  end if;
  update public.audio_recordings
     set status = 'queued', status_detail = '', full_rerun = coalesce(p_full, false),
         queued_at = now(), attempts = 0, heartbeat_at = null
   where id = p_id;
end;
$$;

create or replace function public.audio_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.audio_recordings;
begin
  perform public.audio_need('manage');
  select * into r from public.audio_recordings where id = p_id for update;
  if r.id is null then raise exception 'Смена не найдена'; end if;
  if r.status = 'processing' and not public.audio_is_stale(r) then
    raise exception 'Смена сейчас разбирается — дождитесь окончания';
  end if;
  delete from public.audio_recordings where id = p_id;
end;
$$;

-- 7) Договорённости и отзывы ---------------------------------------------------------------
create or replace function public.audio_agreements_list(p_status text default 'open', p_trainer uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_all boolean := public.audio_can_view_all();
  v_trainer uuid := public.audio_my_trainer();
begin
  perform public.audio_need('open');
  return (select coalesce(jsonb_agg(public.audio_agreement_json(q::public.audio_agreements)
                          order by q.day_date desc, q.created_at desc), '[]')
            from (select a.* from public.audio_agreements a
                   where (v_all or a.trainer_id = v_trainer)
                     and (p_trainer is null or a.trainer_id = p_trainer)
                     and (p_status is null or (p_status = 'closed' and a.status <> 'open') or a.status = p_status)
                   order by a.day_date desc, a.created_at desc limit 300) q);
end;
$$;

create or replace function public.audio_agreement_add(p_recording uuid, p_text text, p_dialog uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.audio_recordings := public.audio_visible(p_recording);
  v_start double precision;
begin
  if char_length(btrim(coalesce(p_text, ''))) < 3 then raise exception 'Напишите, о чём договорились'; end if;
  if p_dialog is not null then
    select start_s into v_start from public.audio_dialogs where id = p_dialog and recording_id = r.id;
    if not found then raise exception 'Разговор не найден в этой смене'; end if;
  end if;
  insert into public.audio_agreements (recording_id, trainer_id, trainer_name, day_date, dialog_id, dialog_start_s,
    text, created_by, created_by_name)
  values (r.id, r.trainer_id, r.trainer_name, r.date, p_dialog, v_start, btrim(p_text), auth.uid(),
    coalesce(public.audio_me(), ''));
end;
$$;

-- Итог подводит тот, кто ведёт разбор: сам себе «выполнено» никто не ставит.
create or replace function public.audio_agreement_mark(p_id uuid, p_status text, p_recording uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.audio_need('view');
  if p_status is null or p_status not in ('open', 'done', 'missed', 'cancelled') then
    raise exception 'Неизвестный итог';
  end if;
  update public.audio_agreements
     set status = p_status,
         resolved_at = case when p_status <> 'open' then now() end,
         resolved_by_name = case when p_status <> 'open' then coalesce(public.audio_me(), '') else '' end,
         resolved_recording_id = case when p_status <> 'open' then
           (select id from public.audio_recordings where id = p_recording) end
   where id = p_id;
  if not found then raise exception 'Договорённость не найдена'; end if;
end;
$$;

create or replace function public.audio_agreement_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.audio_need('open');
  delete from public.audio_agreements a
   where a.id = p_id
     and (public.audio_can_view_all()
          or (a.created_by = auth.uid() and a.status = 'open' and a.trainer_id = public.audio_my_trainer()));
  if not found then raise exception 'Удалить можно только свою открытую договорённость'; end if;
end;
$$;

-- Повторный голос меняет мнение; p_agree null — снять свой.
create or replace function public.audio_vote(p_dialog uuid, p_metric uuid, p_agree boolean, p_comment text default '')
returns void language plpgsql security definer set search_path = public as $$
declare
  d public.audio_dialogs;
  r public.audio_recordings;
begin
  select * into d from public.audio_dialogs where id = p_dialog;
  r := public.audio_visible(d.recording_id);
  if p_agree is null then
    delete from public.audio_feedback where dialog_id = p_dialog and metric_id = p_metric and user_id = auth.uid();
    return;
  end if;
  if not exists (select 1 from public.audio_evaluations where dialog_id = p_dialog and metric_id = p_metric) then
    raise exception 'Оценка не найдена';
  end if;
  insert into public.audio_feedback (recording_id, dialog_id, dialog_start_s, metric_id, user_id, author_name,
    subject_name, agree, comment)
  values (r.id, d.id, d.start_s, p_metric, auth.uid(), coalesce(public.audio_me(), ''), r.trainer_name, p_agree,
    left(btrim(coalesce(p_comment, '')), 2000))
  on conflict (dialog_id, metric_id, user_id)
    do update set agree = excluded.agree, comment = excluded.comment;
end;
$$;

-- 8) Метрики ---------------------------------------------------------------------------------
create or replace function public.audio_metrics_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.audio_need('manage');
  return (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'prompt', m.prompt,
      'scale_max', m.scale_max, 'active', m.active,
      'evaluations', (select count(*) from public.audio_evaluations e where e.metric_id = m.id),
      'agree', (select count(*) from public.audio_feedback f where f.metric_id = m.id and f.agree),
      'disagreements', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'recording_id', f.recording_id,
            'date', r.date, 'start_s', f.dialog_start_s, 'subject_name', f.subject_name,
            'author_name', f.author_name, 'comment', f.comment) order by r.date desc, f.created_at desc), '[]')
          from public.audio_feedback f join public.audio_recordings r on r.id = f.recording_id
         where f.metric_id = m.id and not f.agree)) order by m.position, m.created_at), '[]')
    from public.audio_metrics m);
end;
$$;

create or replace function public.audio_metric_save(p_id uuid, p_name text, p_prompt text, p_scale int)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  perform public.audio_need('manage');
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Укажите название метрики'; end if;
  if char_length(btrim(coalesce(p_prompt, ''))) < 10 then raise exception 'Опишите, что и как оценивать'; end if;
  if char_length(p_prompt) > 60000 then raise exception 'Инструкция длиннее 60 000 знаков'; end if;
  if p_id is null then
    insert into public.audio_metrics (name, prompt, scale_max, position)
    values (btrim(p_name), p_prompt, coalesce(p_scale, 10),
            (select coalesce(max(position), 0) + 1 from public.audio_metrics))
    returning id into v_id;
  else
    update public.audio_metrics
       set name = btrim(p_name), prompt = p_prompt, scale_max = coalesce(p_scale, scale_max), updated_at = now()
     where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Метрика не найдена'; end if;
  end if;
  return v_id;
end;
$$;

create or replace function public.audio_metric_set_active(p_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.audio_need('manage');
  update public.audio_metrics set active = coalesce(p_active, true), updated_at = now() where id = p_id;
  if not found then raise exception 'Метрика не найдена'; end if;
end;
$$;

create or replace function public.audio_metric_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.audio_need('manage');
  delete from public.audio_metrics where id = p_id;
end;
$$;

-- 9) Приложение и настройки --------------------------------------------------------------------
create or replace function public.audio_releases_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.audio_need('manage');
  return (select coalesce(jsonb_agg(to_jsonb(r) - 'key' - 'signature' order by r.created_at desc), '[]')
            from public.audio_releases r);
end;
$$;

create or replace function public.audio_release_publish(p_id uuid, p_published boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.audio_need('manage');
  update public.audio_releases set published = coalesce(p_published, true) where id = p_id;
  if not found then raise exception 'Сборка не найдена'; end if;
end;
$$;

create or replace function public.audio_release_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.audio_need('manage');
  delete from public.audio_releases where id = p_id;
end;
$$;

create or replace function public.audio_app_key_create()
returns text language plpgsql security definer set search_path = public as $$
declare
  v_key text := 'ak_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  perform public.audio_need('manage');
  update public.audio_settings
     set app_key_hash = encode(sha256(convert_to(v_key, 'UTF8')), 'hex'), app_key_at = now(),
         app_key_by = public.audio_me()
   where id;
  return v_key;
end;
$$;

create or replace function public.audio_studio_show(p_studio uuid, p_show boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.audio_need('manage');
  update public.audio_settings
     set hidden_studio_ids = case when p_show then array_remove(hidden_studio_ids, p_studio)
                                  else array_append(array_remove(hidden_studio_ids, p_studio), p_studio) end
   where id;
end;
$$;

-- Люди с правом «свои смены» и кто они в справочнике сотрудников.
create or replace function public.audio_people_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.audio_need('manage');
  return (select coalesce(jsonb_agg(jsonb_build_object('user_id', p.id, 'name', p.full_name,
            'trainer_id', coalesce(a.trainer_id, public.app_admin_of(p.id)), 'auto', a.trainer_id is null)
            order by p.full_name), '[]')
    from public.access_user_rights u
    join public.profiles p on p.id = u.user_id
    left join public.audio_people a on a.user_id = u.user_id
   where public.access_has_right(u.user_id, 'audio.own')
     and not public.access_has_right(u.user_id, 'audio.view')
     and not public.access_has_right(u.user_id, 'audio.manage'));
end;
$$;

create or replace function public.audio_people_set(p_user uuid, p_trainer uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.audio_need('manage');
  if p_trainer is null then
    delete from public.audio_people where user_id = p_user;
  else
    insert into public.audio_people (user_id, trainer_id) values (p_user, p_trainer)
    on conflict (user_id) do update set trainer_id = excluded.trainer_id;
  end if;
end;
$$;

-- Пропуск к сервису: в базе — хэш, действует 10 минут (сборка — час: она большая).
create or replace function public.audio_ticket(p_kind text, p_recording uuid default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if p_kind = 'audio' then
    if (public.audio_visible(p_recording)).audio_key is null then raise exception 'У этой смены нет звука'; end if;
  elsif p_kind = 'release' then
    perform public.audio_need('manage');
  else
    raise exception 'Неизвестный пропуск';
  end if;
  delete from public.audio_tickets where expires_at < now();
  insert into public.audio_tickets (token_hash, kind, recording_id, user_name, expires_at)
  values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), p_kind,
          case when p_kind = 'audio' then p_recording end, coalesce(public.audio_me(), ''),
          now() + case when p_kind = 'release' then interval '1 hour' else interval '10 minutes' end);
  return v_token;
end;
$$;

-- 10) Для сервиса: списки приложения ------------------------------------------------------------
create or replace function public.audio_app_studios()
returns table (id uuid, name text, address text)
language sql stable security definer set search_path = public as $$
  select s.id, s.name, coalesce(s.address, '')
    from public.studios s cross join public.audio_settings c
   where s.id <> all (c.hidden_studio_ids)
   order by s.name
$$;
-- Администраторы, у которых есть хоть один клуб: ушедших из клубов в списке нет.
create or replace function public.audio_app_staff()
returns table (id uuid, full_name text, role text, studio_id uuid)
language sql stable security definer set search_path = public as $$
  select t.id, t.full_name, t.role, (array_agg(ts.studio_id order by ts.created_at))[1]
    from public.trainers t join public.trainer_studios ts on ts.trainer_id = t.id
   where t.role in ('admin', 'senior_admin')
   group by t.id
   order by t.full_name
$$;

-- 11) Права на функции: внутренние — никому, портальные — вошедшим --------------------------------
do $$
declare
  f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname as name from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'audio\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.name in ('audio_status', 'audio_directory', 'audio_days', 'audio_report', 'audio_turns_of', 'audio_summary',
                  'audio_finish', 'audio_process', 'audio_delete', 'audio_agreements_list', 'audio_agreement_add',
                  'audio_agreement_mark', 'audio_agreement_delete', 'audio_vote', 'audio_metrics_list',
                  'audio_metric_save', 'audio_metric_set_active', 'audio_metric_delete', 'audio_releases_list',
                  'audio_release_publish', 'audio_release_delete', 'audio_app_key_create', 'audio_studio_show',
                  'audio_people_list', 'audio_people_set', 'audio_ticket') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end;
$$;

-- 12) Роль сервиса ---------------------------------------------------------------------------------
-- Без пароля: его ставит владелец (AGENT_TASKS.md, Задача 23). Видит только
-- audio_* и два списка выше — ни клиентов, ни денег портала.
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_roles where rolname = 'audio_worker') then
    begin
      create role audio_worker login noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
    exception when insufficient_privilege then
      raise notice 'audio_worker не создана: нет права CREATEROLE';
      return;
    end;
  end if;
  begin
    alter role audio_worker connection limit 20;
    alter role audio_worker set idle_in_transaction_session_timeout = '60s';
  exception when insufficient_privilege then
    raise notice 'audio_worker: настройки роли не изменены';
  end;
  grant usage on schema public to audio_worker;
  foreach t in array array['audio_settings', 'audio_studio_aliases', 'audio_recordings', 'audio_segments',
    'audio_transcripts', 'audio_metrics', 'audio_dialogs', 'audio_turns', 'audio_evaluations', 'audio_feedback',
    'audio_agreements', 'audio_releases', 'audio_file_purge', 'audio_tickets'] loop
    execute format('grant select, insert, update, delete on public.%I to audio_worker', t);
    execute format('drop policy if exists "audio service" on public.%I', t);
    execute format('create policy "audio service" on public.%I to audio_worker using (true) with check (true)', t);
  end loop;
  grant execute on function public.audio_app_studios(), public.audio_app_staff() to audio_worker;
end;
$$;
