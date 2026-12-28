-- «Аудиоаналитика»: скрипт для ИИ, отметка «Разобрано», почему разговор без
-- оценки, хранение файла пересчёта (решение владельца 2026-12-28).
--
--   * audio_script — скрипт продаж, прайс и правила студии по полям. Четыре поля
--     — сценарии (встреча, продажа, продление, звонок): каждому соответствует
--     метрика audio_metrics.script_key, её текст — поле скрипта. Поэтому баллы,
--     дашборд и голоса за оценки работают как у обычных метрик. Когда сценарий
--     применим и как ставить балл — в коде сервиса (app/pipeline/script.py);
--     прайс, возражения и правила сервис прикладывает к каждой оценке;
--   * «Разобрано» — руководитель обсудил разбор смены с сотрудником;
--   * файл пересчёта — transcripts/<смена>.json: правило бакета стирает через 60
--     дней только recordings/, а этот файл сервис хранит дольше (config.py).

-- 1) Скрипт ---------------------------------------------------------------------
create table if not exists public.audio_script (
  id boolean primary key default true check (id),
  fields jsonb not null default '{}',
  updated_at timestamptz,
  updated_by_name text not null default ''
);
insert into public.audio_script (id) values (true) on conflict do nothing;
alter table public.audio_script enable row level security;
revoke all on public.audio_script from public, anon, authenticated;
grant all on public.audio_script to service_role;

alter table public.audio_metrics add column if not exists script_key text;
create unique index if not exists audio_metrics_script_key on public.audio_metrics (script_key)
  where script_key is not null;

create or replace function public.audio_script_get()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.audio_need('manage');
  return (select jsonb_build_object('fields', s.fields, 'updated_at', s.updated_at,
                                    'updated_by_name', s.updated_by_name)
            from public.audio_script s where s.id);
end;
$$;

create or replace function public.audio_script_save(p_fields jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_keys constant text[] := array['about', 'prices', 'meeting', 'sale', 'renewal', 'call', 'objections', 'rules'];
  v_clean jsonb := '{}';
  v_text text;
  k text;
  s record;
begin
  perform public.audio_need('manage');
  foreach k in array v_keys loop
    v_text := btrim(coalesce(p_fields ->> k, ''), E' \t\r\n');
    if char_length(v_text) > 15000 then raise exception 'В одном поле — не больше 15 000 знаков'; end if;
    if k in ('meeting', 'sale', 'renewal', 'call') and char_length(v_text) between 1 and 29 then
      raise exception 'Сценарий слишком короткий: опишите шаги или оставьте поле пустым';
    end if;
    v_clean := v_clean || jsonb_build_object(k, v_text);
  end loop;
  update public.audio_script
     set fields = v_clean, updated_at = now(), updated_by_name = coalesce(public.audio_me(), '') where id;

  for s in select * from (values
      ('meeting', 'Встреча новой клиентки', -4), ('sale', 'Продажа после пробного', -3),
      ('renewal', 'Продление абонемента', -2), ('call', 'Звонок: запись на пробное', -1)) v(key, name, pos) loop
    v_text := v_clean ->> s.key;
    if v_text = '' then
      -- Поле очистили: сценарий не оценивается, прежние оценки остаются.
      update public.audio_metrics set active = false, updated_at = now() where script_key = s.key and active;
    else
      insert into public.audio_metrics (name, prompt, script_key, position)
      values (s.name, v_text, s.key, s.pos)
      on conflict (script_key) where script_key is not null
        do update set prompt = excluded.prompt, active = true, updated_at = now();
    end if;
  end loop;
end;
$$;

-- Метрики скрипта правятся только в скрипте.
create or replace function public.audio_metrics_script_guard(p_id uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if exists (select 1 from public.audio_metrics where id = p_id and script_key is not null) then
    raise exception 'Эта оценка берётся из скрипта — поправьте его в «Скрипте для ИИ»';
  end if;
end;
$$;

create or replace function public.audio_metrics_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.audio_need('manage');
  return (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'prompt', m.prompt,
      'scale_max', m.scale_max, 'active', m.active, 'script_key', m.script_key,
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
  perform public.audio_metrics_script_guard(p_id);
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Укажите название метрики'; end if;
  if char_length(btrim(coalesce(p_prompt, ''))) < 10 then raise exception 'Опишите, что и как оценивать'; end if;
  if char_length(p_prompt) > 60000 then raise exception 'Инструкция длиннее 60 000 знаков'; end if;
  if p_id is null then
    insert into public.audio_metrics (name, prompt, scale_max, position)
    values (btrim(p_name), p_prompt, coalesce(p_scale, 10),
            (select greatest(coalesce(max(position), 0), 0) + 1 from public.audio_metrics))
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
  perform public.audio_metrics_script_guard(p_id);
  update public.audio_metrics set active = coalesce(p_active, true), updated_at = now() where id = p_id;
  if not found then raise exception 'Метрика не найдена'; end if;
end;
$$;

create or replace function public.audio_metric_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.audio_need('manage');
  perform public.audio_metrics_script_guard(p_id);
  delete from public.audio_metrics where id = p_id;
end;
$$;

-- 2) «Разобрано» и причина, почему разговор без оценки ------------------------------
alter table public.audio_recordings
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by_name text not null default '',
  add column if not exists review_note text not null default '';
alter table public.audio_dialogs add column if not exists skip_reason text;

create or replace function public.audio_review_set(p_id uuid, p_reviewed boolean, p_note text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.audio_need('view');
  if char_length(coalesce(p_note, '')) > 2000 then raise exception 'Комментарий длиннее 2000 знаков'; end if;
  if p_reviewed then
    update public.audio_recordings
       set reviewed_at = now(), reviewed_by_name = coalesce(public.audio_me(), ''),
           review_note = btrim(coalesce(p_note, ''))
     where id = p_id and status = 'done';
    if not found then raise exception 'Сначала дождитесь разбора смены'; end if;
  else
    update public.audio_recordings set reviewed_at = null, reviewed_by_name = '', review_note = '' where id = p_id;
    if not found then raise exception 'Смена не найдена'; end if;
  end if;
end;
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
      'created_at', r.created_at, 'has_audio', r.audio_key is not null,
      'reviewed_at', r.reviewed_at, 'reviewed_by_name', r.reviewed_by_name, 'review_note', r.review_note)
    -- Расходы видит только тот, кто ими управляет.
    || case when public.audio_can_manage() then jsonb_build_object(
      'cost_usd', r.cost_usd, 'asr_seconds', r.asr_seconds, 'llm_calls', r.llm_calls,
      'llm_input_tokens', r.llm_input_tokens, 'llm_output_tokens', r.llm_output_tokens) else '{}'::jsonb end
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
              or (p_status = 'to_review' and r.status = 'done' and r.reviewed_at is null)
              or (p_status = 'reviewed' and r.reviewed_at is not null)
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
          'type', d.type, 'brief', d.brief, 'skip_reason', d.skip_reason,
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

-- 3) Файл пересчёта лежит отдельно от звука — стирается вместе со сменой ------------------
create or replace function public.audio_files_purge_ad()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'audio_releases' then
    insert into public.audio_file_purge (prefix) values (to_jsonb(old) ->> 'key');
  else
    insert into public.audio_file_purge (prefix)
    values ('recordings/' || old.id || '/'), ('transcripts/' || old.id || '.json');
  end if;
  return null;
end;
$$;

-- 4) Права на новое --------------------------------------------------------------------
revoke all on function public.audio_script_get(), public.audio_script_save(jsonb),
  public.audio_review_set(uuid, boolean, text), public.audio_metrics_script_guard(uuid)
  from public, anon, authenticated;
grant execute on function public.audio_script_get(), public.audio_script_save(jsonb),
  public.audio_review_set(uuid, boolean, text), public.audio_metrics_script_guard(uuid) to service_role;
grant execute on function public.audio_script_get(), public.audio_script_save(jsonb),
  public.audio_review_set(uuid, boolean, text) to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'audio_worker') then
    grant select on public.audio_script to audio_worker;
    drop policy if exists "audio service" on public.audio_script;
    create policy "audio service" on public.audio_script for select to audio_worker using (true);
  end if;
end;
$$;
