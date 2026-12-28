-- ============================================================================
-- Отзывы о массаже — в карточке массажиста: приложение («Клуб» → «Массажисты»)
-- и «Сотрудники» портала (решение владельца 2026-12-28).
--
-- Отзыв из письма после сеанса попадает в massage_reviews, как и раньше.
-- Массажист раздела «Массаж» связан с сотрудником справочника —
-- massage_specialists.trainer_id. По этой связи:
--   * оценка входит в рейтинг сотрудника (trainers_rating_calc);
--   * отзыв с текстом виден среди «Отзывов клиентов» сразу, без модерации (на
--     сайте записи он уже опубликован): client_trainer_comments_published
--     (+ rating) и client_trainer_comment_counts. Имя — «Анна К.».
-- Поправили или удалили отзыв, сменили связь — рейтинг пересчитан.
-- Массажист с ролью «Массажист» читает в портале свои отзывы.
--
-- Разово: массажисты связаны с сотрудниками по имени, если совпадение одно.
-- Рейтинг «из прежнего сервиса», вписанный массажисту вручную, — это те же
-- отзывы с сайта записи: снят, если их там не меньше, иначе считались бы дважды.
--
-- Актуальные определения trainers_rating_calc, client_trainer_comments_published
-- и client_trainer_comment_counts — здесь.
-- Идемпотентно. Выполняет мигратор при старте админки (db/migrate.ts).
-- ============================================================================

create index if not exists massage_reviews_specialist_idx on public.massage_reviews (specialist_id);
create index if not exists massage_specialists_trainer_idx on public.massage_specialists (trainer_id);

-- 1. Рейтинг -------------------------------------------------------------------

create or replace function public.trainers_rating_calc()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _sum numeric;
  _cnt integer;
begin
  select coalesce(sum(r.rating), 0), count(*)
    into _sum, _cnt
    from (
      select tr.rating from public.trainer_reviews tr where tr.trainer_id = new.id
      union all
      select mr.rating
        from public.massage_reviews mr
        join public.massage_specialists s on s.id = mr.specialist_id
       where s.trainer_id = new.id
    ) r;

  if coalesce(new.rating_base_count, 0) = 0 then
    new.rating_base_count := 0;
    new.rating_base_avg := null;
  end if;

  _sum := _sum + coalesce(new.rating_base_avg, 0) * new.rating_base_count;
  _cnt := _cnt + new.rating_base_count;
  new.rating_count := _cnt;
  new.rating_avg := case when _cnt > 0 then round(_sum / _cnt, 2) end;
  return new;
end;
$$;

create or replace function public.massage_reviews_refresh_rating()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Любая запись строки trainers пересчитывает её рейтинг.
  if tg_table_name = 'massage_reviews' then
    update public.trainers t set rating_count = t.rating_count
     where t.id in (select s.trainer_id from public.massage_specialists s
                     where s.id in (new.specialist_id, old.specialist_id));
  else
    update public.trainers t set rating_count = t.rating_count
     where t.id in (new.trainer_id, old.trainer_id);
  end if;
  return null;
end;
$$;
revoke all on function public.massage_reviews_refresh_rating() from public, anon, authenticated;

drop trigger if exists massage_reviews_refresh_rating_aid on public.massage_reviews;
create trigger massage_reviews_refresh_rating_aid
  after insert or delete on public.massage_reviews
  for each row execute function public.massage_reviews_refresh_rating();
-- Сайт записи при каждой правке присылает все отзывы — пересчёт только у изменённых.
drop trigger if exists massage_reviews_refresh_rating_au on public.massage_reviews;
create trigger massage_reviews_refresh_rating_au
  after update on public.massage_reviews
  for each row when (old.rating is distinct from new.rating or old.specialist_id is distinct from new.specialist_id)
  execute function public.massage_reviews_refresh_rating();

drop trigger if exists massage_specialists_refresh_rating_aid on public.massage_specialists;
create trigger massage_specialists_refresh_rating_aid
  after insert or delete on public.massage_specialists
  for each row execute function public.massage_reviews_refresh_rating();
drop trigger if exists massage_specialists_refresh_rating_au on public.massage_specialists;
create trigger massage_specialists_refresh_rating_au
  after update on public.massage_specialists
  for each row when (old.trainer_id is distinct from new.trainer_id)
  execute function public.massage_reviews_refresh_rating();

-- 2. Отзывы в карточке -----------------------------------------------------------

-- Новая колонка rating — тип ответа меняется, поэтому drop.
drop function if exists public.client_trainer_comments_published(uuid);
create function public.client_trainer_comments_published(_trainer_id uuid)
returns table (id uuid, message text, author text, created_at timestamptz, rating integer)
language sql
stable
security definer
set search_path = public
as $$
  select x.id, x.message, x.author, x.created_at, x.rating
    from (
      select c.id, c.message, c.author_public as author, c.created_at, null::int as rating
        from public.client_trainer_comments c
       where c.trainer_id = _trainer_id
         and c.status = 'approved'
      union all
      select md5('massage:' || r.id)::uuid, r.text,
             -- «Client» пишет сайт записи, когда имени нет.
             case when lower(btrim(r.author_name)) in ('', 'client') then null
                  else public.client_trainer_comment_public_name(
                         split_part(btrim(r.author_name), ' ', 1),
                         split_part(regexp_replace(btrim(r.author_name), '\s+', ' ', 'g'), ' ', 2))
             end,
             (r.date + time '12:00') at time zone 'Asia/Tbilisi', r.rating
        from public.massage_reviews r
        join public.massage_specialists s on s.id = r.specialist_id
       where s.trainer_id = _trainer_id
         and btrim(r.text) <> ''
    ) x
   where public.is_staff(auth.uid()) or public.client_can_rate_trainer(_trainer_id)
   order by x.created_at desc, x.id
   limit 200
$$;
revoke all on function public.client_trainer_comments_published(uuid) from public, anon;
grant execute on function public.client_trainer_comments_published(uuid) to authenticated;

create or replace function public.client_trainer_comment_counts(_trainer_ids uuid[])
returns table (trainer_id uuid, comments_count integer)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, (
           select count(*)::int
             from public.client_trainer_comments c
            where c.trainer_id = t.id
              and c.status = 'approved'
         ) + (
           select count(*)::int
             from public.massage_reviews r
             join public.massage_specialists s on s.id = r.specialist_id
            where s.trainer_id = t.id
              and btrim(r.text) <> ''
         )
    from (select distinct unnest(_trainer_ids[1:200]) as id) t
   where public.is_staff(auth.uid()) or public.client_can_rate_trainer(t.id)
$$;
revoke all on function public.client_trainer_comment_counts(uuid[]) from public, anon;
grant execute on function public.client_trainer_comment_counts(uuid[]) to authenticated;

-- 3. Массажист видит свои отзывы в портале -----------------------------------------

drop policy if exists "massage own" on public.massage_reviews;
create policy "massage own" on public.massage_reviews for select to authenticated
  using (specialist_id = any ((select public.auth_massage_own_ids())::text[]));

-- 4. Разово: связь с сотрудниками и вписанный вручную рейтинг ------------------------

with names as (
  select s.id, lower(btrim(n.value)) as name
    from public.massage_specialists s, jsonb_each_text(s.first_name) n
   where s.trainer_id is null and s.deleted_at is null
     and public.massage_text(s.last_name) = '' and btrim(n.value) <> ''
), aliases as (
  -- В массаже имена латиницей, в «Сотрудниках» — по-русски.
  select id, name from names
  union
  select n.id, a.ru
    from names n
    join (values ('ekaterina', 'екатерина'), ('roman', 'роман'), ('victoria', 'виктория')) a (en, ru)
      on a.en = n.name
), pairs as (
  select distinct a.id, t.id as trainer_id
    from aliases a
    join public.trainers t on t.role = 'masseur' and lower(btrim(t.full_name)) = a.name
   where not exists (select 1 from public.massage_specialists x where x.trainer_id = t.id)
), single as (
  select p.* from pairs p
   where (select count(*) from pairs x where x.id = p.id) = 1
     and (select count(*) from pairs x where x.trainer_id = p.trainer_id) = 1
)
update public.massage_specialists s set trainer_id = single.trainer_id
  from single where single.id = s.id;

update public.trainers t
   set rating_base_count = 0, rating_base_avg = null
 where t.role = 'masseur' and t.rating_base_count > 0
   and t.rating_base_count <= (
     select count(*) from public.massage_reviews r
       join public.massage_specialists s on s.id = r.specialist_id
      where s.trainer_id = t.id);

-- Связанным раньше — пересчёт.
update public.trainers t set rating_count = t.rating_count
 where exists (select 1 from public.massage_specialists s where s.trainer_id = t.id);

notify pgrst, 'reload schema';
