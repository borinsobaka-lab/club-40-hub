-- ============================================================================
-- «Руководителю» → «Перестали ходить» (решение владельца 2026-12-29): клиенты с
-- действующим абонементом, которые не были _days дней и никуда не записаны.
--
-- Строка на клиента — его абонемент в выбранных клубах, который закончится
-- раньше других. Не считаются пробное, разовое, замороженный и закончившийся.
-- Отсчёт — от последнего посещения или покупки абонемента, что позже: купил и
-- две недели не начал — тоже в списке. Посещения и записи — во всех клубах.
-- Запись без отметки за эти дни («забыли отметить») — как посещение; лист
-- ожидания на будущее занятие — как запись: клиент собирается прийти.
-- «Комментарий за 7 дней» проверяет админка (lib/dashboard-control.ts), как у
-- соседних списков.
--
-- security definer: проверяет клубы вызывающего (auth_network_studio_ids).
-- Идемпотентно. Выполняет мигратор при старте админки (db/migrate.ts).
-- ============================================================================

create or replace function public.control_inactive_clients(
  p_studio_ids uuid[],
  p_days integer default 14
)
returns table (sale_id uuid, last_visit date, bought_on date)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_clubs uuid[] := array(select unnest(p_studio_ids)
                          intersect select unnest(public.auth_network_studio_ids()));
  v_today date := (now() at time zone 'Asia/Tbilisi')::date;
  v_days integer := least(greatest(coalesce(p_days, 14), 1), 365);
begin
  return query
  with live as (
    select distinct on (cm.client_id)
           cm.client_id, cm.sale_id as sid, c.user_id,
           -- Самая поздняя покупка из действующих: только что купил — не в списке.
           max(s.sold_at::date) over (partition by cm.client_id) as bought
      from public.client_memberships cm
      join public.sales s on s.id = cm.sale_id
      join public.clients c on c.id = cm.client_id
      join public.memberships m on m.id = cm.membership_id
     where s.studio_id = any (v_clubs)
       and cm.status = 'active'
       and m.kind not in ('trial', 'single')
       and (cm.ends_at is null or cm.ends_at >= v_today)
     order by cm.client_id, cm.ends_at nulls last, cm.created_at
  ),
  seen as (
    select l.*,
           (select max((b.starts_at at time zone 'Asia/Tbilisi')::date)
              from public.bookings_log b
             where b.status in ('attended', 'completed')
               and (b.client_id = l.client_id
                    or (b.client_id is null and b.user_id = l.user_id))) as visited
      from live l
     where l.bought <= v_today - v_days
  )
  select x.sid, x.visited, x.bought
    from seen x
   where (x.visited is null or x.visited <= v_today - v_days)
     and not exists (
       select 1
         from public.schedule_bookings b
         join public.schedule_entries e on e.id = b.entry_id
        where b.client_id = x.client_id
          and e.cancelled_at is null
          and ((b.status in ('booked', 'waitlist') and e.starts_at > now())
               or (b.status = 'booked'
                   and (e.starts_at at time zone 'Asia/Tbilisi')::date > v_today - v_days)));
end;
$$;

revoke all on function public.control_inactive_clients(uuid[], integer) from public, anon;
grant execute on function public.control_inactive_clients(uuid[], integer) to authenticated;
