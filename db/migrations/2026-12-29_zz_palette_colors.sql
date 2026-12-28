-- Одна палитра портала — 20 цветов (решение владельца 2026-12-28, из портала
-- LadyFitPro): этапы CRM, типы задач CRM, теги базы знаний и «Рабочего дня».
-- Ключи и цвета — apps/admin/src/lib/palette.ts (сверяет palette.test.ts).

create or replace function public.palette_colors()
returns text[]
language sql immutable as $$
  select array['green', 'yellow', 'orange', 'red', 'purple', 'blue', 'sky', 'lime', 'pink', 'gray',
               'mint', 'sand', 'peach', 'rose', 'lilac', 'indigo', 'teal', 'olive', 'plum', 'coffee']
$$;
revoke all on function public.palette_colors() from public, anon;
grant execute on function public.palette_colors() to authenticated, service_role;
comment on function public.palette_colors() is
  'Ключи общей палитры портала (apps/admin/src/lib/palette.ts): 10 основных цветов и ещё 10.';

-- Прежние девять ключей тегов есть и в палитре — теги не меняются.
alter table public.kb_tags drop constraint if exists kb_tags_color_check;
alter table public.kb_tags add constraint kb_tags_color_check
  check (color is null or color = any (public.palette_colors()));

-- Этапы и типы задач хранят #rrggbb. Прежние готовые образцы — ближайшим
-- цветом палитры; цвет, подобранный пипеткой, остаётся как есть.
create temporary table _palette_map on commit drop as
select * from (values
  ('#38bdf8', '#82c0de'), ('#0ea5e9', '#82c0de'),
  ('#818cf8', '#8088d8'),
  ('#a78bfa', '#a193e8'), ('#a855f7', '#a193e8'),
  ('#f472b6', '#d97cb8'),
  ('#f59e0b', '#f2a66a'),
  ('#facc15', '#efcf5e'),
  ('#34d399', '#74cc9a'), ('#22c55e', '#74cc9a'), ('#16a34a', '#74cc9a'),
  ('#ef4444', '#e87a6e'),
  ('#a3a3a3', '#8a93a3'), ('#94a3b8', '#8a93a3'), ('#64748b', '#8a93a3')
) as v (old_hex, new_hex);

update public.crm_stages s set color = m.new_hex
  from _palette_map m where lower(s.color) = m.old_hex;
update public.crm_task_types t set color = m.new_hex
  from _palette_map m where lower(t.color) = m.old_hex;
drop table _palette_map;

-- Закрывающие этапы новой воронки — сразу цветами палитры.
create or replace function public.crm_pipelines_ai()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.crm_stages (pipeline_id, name, color, kind, sort_order) values
    (new.id, 'Успешно реализовано', '#74cc9a', 'won', 10000),
    (new.id, 'Закрыто и не реализовано', '#8a93a3', 'lost', 10001)
  on conflict do nothing;
  return null;
end;
$$;
