-- «Рабочий день»: доступ руководства, теги, обязательный результат, история
-- по дням и анализ администраторов (решение владельца 2026-12-28).
--
-- 1. Доступ. Пока раздел закрыт для сотрудников клуба
--    (workday_settings.staff_visible = false, по умолчанию), его видит только
--    суперадминистратор (`portal.admin`; вне модели прав — владелец клуба).
--    Открывает по клубу суперадминистратор — RPC workday_set_visible; после
--    этого видят и отмечают сотрудники клуба, правит ещё и владелец клуба.
--    auth_workday_studio_ids() — где видит, auth_workday_edit_studio_ids() —
--    где правит и видит анализ.
-- 2. Теги workday_tags («Уборка», «Продажи»…) — общие для всех клубов;
--    у пункта — workday_items.tag_ids (до 10; удалённый тег уходит из
--    пунктов сам).
-- 3. Результат: workday_items.requires_result + result_hint (что вписать) —
--    без текста пункт не отметить (workday_checks.result). Сегодняшний
--    результат можно поправить.
-- 4. Время «с — до» — разово проставлено пунктам без времени (стартовый
--    набор — по пункту, прочие — по блоку); дальше обязательно в форме.
-- 5. История. Пункты меняют и удаляют, а прошлые дни должны остаться какими
--    были: перед любой правкой пунктов или блоков прошедшие дни клуба
--    сохраняются снимком в workday_history (workday_freeze); ещё не
--    сохранённые дни считаются по нынешним пунктам — с тех пор они не
--    менялись. Фоновый процесс не нужен. Учёт — с tracked_from (день
--    выкатки; при первом открытии сотрудникам — со дня открытия: до него
--    отмечать было некому).
-- 6. Анализ — workday_day (день по клубам: кто на смене, пункты) и
--    workday_report (период: дни × клуб, теги, пункты).

-- 1) Настройки клуба и доступ ----------------------------------------------------

create table if not exists public.workday_settings (
  studio_id uuid primary key references public.studios(id) on delete cascade,
  staff_visible boolean not null default false,
  -- Когда впервые открыли сотрудникам клуба.
  opened_on date,
  -- С какого дня считается анализ.
  tracked_from date not null default public.workday_today(),
  -- По какой день (включительно) история сохранена снимком.
  frozen_through date not null default (public.workday_today() - 1),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

insert into public.workday_settings (studio_id)
select id from public.studios
on conflict (studio_id) do nothing;

create or replace function public.auth_workday_edit_studio_ids()
returns uuid[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_super boolean := 'portal.admin' = any (public.auth_access_rights());
  v_legacy boolean := not public.access_is_managed(auth.uid());
  v_owner uuid[] := public.auth_owner_studio_ids();
begin
  return (select coalesce(array_agg(s.id), '{}'::uuid[])
            from unnest(public.auth_staff_studio_ids()) s(id)
            left join public.workday_settings ws on ws.studio_id = s.id
           where v_super
              or (s.id = any (v_owner) and (v_legacy or coalesce(ws.staff_visible, false))));
end;
$$;

create or replace function public.auth_workday_studio_ids()
returns uuid[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_edit uuid[] := public.auth_workday_edit_studio_ids();
begin
  return (select coalesce(array_agg(s.id), '{}'::uuid[])
            from unnest(public.auth_staff_studio_ids()) s(id)
            left join public.workday_settings ws on ws.studio_id = s.id
           where s.id = any (v_edit) or coalesce(ws.staff_visible, false));
end;
$$;

revoke all on function public.auth_workday_edit_studio_ids() from public;
revoke all on function public.auth_workday_studio_ids() from public;
grant execute on function public.auth_workday_edit_studio_ids() to authenticated, service_role;
grant execute on function public.auth_workday_studio_ids() to authenticated, service_role;

-- Открыть или закрыть «Рабочий день» сотрудникам клуба.
create or replace function public.workday_set_visible(p_studio uuid, p_visible boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (p_studio = any (public.auth_workday_edit_studio_ids()))
     or not ('portal.admin' = any (public.auth_access_rights())
             or not public.access_is_managed(auth.uid())) then
    raise exception 'workday_forbidden' using errcode = '42501';
  end if;
  insert into public.workday_settings (studio_id) values (p_studio)
  on conflict (studio_id) do nothing;
  update public.workday_settings
     set staff_visible = p_visible,
         tracked_from = case when p_visible and opened_on is null
                             then public.workday_today() else tracked_from end,
         opened_on = case when p_visible then coalesce(opened_on, public.workday_today())
                          else opened_on end,
         updated_at = now(),
         updated_by = auth.uid()
   where studio_id = p_studio;
end;
$$;

revoke all on function public.workday_set_visible(uuid, boolean) from public;
grant execute on function public.workday_set_visible(uuid, boolean) to authenticated;

-- 2) Теги, результат, снимки -------------------------------------------------------

create table if not exists public.workday_tags (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  -- Ключ готового набора админки (KB_TAG_COLORS), null — серый.
  color text check (color is null or char_length(color) <= 20),
  created_at timestamptz not null default now()
);
create unique index if not exists workday_tags_name_idx on public.workday_tags (lower(btrim(name)));

alter table public.workday_items add column if not exists tag_ids uuid[] not null default '{}';
alter table public.workday_items add column if not exists requires_result boolean not null default false;
alter table public.workday_items add column if not exists result_hint text;
alter table public.workday_items drop constraint if exists workday_items_result_check;
alter table public.workday_items add constraint workday_items_result_check
  check (char_length(coalesce(result_hint, '')) <= 500
         and (not requires_result or result_hint is not null));

alter table public.workday_checks add column if not exists result text;
alter table public.workday_checks drop constraint if exists workday_checks_result_check;
alter table public.workday_checks add constraint workday_checks_result_check
  check (char_length(coalesce(result, '')) <= 5000);

create table if not exists public.workday_history (
  studio_id uuid not null references public.studios(id) on delete cascade,
  day date not null,
  -- Без внешнего ключа: пункт могли удалить, а день остаётся.
  item_id uuid not null,
  section_title text not null,
  section_order integer not null,
  item_order integer not null,
  title text not null,
  start_time time,
  due_time time,
  tag_ids uuid[] not null default '{}',
  requires_result boolean not null default false,
  result_hint text,
  checked_at timestamptz,
  checked_by_name text,
  result text,
  primary key (studio_id, day, item_id)
);

-- 3) Триггеры ------------------------------------------------------------------------

-- Сохранить прошедшие дни клуба, пока пункты ещё прежние.
create or replace function public.workday_freeze(p_studio uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_yesterday date := public.workday_today() - 1;
  v_from date;
begin
  -- Клуб удаляется каскадом — сохранять нечего.
  if not exists (select 1 from public.studios where id = p_studio) then
    return;
  end if;
  insert into public.workday_settings (studio_id) values (p_studio)
  on conflict (studio_id) do nothing;
  if exists (select 1 from public.workday_settings
              where studio_id = p_studio and frozen_through >= v_yesterday) then
    return;
  end if;
  select greatest(frozen_through + 1, tracked_from) into v_from
    from public.workday_settings where studio_id = p_studio for update;
  insert into public.workday_history
    (studio_id, day, item_id, section_title, section_order, item_order, title, start_time,
     due_time, tag_ids, requires_result, result_hint, checked_at, checked_by_name, result)
  select i.studio_id, d.day::date, i.id, s.title, s.sort_order, i.sort_order, i.title, i.start_time,
         i.due_time, i.tag_ids, i.requires_result, i.result_hint, c.checked_at, c.checked_by_name, c.result
    from generate_series(v_from::timestamp, v_yesterday::timestamp, interval '1 day') d(day)
    join public.workday_items i on i.studio_id = p_studio
    join public.workday_sections s on s.id = i.section_id
    left join public.workday_checks c on c.item_id = i.id and c.day = d.day::date
  on conflict (studio_id, day, item_id) do nothing;
  update public.workday_settings
     set frozen_through = v_yesterday
   where studio_id = p_studio and frozen_through < v_yesterday;
end;
$$;

revoke all on function public.workday_freeze(uuid) from public, anon, authenticated;

create or replace function public.workday_freeze_trg()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.workday_freeze(old.studio_id);
    return old;
  end if;
  if tg_table_name = 'workday_items' then
    -- Клуб пункта ставит следующий триггер — берём клуб блока.
    perform public.workday_freeze(s.studio_id)
       from public.workday_sections s where s.id = new.section_id;
  else
    perform public.workday_freeze(new.studio_id);
  end if;
  return new;
end;
$$;

drop trigger if exists workday_items_aa_freeze on public.workday_items;
create trigger workday_items_aa_freeze
  before insert or update or delete on public.workday_items
  for each row execute function public.workday_freeze_trg();
drop trigger if exists workday_sections_aa_freeze on public.workday_sections;
create trigger workday_sections_aa_freeze
  before insert or update or delete on public.workday_sections
  for each row execute function public.workday_freeze_trg();

-- Актуальное определение (прежнее — 2026-10-26_workday_checklist.sql).
create or replace function public.workday_items_biu()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_studio uuid;
begin
  select studio_id into v_studio from public.workday_sections where id = new.section_id;
  if v_studio is null then
    raise exception 'workday_section_not_found' using errcode = '23503';
  end if;
  if tg_op = 'UPDATE' and v_studio <> old.studio_id then
    raise exception 'workday_other_studio' using errcode = '23514';
  end if;
  new.studio_id := v_studio;
  new.title := btrim(new.title);
  new.details := nullif(btrim(coalesce(new.details, '')), '');
  new.result_hint := nullif(btrim(coalesce(new.result_hint, '')), '');
  -- Только существующие теги, без повторов, не больше десяти.
  new.tag_ids := coalesce(
    (select array_agg(x.id order by x.name)
       from (select t.id, t.name from public.workday_tags t
              where t.id = any (coalesce(new.tag_ids, '{}'))
              order by t.name limit 10) x), '{}');
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

-- Удалённый тег уходит из пунктов (в истории остаётся id — он не показывается).
create or replace function public.workday_tags_ad()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.workday_items set tag_ids = array_remove(tag_ids, old.id)
   where old.id = any (tag_ids);
  return null;
end;
$$;

drop trigger if exists workday_tags_ad on public.workday_tags;
create trigger workday_tags_ad
  after delete on public.workday_tags
  for each row execute function public.workday_tags_ad();

create or replace function public.workday_tags_biu()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.name := regexp_replace(btrim(regexp_replace(new.name, '^\s*#+', '')), '\s+', ' ', 'g');
  return new;
end;
$$;

drop trigger if exists workday_tags_biu on public.workday_tags;
create trigger workday_tags_biu
  before insert or update on public.workday_tags
  for each row execute function public.workday_tags_biu();

-- Отметка: прежние правила + обязательный результат (актуальное определение).
create or replace function public.workday_checks_bi()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_required boolean;
begin
  select studio_id, requires_result into new.studio_id, v_required
    from public.workday_items where id = new.item_id;
  if new.studio_id is null then
    raise exception 'workday_item_not_found' using errcode = '23503';
  end if;
  new.day := coalesce(new.day, public.workday_today());
  if new.day <> public.workday_today() then
    raise exception 'workday_not_today' using errcode = '23514';
  end if;
  new.result := nullif(btrim(coalesce(new.result, '')), '');
  if v_required and new.result is null then
    raise exception 'workday_result_required' using errcode = '23514';
  end if;
  new.checked_by := auth.uid();
  new.checked_at := now();
  new.checked_by_name := (select nullif(btrim(full_name), '') from public.profiles where id = auth.uid());
  return new;
end;
$$;

-- Правка результата за сегодня (меняется только он — грант на колонку).
create or replace function public.workday_checks_bu()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.result is not distinct from old.result then
    return new;
  end if;
  if old.day <> public.workday_today() then
    raise exception 'workday_not_today' using errcode = '23514';
  end if;
  new.result := nullif(btrim(coalesce(new.result, '')), '');
  if new.result is null
     and exists (select 1 from public.workday_items where id = new.item_id and requires_result) then
    raise exception 'workday_result_required' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists workday_checks_bu on public.workday_checks;
create trigger workday_checks_bu
  before update on public.workday_checks
  for each row execute function public.workday_checks_bu();

-- 4) RLS --------------------------------------------------------------------------------

alter table public.workday_settings enable row level security;
alter table public.workday_tags enable row level security;
alter table public.workday_history enable row level security;

revoke all on public.workday_settings, public.workday_tags, public.workday_history from anon, authenticated;
grant select on public.workday_settings to authenticated;
grant select, insert, update, delete on public.workday_tags to authenticated;
grant update (result) on public.workday_checks to authenticated;
grant all on public.workday_settings, public.workday_tags, public.workday_history to service_role;

-- Открыт ли раздел — знает любой сотрудник клуба (по этому прячется кнопка).
drop policy if exists "workday_settings staff read" on public.workday_settings;
create policy "workday_settings staff read" on public.workday_settings
  for select to authenticated
  using (studio_id = any ((select public.auth_staff_studio_ids())::uuid[]));

drop policy if exists "workday_tags read" on public.workday_tags;
create policy "workday_tags read" on public.workday_tags
  for select to authenticated
  using (cardinality((select public.auth_workday_studio_ids())::uuid[]) > 0);

drop policy if exists "workday_tags write" on public.workday_tags;
create policy "workday_tags write" on public.workday_tags
  for all to authenticated
  using (cardinality((select public.auth_workday_edit_studio_ids())::uuid[]) > 0)
  with check (cardinality((select public.auth_workday_edit_studio_ids())::uuid[]) > 0);

drop policy if exists "workday_sections staff read" on public.workday_sections;
create policy "workday_sections staff read" on public.workday_sections
  for select to authenticated
  using (studio_id = any ((select public.auth_workday_studio_ids())::uuid[]));

drop policy if exists "workday_sections owner write" on public.workday_sections;
create policy "workday_sections owner write" on public.workday_sections
  for all to authenticated
  using (studio_id = any ((select public.auth_workday_edit_studio_ids())::uuid[]))
  with check (studio_id = any ((select public.auth_workday_edit_studio_ids())::uuid[]));

drop policy if exists "workday_items staff read" on public.workday_items;
create policy "workday_items staff read" on public.workday_items
  for select to authenticated
  using (studio_id = any ((select public.auth_workday_studio_ids())::uuid[]));

drop policy if exists "workday_items owner write" on public.workday_items;
create policy "workday_items owner write" on public.workday_items
  for all to authenticated
  using (studio_id = any ((select public.auth_workday_edit_studio_ids())::uuid[]))
  with check (studio_id = any ((select public.auth_workday_edit_studio_ids())::uuid[]));

drop policy if exists "workday_checks staff read" on public.workday_checks;
create policy "workday_checks staff read" on public.workday_checks
  for select to authenticated
  using (studio_id = any ((select public.auth_workday_studio_ids())::uuid[]));

drop policy if exists "workday_checks staff insert" on public.workday_checks;
create policy "workday_checks staff insert" on public.workday_checks
  for insert to authenticated
  with check (studio_id = any ((select public.auth_workday_studio_ids())::uuid[]));

drop policy if exists "workday_checks staff update today" on public.workday_checks;
create policy "workday_checks staff update today" on public.workday_checks
  for update to authenticated
  using (studio_id = any ((select public.auth_workday_studio_ids())::uuid[])
         and day = (select public.workday_today()))
  with check (studio_id = any ((select public.auth_workday_studio_ids())::uuid[]));

drop policy if exists "workday_checks staff delete today" on public.workday_checks;
create policy "workday_checks staff delete today" on public.workday_checks
  for delete to authenticated
  using (studio_id = any ((select public.auth_workday_studio_ids())::uuid[])
         and day = (select public.workday_today()));

-- 5) RPC окна ------------------------------------------------------------------------------

-- Актуальное определение: права — auth_workday_edit_studio_ids, копируются
-- теги и результат.
create or replace function public.workday_copy(p_from uuid, p_to uuid)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  s record;
  v_new uuid;
  v_count integer := 0;
  v_added integer;
begin
  if p_from = p_to then
    raise exception 'workday_same_studio' using errcode = '22023';
  end if;
  if not (p_to = any (public.auth_workday_edit_studio_ids())) then
    raise exception 'workday_forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from public.workday_sections where studio_id = p_from) then
    raise exception 'workday_source_empty' using errcode = '22023';
  end if;
  delete from public.workday_sections where studio_id = p_to;
  for s in select * from public.workday_sections where studio_id = p_from order by sort_order, created_at loop
    insert into public.workday_sections (studio_id, title, sort_order)
    values (p_to, s.title, s.sort_order)
    returning id into v_new;
    insert into public.workday_items
      (studio_id, section_id, title, details, details_expanded, start_time, due_time, sort_order,
       tag_ids, requires_result, result_hint)
    select p_to, v_new, i.title, i.details, i.details_expanded, i.start_time, i.due_time, i.sort_order,
           i.tag_ids, i.requires_result, i.result_hint
      from public.workday_items i
     where i.section_id = s.id;
    get diagnostics v_added = row_count;
    v_count := v_count + v_added;
  end loop;
  return v_count;
end;
$$;

create or replace function public.workday_admins_today(p_studio uuid)
returns table (trainer_id uuid, full_name text, photo_url text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (p_studio = any (public.auth_workday_studio_ids())) then
    raise exception 'workday_forbidden' using errcode = '42501';
  end if;
  return query
    select t.id, t.full_name, t.photo_url
      from public.admin_shifts s
      join public.trainers t on t.id = s.trainer_id
     where s.studio_id = p_studio
       and s.shift_date = public.workday_today()
     order by t.full_name, t.id;
end;
$$;

-- 6) Анализ -------------------------------------------------------------------------------------

-- Пункт × день: снимок для сохранённых дней, нынешние пункты — для
-- остальных. Состояние: done — вовремя (или без времени), late — отметили
-- позже «до», overdue — сегодня время вышло, missed — день прошёл без
-- отметки, pending — ещё есть время. «Просрочено» — строго позже минуты
-- «до», как isOverdue в админке.
create or replace function public.workday_rows(p_studios uuid[], p_from date, p_to date)
returns table (
  studio_id uuid, day date, item_id uuid, section_title text, section_order integer,
  item_order integer, title text, start_time time, due_time time, tag_ids uuid[],
  requires_result boolean, checked_at timestamptz, checked_by_name text, result text, status text)
language sql
stable
security definer
set search_path = public
as $$
  with r as (
    select h.studio_id, h.day, h.item_id, h.section_title, h.section_order, h.item_order, h.title,
           h.start_time, h.due_time, h.tag_ids, h.requires_result, h.checked_at, h.checked_by_name, h.result
      from public.workday_history h
      join public.workday_settings ws on ws.studio_id = h.studio_id
     where h.studio_id = any (p_studios)
       and h.day between greatest(p_from, ws.tracked_from) and least(p_to, ws.frozen_through)
    union all
    select i.studio_id, d.day::date, i.id, s.title, s.sort_order, i.sort_order, i.title,
           i.start_time, i.due_time, i.tag_ids, i.requires_result, c.checked_at, c.checked_by_name, c.result
      from public.workday_settings ws
      cross join lateral generate_series(
        greatest(p_from, ws.tracked_from, ws.frozen_through + 1)::timestamp,
        least(p_to, public.workday_today())::timestamp, interval '1 day') d(day)
      join public.workday_items i on i.studio_id = ws.studio_id
      join public.workday_sections s on s.id = i.section_id
      left join public.workday_checks c on c.item_id = i.id and c.day = d.day::date
     where ws.studio_id = any (p_studios)
  )
  select r.*,
         case
           when r.checked_at is not null then
             case when date_trunc('minute', r.checked_at at time zone 'Asia/Tbilisi')::time > r.due_time
                  then 'late' else 'done' end
           when r.day < public.workday_today() then 'missed'
           when date_trunc('minute', now() at time zone 'Asia/Tbilisi')::time > r.due_time then 'overdue'
           else 'pending'
         end
    from r
$$;

revoke all on function public.workday_rows(uuid[], date, date) from public, anon, authenticated;

-- Администраторы на смене в клубе в этот день («График»).
create or replace function public.workday_shift_admins(p_studio uuid, p_day date)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.full_name, 'photo', t.photo_url)
                            order by t.full_name, t.id), '[]'::jsonb)
    from public.admin_shifts s
    join public.trainers t on t.id = s.trainer_id
   where s.studio_id = p_studio and s.shift_date = p_day
$$;

revoke all on function public.workday_shift_admins(uuid, date) from public, anon, authenticated;

-- Один день по клубам: кто на смене и все пункты.
create or replace function public.workday_day(p_studios uuid[], p_day date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (p_studios <@ public.auth_workday_edit_studio_ids()) then
    raise exception 'workday_forbidden' using errcode = '42501';
  end if;
  return (
    with r as (select * from public.workday_rows(p_studios, p_day, p_day))
    select coalesce(jsonb_agg(jsonb_build_object(
             'studio_id', s.id,
             'tracked_from', ws.tracked_from,
             'staff_visible', coalesce(ws.staff_visible, false),
             'admins', public.workday_shift_admins(s.id, p_day),
             'items', (select coalesce(jsonb_agg(jsonb_build_object(
                         'id', r.item_id, 'section', r.section_title, 'title', r.title,
                         'start_time', r.start_time, 'due_time', r.due_time, 'tag_ids', r.tag_ids,
                         'requires_result', r.requires_result, 'checked_at', r.checked_at,
                         'checked_by_name', r.checked_by_name, 'result', r.result, 'status', r.status)
                         order by r.section_order, r.section_title, r.item_order, r.item_id), '[]'::jsonb)
                         from r where r.studio_id = s.id))), '[]'::jsonb)
      from unnest(p_studios) s(id)
      left join public.workday_settings ws on ws.studio_id = s.id);
end;
$$;

-- Период: день × клуб со сменами, теги и пункты. Дни без смены в «Графике» —
-- в days (admins пуст), но в тегах и пунктах не считаются: отвечать некому.
create or replace function public.workday_report(p_studios uuid[], p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (p_studios <@ public.auth_workday_edit_studio_ids()) then
    raise exception 'workday_forbidden' using errcode = '42501';
  end if;
  if p_to - p_from > 366 then
    raise exception 'workday_period_too_long' using errcode = '22023';
  end if;
  return (
    with r as materialized (select * from public.workday_rows(p_studios, p_from, p_to)),
    days as (
      select studio_id, day,
             count(*) filter (where status = 'done')::int as done,
             count(*) filter (where status = 'late')::int as late,
             count(*) filter (where status = 'missed')::int as missed,
             count(*) filter (where status = 'overdue')::int as overdue,
             count(*) filter (where status = 'pending')::int as pending,
             public.workday_shift_admins(studio_id, day) as admins
        from r group by studio_id, day),
    worked as (
      select r.* from r
        join days d on d.studio_id = r.studio_id and d.day = r.day
       where jsonb_array_length(d.admins) > 0 and r.status <> 'pending')
    select jsonb_build_object(
      'days', (select coalesce(jsonb_agg(to_jsonb(d) order by d.day, d.studio_id), '[]'::jsonb) from days d),
      'tags', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
                 select t.id as tag_id,
                        count(*) filter (where w.status = 'done')::int as done,
                        count(*) filter (where w.status = 'late')::int as late,
                        count(*) filter (where w.status in ('missed', 'overdue'))::int as missed
                   from worked w
                   join public.workday_tags t on t.id = any (w.tag_ids)
                  group by t.id) x),
      'items', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
                 select w.studio_id, w.item_id,
                        (array_agg(w.title order by w.day desc))[1] as title,
                        count(*)::int as total,
                        count(*) filter (where w.status = 'late')::int as late,
                        count(*) filter (where w.status in ('missed', 'overdue'))::int as missed
                   from worked w
                  group by w.studio_id, w.item_id
                 having count(*) filter (where w.status <> 'done') > 0
                  order by count(*) filter (where w.status in ('missed', 'overdue')) desc,
                           count(*) filter (where w.status = 'late') desc, w.item_id
                  limit 10) x)));
end;
$$;

revoke all on function public.workday_day(uuid[], date) from public;
revoke all on function public.workday_report(uuid[], date, date) from public;
grant execute on function public.workday_day(uuid[], date) to authenticated;
grant execute on function public.workday_report(uuid[], date, date) to authenticated;

-- 7) Стартовые теги и время ---------------------------------------------------------------------
-- Теги — если их ещё нет; пунктам — только пустое (время и теги, которые уже
-- поставили, не трогаем). Часы — по расписанию клубов: занятия с 10:00,
-- последнее заканчивается в 21:00.

do $$
declare
  v_seed boolean := not exists (select 1 from public.workday_tags);
begin
  if v_seed then
    insert into public.workday_tags (name, color) values
      ('Уборка', 'teal'), ('Подготовка студии', 'orange'), ('Продажи', 'green'),
      ('Клиенты', 'blue'), ('Отчёты', 'purple');
  end if;

  with known(prefix, tag, t_from, t_to) as (values
    ('Включить свет и неоновый', 'Подготовка студии', time '09:30', time '10:00'),
    ('Включить Алису', 'Подготовка студии', '09:30', '10:00'),
    ('Открыть дверь в массажный', 'Подготовка студии', '09:30', '10:00'),
    ('В массажном кабинете проверить', 'Подготовка студии', '09:30', '10:00'),
    ('Проверить в уборной наличие', 'Подготовка студии', '09:30', '10:00'),
    ('Проверить наличие воды', 'Подготовка студии', '09:30', '10:00'),
    ('Проверить, чтобы в раздевалке', 'Подготовка студии', '09:30', '10:00'),
    ('Проверить, чтобы в зоне обувницы', 'Уборка', '09:30', '10:00'),
    ('Протереть', 'Уборка', '09:30', '10:00'),
    ('Проверить, чтобы на полу', 'Уборка', '09:30', '10:00'),
    ('В раздевалке ковры', 'Уборка', '09:30', '10:00'),
    ('В течение рабочего дня работа с заявками', 'Продажи', '10:00', '20:30'),
    ('Написать утренний отчет', 'Отчёты', '10:00', '11:00'),
    ('Ответить на все непрочитанные', 'Клиенты', '10:00', '11:00'),
    ('В инстаграме проверить', 'Клиенты', '11:00', '12:00'),
    ('В обеденный перерыв', 'Клиенты', '13:00', '15:00'),
    ('На новую заявку', 'Продажи', '10:00', '20:30'),
    ('Работаем в студии с пришедшими', 'Продажи', '10:00', '20:30'),
    ('Выборочно у клиентов', 'Клиенты', '10:00', '20:30'),
    ('В студии всегда должна', 'Клиенты', '10:00', '20:30'),
    ('В течение дня обязательно проверять порядок', 'Уборка', '12:00', '18:00'),
    ('После утренних тренировок', 'Уборка', '13:00', '15:00'),
    ('Подмести/пропылесосить', 'Уборка', '21:00', '21:30'),
    ('В шкафчиках проверить', 'Уборка', '21:00', '21:30'),
    ('Выключить свет', 'Подготовка студии', '21:00', '21:30'),
    ('В уборной долить мыло', 'Уборка', '21:00', '21:30'),
    ('Скинуть отчет о продажах', 'Отчёты', '21:00', '21:30'),
    ('Скинуть отчет об уборке', 'Отчёты', '21:00', '21:30'),
    ('Написать в чат с тренерами', 'Отчёты', '20:00', '21:00'),
    ('Почистить пылесос', 'Уборка', '21:00', '21:30'),
    ('Вынести мусор', 'Уборка', '21:00', '21:30'),
    ('Оставить на следующий день', 'Уборка', '21:00', '21:30')
  ), plan as (
    select i.id,
           case when v_seed and i.tag_ids = '{}' then
             (select array_agg(t.id) from public.workday_tags t where t.name = k.tag) end as tags,
           coalesce(k.t_from, case when s.title ilike 'Начало%' then time '09:30'
                                   when s.title ilike 'Конец%' then time '21:00'
                                   else time '10:00' end) as t_from,
           coalesce(k.t_to, case when s.title ilike 'Начало%' then time '10:00'
                                 when s.title ilike 'Конец%' then time '21:30'
                                 else time '20:30' end) as t_to
      from public.workday_items i
      join public.workday_sections s on s.id = i.section_id
      left join lateral (select * from known where i.title ilike known.prefix || '%'
                          order by length(known.prefix) desc limit 1) k on true)
  update public.workday_items i
     set tag_ids = coalesce(p.tags, i.tag_ids),
         due_time = coalesce(i.due_time, p.t_to),
         start_time = coalesce(i.start_time, least(p.t_from, i.due_time))
    from plan p
   where p.id = i.id
     and (i.due_time is null or i.start_time is null or p.tags is not null);
end;
$$;
