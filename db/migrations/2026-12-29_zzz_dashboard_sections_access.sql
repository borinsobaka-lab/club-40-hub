-- Доступ к подразделам дашборда по одному (решение владельца 2026-12-29:
-- старшему тренеру нужны только два подраздела).
--
-- Раньше «Дашборд» (club.dashboard) открывался целиком. Теперь у каждого
-- подраздела показателей своё право «в клубе» — как у разделов клуба:
-- club.dashboard-control / -overview / -sales / -clients / -classes /
-- -marketing (раздел в admin_studio_permissions — без «club.»). «Настя» и
-- «Лиза» — прежние сетевые права manager.* / coach.*; в матрице роли они
-- стоят рядом, в одном блоке каталога dashboard.
--
-- У кого дашборд был открыт — открыты все подразделы: ни у кого ничего не
-- прибавилось и не убавилось. Строки прежнего права уходят каскадом, людей на
-- пересчёт помечают триггеры access_role_permissions. «Все разделы клуба»
-- (club.all) и владелец клуба, как и раньше, видят всё.
-- Идемпотентно. Выполняет мигратор при старте админки (db/migrate.ts).

insert into public.access_permissions (key, block, label, hint, scope, levels, target, sort_order) values
  ('club.dashboard-control', 'dashboard', 'Руководителю', null, 'studio', '{on}', null, 50),
  ('club.dashboard-overview', 'dashboard', 'Общие показатели', null, 'studio', '{on}', null, 51),
  ('club.dashboard-sales', 'dashboard', 'Продажи', null, 'studio', '{on}', null, 52),
  ('club.dashboard-clients', 'dashboard', 'Клиенты', null, 'studio', '{on}', null, 53),
  ('club.dashboard-classes', 'dashboard', 'Занятия', null, 'studio', '{on}', null, 54),
  ('club.dashboard-marketing', 'dashboard', 'Маркетинг', null, 'studio', '{on}', null, 55),
  ('manager.edit', 'dashboard', 'Раздел «Настя»: ведёт',
   'Цели и премия руководителя клуба: черновик месяца и факты. Остальной дашборд не открывает. Утверждённые планы и суммы не меняет.',
   'network', '{on}', null, 60),
  ('manager.admin', 'dashboard', 'Раздел «Настя»: утверждает',
   'Утверждает и закрывает месяц, меняет планы, премии и оклад, отправляет премию в зарплату.',
   'network', '{on}', null, 61),
  ('coach.edit', 'dashboard', 'Раздел «Лиза»: ведёт',
   'Цели и премия старшего тренера, показатели тренеров, журнал посещений и встречи. Остальной дашборд не открывает. Утверждённые планы и суммы не меняет.',
   'network', '{on}', null, 62),
  ('coach.admin', 'dashboard', 'Раздел «Лиза»: утверждает',
   'Утверждает и закрывает месяц, меняет планы, премии и оклад старшего тренера, отправляет премию в зарплату.',
   'network', '{on}', null, 63)
on conflict (key) do update
  set block = excluded.block, label = excluded.label, hint = excluded.hint, scope = excluded.scope,
      levels = excluded.levels, target = excluded.target, sort_order = excluded.sort_order;

insert into public.access_role_permissions (role_id, perm_key, level)
select rp.role_id, c.key, 'on'
  from public.access_role_permissions rp
  join public.access_permissions c on c.key like 'club.dashboard-%'
 where rp.perm_key = 'club.dashboard'
on conflict do nothing;

delete from public.access_permissions where key = 'club.dashboard';

-- Люди вне модели прав: их строки пересчёт не трогает.
update public.admin_studio_permissions p
   set sections = array(
         select distinct x from unnest(array_remove(p.sections, 'dashboard') || array[
           'dashboard-control', 'dashboard-overview', 'dashboard-sales',
           'dashboard-clients', 'dashboard-classes', 'dashboard-marketing']) x)
 where 'dashboard' = any (p.sections);
