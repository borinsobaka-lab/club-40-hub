-- Неактивные (бывшие) сотрудники справочника (решение владельца 2026-12-28).
--
-- trainers.deactivated_at: пусто — работает; дата — бывший сотрудник. Карточка,
-- реквизиты, ставки, клубы, занятия, смены, продажи, отзывы и выплаты остаются
-- (статистика не меняется), вернуть — очистить дату. Из выпадающих списков,
-- «Графика», «Ставок» и «Зарплат» неактивных убирает админка; здесь — то, что
-- решает база: приложение и «Аудиоаналитика».

alter table public.trainers add column if not exists deactivated_at timestamptz;
comment on column public.trainers.deactivated_at is
  'Когда сотрудник деактивирован (бывший); null — работает';

-- Режим сотрудника в приложении («Моё расписание», анкеты клиентов, «Выплаты»,
-- пуши) бывшему закрыт. Связь с карточкой клиента остаётся: вернулся —
-- заработает снова.
create or replace function public.app_trainer_of(p_user uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select l.trainer_id
    from public.app_trainer_links l
    join public.clients c on c.id = l.client_id
    join public.trainers t on t.id = l.trainer_id and t.deactivated_at is null
   where p_user is not null and c.user_id = p_user
   order by l.created_at
   limit 1
$$;

create or replace function public.app_admin_of(p_user uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select l.trainer_id
    from public.app_admin_links l
    join public.clients c on c.id = l.client_id
    join public.trainers t on t.id = l.trainer_id and t.role in ('admin', 'senior_admin')
     and t.deactivated_at is null
   where p_user is not null and c.user_id = p_user
   order by l.created_at
   limit 1
$$;

create or replace function public.app_masseur_of(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select l.specialist_id
    from public.app_masseur_links l
    join public.clients c on c.id = l.client_id
    join public.massage_specialists s on s.id = l.specialist_id and s.deleted_at is null
    left join public.trainers t on t.id = s.trainer_id
   where p_user is not null and c.user_id = p_user and t.deactivated_at is null
   order by l.created_at
   limit 1
$$;

create or replace function public.app_trainer_user(p_trainer uuid)
returns table (user_id uuid, client_id uuid)
language sql stable security definer set search_path = public as $$
  select distinct on (c.user_id) c.user_id, c.id
    from public.app_trainer_links l
    join public.clients c on c.id = l.client_id
    join public.trainers t on t.id = l.trainer_id and t.deactivated_at is null
   where l.trainer_id = p_trainer and c.user_id is not null
   order by c.user_id, l.created_at
$$;

-- Кого приложение убирает из списков сотрудников («Студия»): к отключённым в
-- «Массаже» массажистам добавлены неактивные сотрудники всех ролей. Имя
-- прежнее — его зовут уже установленные приложения.
create or replace function public.massage_hidden_masseurs()
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(t.id), '{}')
    from public.trainers t
   where t.deactivated_at is not null
      or (t.role = 'masseur'
          and exists (select 1 from public.massage_specialists s where s.trainer_id = t.id)
          and not exists (select 1 from public.massage_specialists s
                           where s.trainer_id = t.id and s.deleted_at is null and not s.inactive));
$$;

-- Деактивировали массажиста — его карточка в «Массаже» больше не принимает
-- клиентов (сайт записи и приложение). Обратно включают в «Массаже» вручную.
create or replace function public.trainers_deactivated_massage()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.massage_specialists set inactive = true
   where trainer_id = new.id and deleted_at is null and not inactive;
  return null;
end;
$$;
revoke all on function public.trainers_deactivated_massage() from public, anon, authenticated;
drop trigger if exists trainers_deactivated_massage_au on public.trainers;
create trigger trainers_deactivated_massage_au
  after update of deactivated_at on public.trainers
  for each row when (old.deactivated_at is null and new.deactivated_at is not null)
  execute function public.trainers_deactivated_massage();

-- «Аудиоаналитика»: выбор сотрудника в приложении записи и на портале.
create or replace function public.audio_app_staff()
returns table (id uuid, full_name text, role text, studio_id uuid)
language sql stable security definer set search_path = public as $$
  select t.id, t.full_name, t.role, (array_agg(ts.studio_id order by ts.created_at))[1]
    from public.trainers t join public.trainer_studios ts on ts.trainer_id = t.id
   where t.role in ('admin', 'senior_admin') and t.deactivated_at is null
   group by t.id
   order by t.full_name
$$;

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
         where t.deactivated_at is null
           and (t.role in ('admin', 'senior_admin')
             or exists (select 1 from public.audio_recordings r where r.trainer_id = t.id))) end);
end;
$$;

-- MCP-сервер: сотрудник работает или бывший.
create or replace view mcp.staff as
  select id, full_name, role, rating_avg, rating_count,
         coalesce((select array_agg(ts.studio_id) from public.trainer_studios ts
                    where ts.trainer_id = t.id), '{}'::uuid[]) as studio_ids,
         deactivated_at is null as is_active
    from public.trainers t;

notify pgrst, 'reload schema';
