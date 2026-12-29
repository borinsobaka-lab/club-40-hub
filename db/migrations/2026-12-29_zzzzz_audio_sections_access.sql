-- «Аудиоаналитика»: доступ к подразделам по одному и фото в списках (решение
-- владельца 2026-12-29: суперадминистратору — весь раздел, администраторам —
-- дашборд, смены и договорённости, и только свои).
--
-- Раньше право было одно на весь раздел: audio.own (свои смены) / audio.view
-- (все) / audio.manage (всё). Теперь:
--   * подразделы — audio.dashboard / .shifts / .agreements / .script / .metrics
--     / .app / .settings. Границу держат функции audio_*, не только меню;
--   * чьи смены видно — audio.view: есть — всех сотрудников во всех клубах, нет
--     — только свои. Права audio.own больше нет: «свои» — по умолчанию;
--   * audio.manage — только работа со сменами: разбор (платный), удаление,
--     стоимость; как и раньше, видит все смены.
-- «О приложении» (инструкция) открыта всем, у кого есть хоть одно право раздела.
--
-- Кому что было открыто — осталось. Меняется только стартовая роль
-- «Администратор клуба»: ей — три подраздела и только свои смены.
-- Идемпотентно. Выполняет мигратор при старте админки (db/migrate.ts).

-- 1) Каталог прав -----------------------------------------------------------------
insert into public.access_permissions (key, block, label, hint, scope, levels, target, sort_order) values
  ('audio.dashboard', 'audio', 'Дашборд', null, 'network', '{on}', null, 160),
  ('audio.shifts', 'audio', 'Смены', 'Список смен и разбор: разговоры, расшифровка, звук.', 'network', '{on}', null, 161),
  ('audio.agreements', 'audio', 'Договорённости', null, 'network', '{on}', null, 162),
  ('audio.script', 'audio', 'Скрипт для ИИ', null, 'network', '{on}', null, 163),
  ('audio.metrics', 'audio', 'Метрики', 'Вместе с несогласиями сотрудников с оценками.', 'network', '{on}', null, 164),
  ('audio.app', 'audio', 'Приложение', 'Сборки приложения записи и его ключ.', 'network', '{on}', null, 165),
  ('audio.settings', 'audio', 'Настройки', 'Клубы в приложении и кто из сотрудников чьи смены видит.', 'network', '{on}', null, 166),
  ('audio.view', 'audio', 'Видит смены всех сотрудников',
   'Во всех клубах. Без этого права в открытых подразделах — только свои смены. Ещё подводит итог договорённостей и отмечает «Разобрано».',
   'network', '{on}', null, 170),
  ('audio.manage', 'audio', 'Запускает разбор и удаляет смены',
   'Разбор стоит денег. Видит смены всех сотрудников и стоимость обработки.',
   'network', '{on}', null, 171)
on conflict (key) do update
  set block = excluded.block, label = excluded.label, hint = excluded.hint, scope = excluded.scope,
      levels = excluded.levels, target = excluded.target, sort_order = excluded.sort_order;

-- Прежние права ролей (и личные) → подразделы.
insert into public.access_role_permissions (role_id, perm_key, level)
select distinct rp.role_id, n.key, 'on'
  from public.access_role_permissions rp
  join (values ('audio.dashboard', false), ('audio.shifts', false), ('audio.agreements', false),
               ('audio.script', true), ('audio.metrics', true), ('audio.app', true), ('audio.settings', true)
       ) n(key, setup) on rp.perm_key = 'audio.manage' or not n.setup
 where rp.perm_key in ('audio.own', 'audio.view', 'audio.manage')
   -- Повтор файла вручную не возвращает снятое: переносим, пока есть прежнее право.
   and exists (select 1 from public.access_permissions where key = 'audio.own')
on conflict do nothing;

-- «Администратор клуба»: дашборд, смены, договорённости — только свои.
do $$
declare
  v_role uuid := (select id from public.access_roles where system_key = 'studio_admin');
begin
  if v_role is null or not exists (select 1 from public.access_permissions where key = 'audio.own') then
    return;
  end if;
  delete from public.access_role_permissions
   where role_id = v_role and perm_key like 'audio.%'
     and perm_key not in ('audio.dashboard', 'audio.shifts', 'audio.agreements');
  insert into public.access_role_permissions (role_id, perm_key, level)
  select v_role, k, 'on' from unnest(array['audio.dashboard', 'audio.shifts', 'audio.agreements']) k
  on conflict do nothing;
end;
$$;

-- Кто в справочнике сотрудников человек портала — разово по совпадению имени и
-- фамилии (в любом порядке), только однозначному и только администраторам.
-- Дальше — руками, «Аудиоаналитика» → «Настройки»: имя человек меняет себе сам,
-- поэтому постоянным правилом совпадение имени быть не может.
do $$
begin
  if not exists (select 1 from public.access_permissions where key = 'audio.own') then return; end if;
  with u as (
    select p.id, (select string_agg(w, ' ' order by w)
                    from regexp_split_to_table(translate(lower(btrim(p.full_name)), 'ё', 'е'), '\s+') w) as k
      from public.profiles p join public.portal_users pu on pu.user_id = p.id
     where pu.status = 'active' and btrim(p.full_name) ~ '\s'
  ), t as (
    select t.id, (select string_agg(w, ' ' order by w)
                    from regexp_split_to_table(translate(lower(btrim(t.full_name)), 'ё', 'е'), '\s+') w) as k
      from public.trainers t
     where t.role in ('admin', 'senior_admin') and t.deactivated_at is null and btrim(t.full_name) ~ '\s'
  )
  insert into public.audio_people (user_id, trainer_id)
  select u.id, t.id from u join t using (k)
   where (select count(*) from u x where x.k = u.k) = 1
     and (select count(*) from t x where x.k = t.k) = 1
     and public.app_admin_of(u.id) is null
  on conflict do nothing;
end;
$$;

delete from public.access_permissions where key = 'audio.own';

-- 2) Проверки ----------------------------------------------------------------------
create or replace function public.audio_can_open()
returns boolean language sql stable security definer set search_path = public as $$
  select bool_or(public.audio_has(auth.uid(), 'audio.' || k))
    from unnest(array['dashboard', 'shifts', 'agreements', 'script', 'metrics', 'app', 'settings', 'view', 'manage']) k
$$;

-- p_level: open — раздел открыт, view — все смены, manage — работа со сменами,
-- иначе подраздел; несколько через «|» — достаточно любого.
create or replace function public.audio_need(p_level text)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not (case p_level when 'manage' then public.audio_can_manage()
                       when 'view' then public.audio_can_view_all()
                       when 'open' then public.audio_can_open()
                       else (select bool_or(public.audio_has(auth.uid(), 'audio.' || k))
                               from unnest(string_to_array(p_level, '|')) k) end) then
    raise exception using errcode = '42501', message = 'Нет доступа к разделу «Аудиоаналитика»';
  end if;
end;
$$;

-- 3) Каждой функции — право её подраздела ------------------------------------------------
-- В этих функциях меняется только строка проверки, поэтому она заменяется в
-- действующем определении; остальное — как в 2026-12-28_zzzz_audio_analytics.sql и
-- 2026-12-28_zzzzzzzzzz_audio_script_review.sql.
do $$
declare
  f record;
  v_def text;
  v_old text;
  v_new text;
begin
  for f in select * from (values
      ('audio_visible', 'open', array['shifts']),
      ('audio_days', 'open', array['shifts']),
      ('audio_summary', 'open', array['dashboard']),
      ('audio_agreements_list', 'open', array['agreements']),
      ('audio_agreement_delete', 'open', array['agreements|shifts']),
      ('audio_agreement_mark', 'view', array['view', 'agreements|shifts']),
      ('audio_review_set', 'view', array['view', 'shifts']),
      ('audio_script_get', 'manage', array['script']),
      ('audio_script_save', 'manage', array['script']),
      ('audio_metrics_list', 'manage', array['metrics']),
      ('audio_metric_save', 'manage', array['metrics']),
      ('audio_metric_set_active', 'manage', array['metrics']),
      ('audio_metric_delete', 'manage', array['metrics']),
      ('audio_releases_list', 'manage', array['app']),
      ('audio_release_publish', 'manage', array['app']),
      ('audio_release_delete', 'manage', array['app']),
      ('audio_app_key_create', 'manage', array['app']),
      ('audio_ticket', 'manage', array['app']),
      ('audio_studio_show', 'manage', array['settings']),
      ('audio_people_set', 'manage', array['settings'])) v(fn, was, need) loop
    v_def := pg_get_functiondef(('public.' || f.fn)::regproc);
    v_old := format('perform public.audio_need(%L);', f.was);
    v_new := (select string_agg(format('perform public.audio_need(%L);', n), ' ' order by i)
                from unnest(f.need) with ordinality x(n, i));
    continue when position(v_new in v_def) > 0;
    if position(v_old in v_def) = 0 then raise exception 'Нет проверки права в %', f.fn; end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end;
$$;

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
    'service_problems', case when public.audio_can_manage() or public.audio_has(auth.uid(), 'audio.settings')
                             then to_jsonb(s.service_problems) else '[]'::jsonb end,
    'has_key', s.app_key_hash is not null, 'key_at', s.app_key_at, 'key_by', s.app_key_by,
    'open_agreements', case when public.audio_has(auth.uid(), 'audio.agreements') then
        (select count(*) from public.audio_agreements a
          where a.status = 'open' and (v_all or a.trainer_id = v_trainer)) else 0 end);
end;
$$;

-- Сотрудники — с фото; список нужен фильтрам (кто видит все смены) и «Настройкам».
create or replace function public.audio_directory()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.audio_need('open');
  return jsonb_build_object(
    'studios', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'address', s.address,
                         'hidden', s.id = any (c.hidden_studio_ids)) order by s.name), '[]')
                  from public.studios s cross join public.audio_settings c),
    'trainers', case when not (public.audio_can_view_all() or public.audio_has(auth.uid(), 'audio.settings'))
                     then '[]'::jsonb else (
        select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.full_name, 'photo_url', t.photo_url)
                                  order by t.full_name), '[]')
          from public.trainers t
         where t.deactivated_at is null
           and (t.role in ('admin', 'senior_admin')
             or exists (select 1 from public.audio_recordings r where r.trainer_id = t.id))) end);
end;
$$;

-- Кто видит только свои смены и кто он в справочнике сотрудников.
create or replace function public.audio_people_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.audio_need('settings');
  return (select coalesce(jsonb_agg(jsonb_build_object('user_id', p.id, 'name', p.full_name,
            'avatar_url', p.avatar_url,
            'trainer_id', coalesce(a.trainer_id, public.app_admin_of(p.id)), 'auto', a.trainer_id is null)
            order by p.full_name), '[]')
    from public.access_user_rights u
    join public.profiles p on p.id = u.user_id
    left join public.audio_people a on a.user_id = u.user_id
   where u.portal
     and u.rights && array['audio.dashboard', 'audio.shifts', 'audio.agreements']
     and not u.rights && array['audio.view', 'audio.manage']);
end;
$$;

-- Роль со «своими» подразделами выдаёт и управляющий клубом, у которого самого их
-- нет: чужого они не открывают. Иначе он не смог бы выдать «Администратора
-- клуба». «Все смены», настройка и разбор — по-прежнему не больше своих прав.
do $$
declare
  v_def text := pg_get_functiondef('public.access_grant_problem'::regproc);
  v_was constant text := $a$if p.perm_key = 'kb.base' then$a$;
  v_new constant text := $a$if p.perm_key in ('audio.dashboard', 'audio.shifts', 'audio.agreements') then
      continue;
    elsif p.perm_key = 'kb.base' then$a$;
begin
  if position('audio.dashboard' in v_def) > 0 then return; end if;
  if position(v_was in v_def) = 0 then raise exception 'access_grant_problem изменилась'; end if;
  execute replace(v_def, v_was, v_new);
end;
$$;

-- 4) Пересчёт: суперадминистраторам новые права раскрываются при пересчёте,
-- остальных пометили триггеры access_role_permissions.
do $$
declare v_uid uuid;
begin
  for v_uid in select user_id from public.access_user_rights where 'portal.admin' = any (rights) loop
    perform public.access_compile(v_uid);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
