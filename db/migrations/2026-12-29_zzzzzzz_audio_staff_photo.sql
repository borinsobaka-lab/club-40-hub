-- «Аудиоаналитика»: фото администраторов в приложении записи смены (решение
-- владельца 2026-12-29) — то же, что в карточке сотрудника (бакет
-- trainer-photos, публичный). Отдаётся как хранится: путь в бакете или полный
-- адрес, ссылку собирает сервис. Состав списка прежний
-- (2026-12-28_zzzzzzzzzzzz_staff_deactivation.sql); новая колонка — новый тип
-- результата, поэтому функция создаётся заново.
drop function if exists public.audio_app_staff();
create function public.audio_app_staff()
returns table (id uuid, full_name text, role text, studio_id uuid, photo_url text)
language sql stable security definer set search_path = public as $$
  select t.id, t.full_name, t.role, (array_agg(ts.studio_id order by ts.created_at))[1], t.photo_url
    from public.trainers t join public.trainer_studios ts on ts.trainer_id = t.id
   where t.role in ('admin', 'senior_admin') and t.deactivated_at is null
   group by t.id
   order by t.full_name
$$;
revoke all on function public.audio_app_staff() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'audio_worker') then
    grant execute on function public.audio_app_staff() to audio_worker;
  end if;
end;
$$;

notify pgrst, 'reload schema';
