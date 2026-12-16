-- MCP-сервер для Claude: график смен администраторов (раздел «Сотрудники»
-- → смены, таблица admin_shifts) — только чтение, как прочие представления
-- схемы mcp (2026-12-10_zz_mcp_readonly.sql). Смена — день: времени начала
-- и конца у смены нет. Сотрудник — имя из справочника (как mcp.staff),
-- персональных данных клиентов нет. Владелец представления — владелец
-- базы: RLS admin_shifts не действует, граница — состав колонок.

create or replace view mcp.admin_shifts as
select a.id, a.studio_id, s.name as studio_name, a.shift_date,
       a.trainer_id as staff_id, t.full_name as staff_name, t.role as staff_role,
       a.created_at
  from public.admin_shifts a
  join public.studios s on s.id = a.studio_id
  join public.trainers t on t.id = a.trainer_id;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'mcp_reader') then
    return;
  end if;
  revoke all on mcp.admin_shifts from public;
  grant select on mcp.admin_shifts to mcp_reader;
end $$;
