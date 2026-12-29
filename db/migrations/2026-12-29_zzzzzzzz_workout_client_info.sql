-- «Информация для клиентов» у тренировки (решение владельца 2026-12-29): правила
-- и просьбы (выключить телефон, прийти заранее) — отдельно от описания. В
-- приложении — плашка под тренером, над описанием. Переводы — в translations
-- ({"en": {"client_info": "…"}}).
alter table public.workouts add column if not exists client_info text;

comment on column public.workouts.client_info is
  'Информация для клиентов: плашка под тренером в окне тренировки приложения; разметка — как у description.';
comment on column public.workouts.translations is
  'Переводы для клиентского приложения: {"en": {name, description, client_info}, "ka": {…}}.';

-- «Моё расписание» тренера: то же поле (остальное — как в
-- 2026-11-16_zz_trainer_personal_entries.sql).
create or replace function public.trainer_entries_view(p_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'id', e.id,
             'studio_id', e.studio_id,
             'kind', e.kind,
             'title', e.title,
             'starts_at', e.starts_at,
             'ends_at', e.ends_at,
             'capacity', e.capacity,
             'booked_count', e.booked_count,
             'workout', case when w.id is null then null else jsonb_build_object(
               'id', w.id,
               'name', w.name,
               'color', w.color,
               'description', w.description,
               'client_info', w.client_info,
               'photo_url', w.photo_url,
               'capacity', w.capacity,
               'translations', w.translations) end,
             'trainers', (
               select coalesce(jsonb_agg(jsonb_build_object('trainer', jsonb_build_object(
                        'id', t.id,
                        'full_name', t.full_name,
                        'photo_url', t.photo_url,
                        'rating_avg', t.rating_avg,
                        'rating_count', t.rating_count,
                        'translations', t.translations)) order by t.full_name), '[]'::jsonb)
                 from public.schedule_entry_trainers et2
                 join public.trainers t on t.id = et2.trainer_id
                where et2.entry_id = e.id),
             'clients', case when e.kind in ('personal', 'diagnostic') then (
               select coalesce(jsonb_agg(
                        coalesce(nullif(btrim(concat_ws(' ', c.first_name, c.last_name)), ''), c.full_name)
                        order by c.last_name, c.first_name), '[]'::jsonb)
                 from public.schedule_bookings b
                 join public.clients c on c.id = b.client_id
                where b.entry_id = e.id
                  and b.status in ('booked', 'attended', 'no_show')) end)
           order by e.starts_at, e.id), '[]'::jsonb)
    from public.schedule_entries e
    left join public.workouts w on w.id = e.workout_id
   where e.id = any (coalesce(p_ids, '{}'::uuid[]))
     and exists (
       select 1 from public.schedule_entry_trainers et
        where et.entry_id = e.id
          and et.trainer_id = public.app_trainer_of(auth.uid()))
$$;

notify pgrst, 'reload schema';
