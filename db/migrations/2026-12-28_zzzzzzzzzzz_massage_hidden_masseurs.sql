-- Отключённые массажисты в приложении не показываются (решение владельца
-- 2026-12-28). Массаж — отдельный список (massage_specialists), клиент его не
-- читает, а «Студия» → «Массажисты» берёт сотрудников из trainers: какие
-- карточки спрятать, отвечает эта функция — только id, без данных.
-- Спрятан — сотрудник с ролью «Массажист», связанный с массажистом, у которого
-- нет ни одной действующей карточки массажа (отключён или удалён). Не связан
-- ни с кем — показывается, как раньше. Включили обратно — снова виден.
create or replace function public.massage_hidden_masseurs()
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(t.id), '{}')
    from public.trainers t
   where t.role = 'masseur'
     and exists (select 1 from public.massage_specialists s where s.trainer_id = t.id)
     and not exists (select 1 from public.massage_specialists s
                      where s.trainer_id = t.id and s.deleted_at is null and not s.inactive);
$$;
revoke all on function public.massage_hidden_masseurs() from public, anon;
grant execute on function public.massage_hidden_masseurs() to authenticated, service_role;

notify pgrst, 'reload schema';
