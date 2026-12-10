-- MCP-сервер для Claude (решение владельца 2026-12-10): данные Base40 для
-- custom connector Claude — только чтение, без персональных данных клиентов.
-- Сервер — integrations/base40-mcp (https://mcp.base40.fit/mcp, свой OAuth,
-- вход — суперадминистратор `portal.admin`). Админку не меняет.
--
-- Устройство доступа:
--   * роль `mcp_reader` (LOGIN, без пароля в репозитории — пароль ставит
--     владелец вручную: AGENT_TASKS.md, Задача 19); не наследует ничего, не
--     обходит RLS, все её транзакции — только чтение
--     (default_transaction_read_only), запрос — не дольше 20 с;
--   * ей доступна только схема `mcp`: SELECT на представления и EXECUTE на
--     функции отчётов. Таблицы `public` ей не выданы;
--   * в представлениях нет имён, фамилий, почты, телефонов, дат рождения и
--     свободных текстов клиентов — только id и цифры. Имена сотрудников
--     (тренер, продавец) — есть: это не клиенты;
--   * тексты обратной связи отдаёт одна функция `mcp.feedback_items` —
--     имена (все известные базе: клиенты, сотрудники, профили) и контакты
--     (почта, телефоны, ссылки, ники) вырезаны внутри базы, исходный текст
--     наружу не выходит.
-- Представления принадлежат владельцу базы (мигратор — supabase_admin) и
-- читают таблицы его правами — RLS для них не действует, граница — состав
-- колонок. Функции отчётов — security invoker (читают только представления
-- mcp), stable — писать не могут. Security definer — только
-- `mcp.scrub_texts` и `mcp.feedback_items`: им нужны имена из карточек,
-- наружу отдают уже вычищенный текст.
-- Даты периода — по Тбилиси, как в админке.

create schema if not exists mcp;
revoke all on schema mcp from public;

-- Роль. Нет прав создавать роли — миграция не падает (админка должна
-- стартовать), сервер просто не подключится; причина — в NOTICE.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'mcp_reader') then
    begin
      create role mcp_reader login noinherit nosuperuser nocreatedb nocreaterole
        noreplication nobypassrls;
    exception when insufficient_privilege then
      raise notice 'mcp_reader не создана: нет права CREATEROLE';
    end;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Помощники

create or replace function mcp.local_date(ts timestamptz)
returns date language sql immutable parallel safe
as $$ select (ts at time zone 'Asia/Tbilisi')::date $$;

-- Сегодня по Тбилиси.
create or replace function mcp.today()
returns date language sql stable parallel safe
as $$ select (now() at time zone 'Asia/Tbilisi')::date $$;

-- ---------------------------------------------------------------------------
-- Кто может подключить сервер: суперадминистраторы портала. Почта — только
-- хэшем (SHA-256 от почты без регистра и пробелов): сервер сверяет введённую
-- почту, не видя чужих адресов.

create or replace view mcp.superadmins as
select r.user_id,
       encode(sha256(convert_to(lower(trim(u.email)), 'UTF8')), 'hex') as email_sha256
  from public.access_user_rights r
  join auth.users u on u.id = r.user_id
 where r.portal and 'portal.admin' = any (r.rights)
   and u.email is not null;

-- ---------------------------------------------------------------------------
-- Справочники

create or replace view mcp.studios as
select s.id, s.name, s.city, s.format, s.ownership, s.brand_id, s.booking_closed, s.created_at
  from public.studios s;

-- Сотрудники справочника (тренеры, администраторы, массажисты) — имя и роль.
create or replace view mcp.staff as
select t.id, t.full_name, t.role, t.rating_avg, t.rating_count,
       coalesce((select array_agg(ts.studio_id) from public.trainer_studios ts
                  where ts.trainer_id = t.id), '{}') as studio_ids
  from public.trainers t;

create or replace view mcp.workouts as
select w.id, w.studio_id, w.name, w.type, w.description, w.capacity, w.color, w.met_value,
       w.created_at,
       coalesce((select jsonb_agg(jsonb_build_object('studio_id', c.studio_id, 'capacity', c.capacity))
                   from public.workout_capacities c where c.workout_id = w.id), '[]') as capacities
  from public.workouts w;

create or replace view mcp.membership_types as
select m.id, m.studio_id, m.name, m.kind, m.description, m.price, m.full_price,
       m.savings_amount, m.price_per_class, m.visits_count, m.personal_count,
       m.diagnostics_count, m.duration_days, m.max_payments, m.installment_enabled,
       m.freeze_days_allowed, m.is_active, m.sort_order, m.created_at
  from public.memberships m;

-- ---------------------------------------------------------------------------
-- Продажи абонементов (раздел «Абонементы»): без комментариев (в них бывают
-- имена и телефоны), без имени клиента — только client_id.

create or replace view mcp.sales as
select s.id, s.studio_id, s.client_id, s.membership_id,
       m.name as membership_name, m.kind as membership_kind,
       s.sold_at, s.created_at, s.total_amount, s.list_price,
       coalesce(s.discount_amount, 0) as discount_amount,
       nullif(upper(trim(s.promo_code)), '') as promo_code,
       s.payment_type::text as payment_type, s.payment_method::text as payment_method,
       coalesce(s.source, 'admin') as source, s.sale_kind,
       s.seller_id, coalesce(sel.full_name, s.admin_name) as seller_name,
       s.trainer_id, s.trainer_name,
       case when s.onec_ref is not null then 'import_1c'
            when s.carryover_ref is not null or m.kind = 'carryover' then 'carryover'
            when s.source = 'mobile' then 'mobile'
            else 'admin' end as added_via,
       s.transferred_at is not null as transferred,
       cm.status as membership_status, cm.started_at as membership_started_at,
       cm.ends_at as membership_ends_at, cm.visits_left, cm.personal_left, cm.diagnostics_left,
       pay.installments_count, pay.paid_amount, pay.unpaid_amount, pay.overdue_amount,
       pay.written_off_amount, pay.next_due_date,
       coalesce(rf.amount, 0) as refunded_amount,
       case when cm.status = 'refunded' or pay.written_off_amount > 0 or rf.amount > 0 then 'refunded'
            when pay.unpaid_amount = 0 then 'paid'
            when pay.next_due_date < mcp.today() then 'overdue'
            else 'pending' end as payment_state
  from public.sales s
  left join public.memberships m on m.id = s.membership_id
  left join public.trainers sel on sel.id = s.seller_id
  left join lateral (
    select c.status, c.started_at, c.ends_at, c.visits_left, c.personal_left, c.diagnostics_left
      from public.client_memberships c
     where c.sale_id = s.id
     order by c.created_at desc
     limit 1
  ) cm on true
  cross join lateral (
    select count(i.id)::int as installments_count,
           case when count(i.id) = 0 then s.total_amount
                else coalesce(sum(i.amount) filter (where i.paid), 0) end as paid_amount,
           coalesce(sum(i.amount) filter (where not i.paid and not i.refunded), 0) as unpaid_amount,
           coalesce(sum(i.amount) filter (where not i.paid and not i.refunded
                                              and i.due_date < mcp.today()), 0) as overdue_amount,
           coalesce(sum(i.amount) filter (where i.refunded), 0) as written_off_amount,
           min(i.due_date) filter (where not i.paid and not i.refunded) as next_due_date
      from public.sale_installments i
     where i.sale_id = s.id
  ) pay
  left join lateral (
    select sum(r.amount) as amount from public.refunds r where r.sale_id = s.id
  ) rf on true;

-- Платежи по абонементам — как в дашборде и зарплатах: продажа без графика —
-- одна оплата всей суммой в день продажи; с графиком — каждый платёж
-- (внесённый — днём внесения, paid_on). Способ — у платежа, иначе у продажи.
create or replace view mcp.sale_payments as
select s.id as sale_id, s.studio_id, s.client_id, null::uuid as installment_id,
       m.name as membership_name, m.kind as membership_kind,
       s.sold_at as due_date, true as paid, s.sold_at as paid_on, s.total_amount as amount,
       s.payment_method::text as method, false as written_off,
       s.seller_id, coalesce(sel.full_name, s.admin_name) as seller_name
  from public.sales s
  left join public.memberships m on m.id = s.membership_id
  left join public.trainers sel on sel.id = s.seller_id
 where not exists (select 1 from public.sale_installments i where i.sale_id = s.id)
union all
select s.id, s.studio_id, s.client_id, i.id,
       m.name, m.kind,
       i.due_date, i.paid, case when i.paid then coalesce(i.paid_at, i.due_date) end, i.amount,
       coalesce(i.payment_method, s.payment_method)::text, i.refunded,
       s.seller_id, coalesce(sel.full_name, s.admin_name)
  from public.sale_installments i
  join public.sales s on s.id = i.sale_id
  left join public.memberships m on m.id = s.membership_id
  left join public.trainers sel on sel.id = s.seller_id;

create or replace view mcp.other_sales as
select o.id, o.studio_id, o.client_id, o.item_id, o.item_kind, o.item_name, o.quantity,
       o.unit_price, o.total_amount, coalesce(o.discount_amount, 0) as discount_amount,
       o.sold_at, o.created_at, o.payment_method::text as payment_method, o.seller_id,
       coalesce(sel.full_name, o.admin_name) as seller_name
  from public.other_sales o
  left join public.trainers sel on sel.id = o.seller_id;

-- Возвраты: без причины (свободный текст).
create or replace view mcp.refunds as
select r.id, r.studio_id, r.sale_id, r.other_sale_id, r.amount, r.method::text as method,
       r.refunded_at, mcp.local_date(r.refunded_at) as refunded_on
  from public.refunds r;

-- Абонементы клиентов (история и статусы) — без комментариев.
create or replace view mcp.client_memberships as
select c.id, c.client_id, c.studio_id, c.membership_id, m.kind as membership_kind,
       coalesce(c.balance_kind, case when m.kind = 'personal' then 'personal' else 'group' end)
         as balance_kind,
       c.sale_id, c.status, c.created_at, mcp.local_date(c.created_at) as created_on,
       c.started_at, c.ends_at, c.starts_on_first_visit, c.visits_left, c.personal_left,
       c.diagnostics_left, c.frozen_at, c.frozen_until, c.cancelled_at
  from public.client_memberships c
  left join public.memberships m on m.id = c.membership_id;

-- ---------------------------------------------------------------------------
-- Клиенты — без имён, контактов, даты рождения и заметок: id, клуб,
-- регистрация, источник, возраст полными годами, пол, есть ли вход в
-- приложение, статус клуба (ЧК / БЧК / ПЧК — как clients_with_status).

create or replace view mcp.clients as
select c.id, c.studio_id, c.registration_date, mcp.local_date(c.created_at) as created_on,
       coalesce(c.source, 'admin') as source, c.gender,
       case when c.birthday is not null and c.birthday <= current_date
                 and c.birthday > current_date - interval '110 years'
            then date_part('year', age(current_date, c.birthday))::int end as age,
       c.user_id is not null as has_app_account,
       c.last_visit_date, mcp.local_date(c.app_last_seen_at) as app_last_seen_on,
       case when st.has_active then 'chk' when st.has_any then 'bchk' else 'pchk' end as club_status
  from public.clients c
  left join lateral (
    select count(*) > 0 as has_any,
           coalesce(bool_or(cm.status = 'frozen'
                            or (cm.status = 'active' and (cm.ends_at is null or cm.ends_at >= current_date))),
                    false) as has_active
      from public.client_memberships cm
      left join public.memberships m on m.id = cm.membership_id
     where cm.client_id = c.id and m.kind is distinct from 'trial'
  ) st on true;

-- Ответы анкеты приложения: откуда узнал и цель (варианты из списка).
create or replace view mcp.client_profiles as
select c.id as client_id, c.studio_id, mp.referral_source, mp.primary_goal::text as primary_goal
  from public.clients c
  join public.member_profiles mp on mp.user_id = c.user_id;

-- ---------------------------------------------------------------------------
-- Расписание: занятия с вместимостью и счётчиками записей.

create or replace view mcp.schedule_entries as
select e.id, e.studio_id, e.kind, e.workout_id, w.name as workout_name,
       case when e.kind = 'other' then e.title end as title,
       e.starts_at, e.ends_at, mcp.local_date(e.starts_at) as local_date,
       to_char(e.starts_at at time zone 'Asia/Tbilisi', 'HH24:MI') as local_time,
       extract(isodow from e.starts_at at time zone 'Asia/Tbilisi')::int as weekday,
       nullif(coalesce(e.capacity, w.capacity), 0) as capacity,
       e.cancelled_at is not null as cancelled, e.cancelled_at,
       coalesce(tr.ids, '{}') as trainer_ids, coalesce(tr.names, '{}') as trainer_names,
       coalesce(sub.ids, '{}') as replaced_trainer_ids,
       coalesce(b.booked, 0) as booked, coalesce(b.attended, 0) as attended,
       coalesce(b.no_show, 0) as no_show, coalesce(b.cancelled, 0) as cancelled_bookings,
       coalesce(b.waitlist, 0) as waitlist, coalesce(b.trial_attended, 0) as trial_attended
  from public.schedule_entries e
  left join public.workouts w on w.id = e.workout_id
  left join lateral (
    select array_agg(t.id order by t.full_name) as ids,
           array_agg(coalesce(t.full_name, 'Без имени') order by t.full_name) as names
      from public.schedule_entry_trainers et
      join public.trainers t on t.id = et.trainer_id
     where et.entry_id = e.id
  ) tr on true
  left join lateral (
    select array_agg(s.replaced_trainer_id) as ids
      from public.schedule_entry_substitutions s where s.entry_id = e.id
  ) sub on true
  left join lateral (
    select count(*) filter (where sb.status = 'booked')::int as booked,
           count(*) filter (where sb.status = 'attended')::int as attended,
           count(*) filter (where sb.status = 'no_show')::int as no_show,
           count(*) filter (where sb.status = 'cancelled')::int as cancelled,
           count(*) filter (where sb.status = 'waitlist')::int as waitlist,
           count(*) filter (where sb.status = 'attended' and mk.kind = 'trial')::int as trial_attended
      from public.schedule_bookings sb
      left join public.client_memberships cm on cm.id = sb.charged_membership_id
      left join public.memberships mk on mk.id = cm.membership_id
     where sb.entry_id = e.id
  ) b on true;

-- Записи на занятия (журнал bookings_log — и записи удалённых занятий): без
-- имени, телефона, почты и причины отмены.
create or replace view mcp.bookings as
select l.id, l.booking_id, l.entry_id, l.studio_id, l.client_id,
       coalesce(e.kind, 'group') as entry_kind, l.workout_id, l.workout_name, l.workout_type,
       l.starts_at, mcp.local_date(l.starts_at) as local_date, l.status,
       l.booked_at, l.cancelled_at, l.cancelled_by_kind, l.cancelled_lead_minutes,
       l.no_show_excused, l.calories,
       case when sb.booked_by is null then null
            when sb.booked_by = sb.user_id then 'client' else 'staff' end as booked_by_kind,
       mk.kind as charged_membership_kind
  from public.bookings_log l
  left join public.schedule_entries e on e.id = l.entry_id
  left join public.schedule_bookings sb on sb.id = l.booking_id
  left join public.client_memberships cm on cm.id = sb.charged_membership_id
  left join public.memberships mk on mk.id = cm.membership_id;

-- ---------------------------------------------------------------------------
-- Касса (наличные): без комментария (свободный текст).

create or replace view mcp.cash_operations as
select o.id, o.studio_id, o.kind, o.category, o.amount, o.occurred_at,
       mcp.local_date(o.occurred_at) as occurred_on, o.user_id as staff_user_id
  from public.cash_operations o;

-- NPS — оценки без комментария (комментарий — mcp.feedback_items).
create or replace view mcp.nps as
select n.id, n.studio_id, n.client_id, n.score, n.survey_type, n.language,
       n.created_at, mcp.local_date(n.created_at) as created_on
  from public.nps_responses n;

-- ---------------------------------------------------------------------------
-- Обезличивание текстов: контакты — шаблонами, имена — по словарю имён базы
-- (клиенты, сотрудники справочника, профили). Один проход на весь список:
-- словарь собирается только из слов, встретившихся в текстах.

create or replace function mcp.scrub_patterns(t text)
returns text language sql immutable parallel safe
as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(t,
    -- почта
    '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[почта]', 'g'),
    -- ссылки
    '(https?://|www\.)[^[:space:]]+', '[ссылка]', 'gi'),
    -- ники
    '@[A-Za-z0-9_.]{3,}', '[ник]', 'g'),
    -- телефоны и номера: 7 цифр и больше подряд, с пробелами, скобками, дефисами
    '\+?[0-9](?:[ ().-]{0,2}[0-9]){6,}', '[телефон]', 'g'),
    -- «меня зовут Анна», «my name is Anna», «имя: Анна»
    '((меня зовут|зовут|my name is|имя[: ]+)[[:space:]]*)[A-Za-zÀ-ÿА-Яа-яЁёა-ჿ-]+', '\1[имя]', 'gi')
$$;

create or replace function mcp.scrub_texts(p_texts text[])
returns text[] language sql stable security definer
set search_path = public, pg_temp
as $$
  with src as (
    select u.t, u.i, mcp.scrub_patterns(u.t) as p
      from unnest(p_texts) with ordinality u(t, i)
  ),
  toks as (
    select s.i, k.ord, k.m[1] as tok
      from src s,
           lateral regexp_matches(s.p, '([A-Za-zÀ-ÿА-Яа-яЁёა-ჿ]+|[^A-Za-zÀ-ÿА-Яа-яЁёა-ჿ]+)', 'g')
             with ordinality k(m, ord)
     where s.p is not null
  ),
  words as (
    select distinct lower(tok) as w from toks where tok ~ '^[A-Za-zÀ-ÿА-Яа-яЁёა-ჿ]{2,}$'
  ),
  names as (
    select distinct lower(x) as n
      from (
        select unnest(regexp_split_to_array(
                 coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '') || ' ' ||
                 coalesce(c.full_name, ''), '[^A-Za-zÀ-ÿА-Яа-яЁёა-ჿ]+')) as x
          from public.clients c
        union all
        select unnest(regexp_split_to_array(coalesce(t.full_name, ''), '[^A-Za-zÀ-ÿА-Яа-яЁёა-ჿ]+'))
          from public.trainers t
        union all
        select unnest(regexp_split_to_array(coalesce(p.full_name, ''), '[^A-Za-zÀ-ÿА-Яа-яЁёა-ჿ]+'))
          from public.profiles p
      ) z
     where length(x) >= 2 and left(lower(x), 3) in (select left(w, 3) from words)
  ),
  -- Слово — имя: точно или в падеже («Анна» → «Анне», «Анну», «Анной»;
  -- «Иван» → «Ивану»; «ნინო» → «ნინოს»): основа имени (без последней
  -- гласной) и одно из окончаний.
  hits as (
    select distinct w.w
      from words w
      join (select n, case when length(n) > 3 and n ~ '[аяьйоеыиуaeioyაეიოუ]$'
                           then left(n, -1) else n end as stem
              from names) nm
        on w.w = nm.n
        or (length(nm.stem) >= 3 and left(w.w, length(nm.stem)) = nm.stem
            and substr(w.w, length(nm.stem) + 1) = any (array[
              '', 'а', 'я', 'у', 'ю', 'е', 'и', 'ы', 'ь', 'ой', 'ей', 'ою', 'ею', 'ем', 'ом',
              'ём', 'ам', 'ям', 'ах', 'ях', 'ами', 'ями', 'ий', 'ия', 'ии', 'ию', 'ией', 'ьи',
              'ью', 'ье', 'ой', 'ов', 'ев', 'ым', 'им', 'ых', 'их', 'ая', 'ую',
              's', 'a', 'e', 'o', 'ს', 'მა', 'ის', 'ით', 'ად', 'ო', 'ზე', 'თან', 'ში', 'სთვის']))
  ),
  rebuilt as (
    select s.i,
           case when s.p is null then null
                else coalesce(string_agg(case when lower(k.tok) in (select w from hits)
                                              then '[имя]' else k.tok end, '' order by k.ord), s.p)
           end as r
      from src s
      left join toks k on k.i = s.i
     group by s.i, s.p
  )
  select coalesce(array_agg(r order by i), '{}') from rebuilt
$$;

-- Вся обратная связь одним списком: обращения (feedback), ответы NPS,
-- комментарии клиентов о тренерах, оценки тренеров. Тексты — уже
-- обезличенные. Оценки тренеров без клуба — клуб тренера (trainer_studios).
create or replace function mcp.feedback_items(
  p_studio_ids uuid[], p_from date, p_to date, p_kinds text[] default null, p_limit int default 300
)
returns table (
  kind text, id text, studio_id uuid, created_at timestamptz, created_on date,
  score int, mood text, topic text, status text, source text, survey_type text,
  trainer_id uuid, client_id uuid, text text, resolution text
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  with items as (
    select 'feedback'::text as kind, f.id::text as id, f.studio_id, f.created_at,
           null::int as score, f.mood, f.topic, f.status, f.source, null::text as survey_type,
           null::uuid as trainer_id, null::uuid as client_id,
           f.message as body, f.resolution_comment as resolution
      from public.feedback f
     where (p_kinds is null or 'feedback' = any (p_kinds))
       and (p_studio_ids is null or f.studio_id = any (p_studio_ids))
       and mcp.local_date(f.created_at) between p_from and p_to
    union all
    select 'nps', n.id::text, n.studio_id, n.created_at, n.score, null, null,
           case when n.handled then 'handled' else 'new' end, null, n.survey_type,
           null, n.client_id, n.comment, null
      from public.nps_responses n
     where (p_kinds is null or 'nps' = any (p_kinds))
       and (p_studio_ids is null or n.studio_id = any (p_studio_ids))
       and mcp.local_date(n.created_at) between p_from and p_to
    union all
    select 'trainer_comment', c.id::text, c.studio_id, c.created_at, null, null, null,
           c.status, case when c.is_anonymous then 'anonymous' else 'named' end, null,
           c.trainer_id, null, c.message, null
      from public.client_trainer_comments c
     where (p_kinds is null or 'trainer_comment' = any (p_kinds))
       and (p_studio_ids is null or c.studio_id = any (p_studio_ids))
       and mcp.local_date(c.created_at) between p_from and p_to
    union all
    select 'trainer_rating', r.trainer_id::text || ':' || md5(r.user_id::text), null,
           coalesce(r.updated_at, r.created_at), r.rating::int, null, null, null, null, null,
           r.trainer_id, null, null, null
      from public.trainer_reviews r
     where (p_kinds is null or 'trainer_rating' = any (p_kinds))
       and (p_studio_ids is null or exists (
             select 1 from public.trainer_studios ts
              where ts.trainer_id = r.trainer_id and ts.studio_id = any (p_studio_ids)))
       and mcp.local_date(coalesce(r.updated_at, r.created_at)) between p_from and p_to
  ),
  picked as (
    select row_number() over (order by i.created_at desc, i.id) as n, i.*
      from items i
     order by i.created_at desc, i.id
     limit greatest(1, least(coalesce(p_limit, 300), 1000))
  ),
  clean as (
    select mcp.scrub_texts(array_agg(body order by n)) as bodies,
           mcp.scrub_texts(array_agg(resolution order by n)) as resolutions
      from picked
  )
  select p.kind, p.id, p.studio_id, p.created_at, mcp.local_date(p.created_at), p.score, p.mood,
         p.topic, p.status, p.source, p.survey_type, p.trainer_id, p.client_id,
         c.bodies[p.n], c.resolutions[p.n]
    from picked p cross join clean c
   order by p.n
$$;

-- ---------------------------------------------------------------------------
-- Аналитика — те же расчёты, что в блоках дашборда админки
-- (apps/admin/src/lib/dashboard-analytics.ts, dashboard-classes.ts,
-- dashboard-marketing.ts, dashboard-stats.ts — там же определения
-- показателей). Поменяли расчёт там — поправить и здесь.

-- «Продажи».
create or replace function mcp.analytics_sales(p_studio_ids uuid[], p_from date, p_to date)
returns jsonb language sql stable
set search_path = mcp, pg_temp
as $$
  with sr as (
    select s.*, coalesce(s.membership_kind = 'trial', false) as trial,
           coalesce(s.membership_kind = 'single', false) as single,
           coalesce(s.membership_kind = 'carryover', false) as carryover,
           coalesce(s.membership_kind = 'personal', false) as personal,
           s.membership_status in ('cancelled', 'refunded') as cancelled_term,
           s.membership_status is null as no_membership
      from mcp.sales s
     where s.studio_id = any (p_studio_ids)
  ),
  sold as (
    select s.* from sr s where not s.carryover and s.sold_at between p_from and p_to
  ),
  classified as (
    select s.id, s.total_amount,
           case when s.single then 'single'
                when h.cnt = 0 then 'new'
                when h.has_open then 'renewal'
                when h.latest >= s.sold_at - 14 then 'renewal'
                else 'return' end as origin
      from sold s
      cross join lateral (
        select count(*) as cnt,
               coalesce(bool_or(x.membership_ends_at is null and not x.cancelled_term), false) as has_open,
               max(x.membership_ends_at) as latest
          from sr x
         where x.client_id = s.client_id and x.personal = s.personal
           and not x.trial and not x.single and not x.no_membership
           and (x.sold_at, x.created_at) < (s.sold_at, s.created_at)
      ) h
  ),
  pays as (
    select p.* from mcp.sale_payments p
     where p.studio_id = any (p_studio_ids) and p.paid and p.paid_on between p_from and p_to
  ),
  others as (
    select o.* from mcp.other_sales o
     where o.studio_id = any (p_studio_ids) and o.sold_at between p_from and p_to
  ),
  money as (
    select p.amount, coalesce(p.method, 'unknown') as method,
           coalesce(p.membership_name, 'Абонемент') as subject, 'membership' as src from pays p
    union all
    select o.total_amount, coalesce(o.payment_method, 'unknown'), coalesce(o.item_name, 'Прочая продажа'),
           'other' from others o
  )
  select jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'tiles', jsonb_build_object(
      'membership_revenue', (select coalesce(sum(total_amount), 0) from sold),
      'memberships_sold', (select count(*) from sold),
      'membership_payments', (select coalesce(sum(amount), 0) from pays),
      'membership_payments_count', (select count(*) from pays),
      'other_revenue', (select coalesce(sum(total_amount), 0) from others),
      'other_sales_count', (select count(*) from others),
      'single_revenue', (select coalesce(sum(total_amount), 0) from sold where single and not no_membership),
      'single_visits', (select count(*) from sold where single and not no_membership),
      'avg_membership_check', (select round(coalesce(avg(total_amount), 0), 2) from sold),
      'avg_membership_payment', (select round(coalesce(avg(amount), 0), 2) from pays),
      'avg_other_check', (select round(coalesce(avg(total_amount), 0), 2) from others),
      'refunds', (select coalesce(sum(r.amount), 0) from mcp.refunds r
                   where r.studio_id = any (p_studio_ids) and r.refunded_on between p_from and p_to)
    ),
    'revenue_by_origin', (
      select coalesce(jsonb_object_agg(origin, jsonb_build_object('revenue', v, 'count', n)), '{}')
        from (select origin, sum(total_amount) v, count(*) n from classified group by origin) q),
    'payment_methods', (
      select coalesce(jsonb_agg(jsonb_build_object('method', method, 'amount', v, 'count', n) order by v desc), '[]')
        from (select method, sum(amount) v, count(*) n from money group by method) q),
    'payment_subjects', (
      select coalesce(jsonb_agg(jsonb_build_object('subject', subject, 'kind', src, 'amount', v) order by v desc), '[]')
        from (select subject, src, sum(amount) v from money group by subject, src) q),
    'top_memberships', (
      select coalesce(jsonb_agg(jsonb_build_object('membership', k, 'amount', v, 'payments', n) order by v desc), '[]')
        from (select coalesce(membership_name, 'Без названия') k, sum(amount) v, count(*) n
                from pays group by 1 order by 2 desc limit 10) q),
    'top_sellers', (
      select coalesce(jsonb_agg(jsonb_build_object('seller_id', sid, 'seller', k, 'amount', v, 'payments', n) order by v desc), '[]')
        from (select seller_id sid, coalesce(seller_name, 'Без продавца') k, sum(amount) v, count(*) n
                from pays group by 1, 2 order by 3 desc limit 10) q)
  )
$$;

-- «Клиенты». Члены клуба — действующий абонемент (не пробный) в этих клубах,
-- в том числе замороженный.
create or replace function mcp.analytics_clients(p_studio_ids uuid[], p_from date, p_to date)
returns jsonb language sql stable
set search_path = mcp, pg_temp
as $$
  with members as (
    select distinct cm.client_id
      from mcp.client_memberships cm
     where cm.studio_id = any (p_studio_ids)
       and cm.membership_kind is distinct from 'trial'
       and (cm.status = 'frozen' or (cm.status = 'active' and (cm.ends_at is null or cm.ends_at >= mcp.today())))
  ),
  m as (select c.* from mcp.clients c join members mb on mb.client_id = c.id),
  visits as (
    select b.client_id, count(*) as n
      from mcp.bookings b
     where b.studio_id = any (p_studio_ids) and b.status = 'attended'
       and b.local_date between p_from and p_to and b.client_id is not null
     group by b.client_id
  ),
  pays as (
    select client_id, amount from mcp.sale_payments where studio_id = any (p_studio_ids) and paid
    union all
    select client_id, total_amount from mcp.other_sales where studio_id = any (p_studio_ids)
    union all
    select coalesce(s.client_id, o.client_id), -r.amount
      from mcp.refunds r
      left join mcp.sales s on s.id = r.sale_id
      left join mcp.other_sales o on o.id = r.other_sale_id
     where r.studio_id = any (p_studio_ids)
  ),
  ltv as (select client_id, sum(amount) as v from pays where client_id is not null group by client_id),
  ages as (
    select case when age is null then 'Не указан' when age < 20 then '10–20' when age < 30 then '20–30'
                when age < 40 then '30–40' when age < 50 then '40–50' when age < 60 then '50–60'
                else '60+' end as g
      from m
  )
  select jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'tiles', jsonb_build_object(
      'members_now', (select count(*) from members),
      'avg_age', (select round(avg(age)::numeric, 1) from m),
      'visits_per_member', (select case when count(*) = 0 then 0
                                        else round(coalesce(sum(v.n), 0)::numeric / count(*), 2) end
                              from members left join visits v using (client_id)),
      'avg_ltv', (select case when count(*) = 0 then 0
                              else round(coalesce(sum(l.v), 0) / count(*), 2) end
                    from members left join ltv l using (client_id))
    ),
    'age_groups', (select coalesce(jsonb_object_agg(g, n), '{}') from (select g, count(*) n from ages group by g) q),
    'top_by_visits', (
      select coalesce(jsonb_agg(jsonb_build_object('client_id', client_id, 'visits', n) order by n desc), '[]')
        from (select client_id, n from visits order by n desc, client_id limit 10) q),
    'top_by_ltv', (
      select coalesce(jsonb_agg(jsonb_build_object('client_id', client_id, 'ltv', v) order by v desc), '[]')
        from (select client_id, v from ltv order by v desc, client_id limit 10) q)
  )
$$;

-- «Занятия». Проведённое — групповое, уже началось, не отменено клубом.
create or replace function mcp.analytics_classes(p_studio_ids uuid[], p_from date, p_to date)
returns jsonb language sql stable
set search_path = mcp, pg_temp
as $$
  with e as (
    select * from mcp.schedule_entries
     where studio_id = any (p_studio_ids) and local_date between p_from and p_to
       and kind in ('group', 'personal')
  ),
  held as (
    select e.*, attended + no_show + booked as held_places
      from e where kind = 'group' and not cancelled and starts_at <= now()
  ),
  visitors as (
    select b.client_id, b.entry_id, b.charged_membership_kind
      from mcp.bookings b join held h on h.id = b.entry_id
     where b.status = 'attended' and b.client_id is not null
  ),
  t as (
    select count(*) as classes, coalesce(sum(attended), 0) as visits, coalesce(sum(no_show), 0) as no_shows,
           coalesce(sum(cancelled_bookings), 0) as cancelled, coalesce(sum(held_places), 0) as held_places,
           coalesce(sum(capacity), 0) as capacity,
           coalesce(sum(attended) filter (where capacity is not null), 0) as visits_capped,
           count(*) filter (where capacity is not null and held_places >= capacity) as full_classes
      from held
  ),
  by_trainer as (
    select tid as trainer_id, tname as trainer, count(*) as classes, sum(h.attended) as visits,
           sum(h.capacity) as capacity, sum(h.attended) filter (where h.capacity is not null) as visits_capped
      from held h, unnest(h.trainer_ids, h.trainer_names) as u(tid, tname)
     group by tid, tname
  ),
  trainer_clients as (
    select tid as trainer_id, v.client_id, count(*) as n
      from held h, unnest(h.trainer_ids) tid, visitors v
     where v.entry_id = h.id group by tid, v.client_id
  ),
  trainer_trials as (
    select tid as trainer_id, v.client_id, min(h.local_date) as first_trial
      from held h, unnest(h.trainer_ids) tid, visitors v
     where v.entry_id = h.id and v.charged_membership_kind = 'trial'
     group by tid, v.client_id
  ),
  purchases as (
    select client_id, sold_at from mcp.sales
     where coalesce(membership_kind, '') not in ('trial', 'single', 'carryover')
       and membership_status is not null and membership_status not in ('cancelled', 'refunded')
  ),
  by_workout as (
    select workout_id, coalesce(workout_name, 'Без тренировки') as workout, count(*) as classes,
           sum(attended) as visits, sum(capacity) as capacity,
           sum(attended) filter (where capacity is not null) as visits_capped
      from held group by 1, 2
  ),
  workout_clients as (
    select h.workout_id, v.client_id, count(*) as n
      from held h join visitors v on v.entry_id = h.id group by 1, 2
  ),
  slots as (
    select coalesce(workout_name, 'Без тренировки') as workout, weekday, local_time,
           count(*) as classes, round(avg(attended), 2) as avg_visits
      from held group by 1, 2, 3
  )
  select jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'tiles', (select jsonb_build_object(
      'fill_rate_pct', case when capacity > 0 then round(100.0 * visits_capped / capacity, 1) end,
      'show_rate_pct', case when visits + no_shows > 0 then round(100.0 * visits / (visits + no_shows), 1) end,
      'avg_per_class', case when classes > 0 then round(visits::numeric / classes, 2) end,
      'visits', visits,
      'unique_clients', (select count(distinct client_id) from visitors),
      'classes_held', classes,
      'personal_visits', (select coalesce(sum(attended), 0) from e
                           where kind = 'personal' and not cancelled and starts_at <= now()),
      'cancel_rate_pct', case when cancelled + held_places > 0
                              then round(100.0 * cancelled / (cancelled + held_places), 1) end,
      'no_shows', no_shows,
      'cancelled_classes', (select count(*) from e where kind = 'group' and cancelled),
      'full_classes', full_classes
    ) from t),
    'trainers', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'trainer_id', b.trainer_id, 'trainer', b.trainer, 'classes', b.classes, 'visits', b.visits,
               'avg', round(b.visits::numeric / b.classes, 2),
               'fill_pct', case when b.capacity > 0 then round(100.0 * b.visits_capped / b.capacity, 1) end,
               'clients', (select count(*) from trainer_clients c where c.trainer_id = b.trainer_id),
               'repeat_pct', (select case when count(*) > 0 then round(100.0 * count(*) filter (where n >= 2) / count(*), 1) end
                                from trainer_clients c where c.trainer_id = b.trainer_id),
               'trial_visitors', (select count(*) from trainer_trials x where x.trainer_id = b.trainer_id),
               'trial_bought', (select count(*) from trainer_trials x where x.trainer_id = b.trainer_id
                                  and exists (select 1 from purchases p where p.client_id = x.client_id
                                                 and p.sold_at >= x.first_trial)),
               'rating', (select st.rating_avg from mcp.staff st where st.id = b.trainer_id)
             ) order by b.classes desc), '[]')
        from by_trainer b),
    'workouts', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'workout_id', w.workout_id, 'workout', w.workout, 'classes', w.classes, 'visits', w.visits,
               'avg', round(w.visits::numeric / w.classes, 2),
               'fill_pct', case when w.capacity > 0 then round(100.0 * w.visits_capped / w.capacity, 1) end,
               'clients', (select count(*) from workout_clients c where c.workout_id is not distinct from w.workout_id),
               'repeat_pct', (select case when count(*) > 0 then round(100.0 * count(*) filter (where n >= 2) / count(*), 1) end
                                from workout_clients c where c.workout_id is not distinct from w.workout_id)
             ) order by w.classes desc), '[]')
        from by_workout w),
    'heatmap', (
      select coalesce(jsonb_agg(jsonb_build_object('weekday', weekday, 'hour', hour, 'classes', classes,
                                                   'avg_visits', avg_visits, 'fill_pct', fill_pct)
                                order by weekday, hour), '[]')
        from (select weekday, split_part(local_time, ':', 1)::int as hour, count(*) as classes,
                     round(avg(attended), 2) as avg_visits,
                     case when sum(capacity) > 0
                          then round(100.0 * sum(attended) filter (where capacity is not null) / sum(capacity), 1) end as fill_pct
                from held group by 1, 2) q),
    'top_slots', (select coalesce(jsonb_agg(to_jsonb(s) order by s.avg_visits desc), '[]')
                    from (select * from slots order by avg_visits desc, classes desc limit 10) s),
    'weak_slots', (select coalesce(jsonb_agg(to_jsonb(s) order by s.avg_visits), '[]')
                     from (select * from slots order by avg_visits, classes desc limit 10) s)
  )
$$;

-- «Маркетинг».
create or replace function mcp.analytics_marketing(p_studio_ids uuid[], p_from date, p_to date)
returns jsonb language sql stable
set search_path = mcp, pg_temp
as $$
  with sr as (
    select s.*, coalesce(s.membership_kind = 'trial', false) as trial,
           coalesce(s.membership_kind = 'single', false) as single,
           coalesce(s.membership_kind = 'carryover', false) as carryover,
           s.membership_status in ('cancelled', 'refunded') as cancelled_term,
           s.membership_status is null as no_membership
      from mcp.sales s where s.studio_id = any (p_studio_ids)
  ),
  purchase as (select * from sr where not trial and not single and not no_membership),
  first_any as (
    select distinct on (client_id) * from purchase order by client_id, sold_at, created_at
  ),
  firsts as (select * from first_any where not carryover),
  cohort as (
    select c.* from mcp.clients c
     where c.studio_id = any (p_studio_ids) and c.registration_date between p_from and p_to
  ),
  buyers as (select f.*, c.registration_date from firsts f left join mcp.clients c on c.id = f.client_id
              where f.sold_at between p_from and p_to),
  sold as (select * from sr where not carryover and sold_at between p_from and p_to),
  trials as (
    select distinct on (client_id) * from sr
     where trial and not cancelled_term and not no_membership and sold_at between p_from and p_to
     order by client_id, sold_at, created_at
  ),
  members as (
    select distinct cm.client_id from mcp.client_memberships cm
     where cm.studio_id = any (p_studio_ids) and cm.membership_kind is distinct from 'trial'
       and (cm.status = 'frozen' or (cm.status = 'active' and (cm.ends_at is null or cm.ends_at >= mcp.today())))
  ),
  scores as (
    select score from mcp.nps where studio_id = any (p_studio_ids) and created_on between p_from and p_to
  ),
  revenue as (select client_id, sum(total_amount) as v from purchase where not carryover group by client_id),
  answers as (
    select c.id, c.has_app_account, p.referral_source, p.primary_goal,
           exists (select 1 from firsts f where f.client_id = c.id) as bought,
           coalesce(r.v, 0) as revenue
      from cohort c
      left join mcp.client_profiles p on p.client_id = c.id
      left join revenue r on r.client_id = c.id
  )
  select jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'tiles', jsonb_build_object(
      'new_clients', (select count(*) from cohort),
      'new_buyers', (select count(*) from buyers),
      'purchase_conversion_pct', (select case when count(*) > 0
                                              then round(100.0 * count(*) filter (where bought) / count(*), 1) end from answers),
      'trial_conversion_pct', (select case when count(*) > 0 then round(100.0 * count(*) filter (where exists (
                                  select 1 from purchase p where p.client_id = t.client_id and not p.carryover
                                     and not p.cancelled_term and p.sold_at >= t.sold_at)) / count(*), 1) end
                                 from trials t),
      'first_purchase_revenue', (select coalesce(sum(total_amount), 0) from buyers),
      'avg_days_to_purchase', (select round(avg(greatest(0, sold_at - registration_date)), 1)
                                 from buyers where registration_date is not null),
      'app_sales_pct', (select case when count(*) > 0
                                    then round(100.0 * count(*) filter (where source = 'mobile') / count(*), 1) end from sold),
      'members_in_app_pct', (select case when count(*) > 0
                                         then round(100.0 * count(*) filter (where c.has_app_account) / count(*), 1) end
                               from members m join mcp.clients c on c.id = m.client_id),
      'nps', (select case when count(*) > 0
                          then round(100.0 * (count(*) filter (where score >= 9) - count(*) filter (where score <= 6)) / count(*), 1) end
                from scores),
      'nps_answers', (select count(*) from scores),
      'discounts', (select coalesce(sum(discount_amount), 0) from sold)
    ),
    'new_clients_funnel', jsonb_build_object(
      'new_clients', (select count(*) from cohort),
      'signed_in_app', (select count(*) from cohort where has_app_account),
      'bought_trial', (select count(distinct s.client_id) from sr s join cohort c on c.id = s.client_id
                         where s.trial and not s.no_membership),
      'bought_single', (select count(distinct s.client_id) from sr s join cohort c on c.id = s.client_id
                          where s.single and not s.no_membership),
      'visited_class', (select count(*) from cohort c where exists (
                          select 1 from mcp.bookings b where b.client_id = c.id and b.status = 'attended')),
      'bought_membership', (select count(*) from answers where bought)
    ),
    'sources', (
      select coalesce(jsonb_agg(jsonb_build_object('source', k, 'clients', n, 'buyers', b, 'revenue', v,
                                                   'conversion_pct', round(100.0 * b / n, 1)) order by n desc), '[]')
        from (select coalesce(referral_source, 'Нет ответа') k, count(*) n, count(*) filter (where bought) b,
                     sum(revenue) v from answers group by 1) q),
    'goals', (
      select coalesce(jsonb_agg(jsonb_build_object('goal', k, 'clients', n, 'buyers', b) order by n desc), '[]')
        from (select coalesce(primary_goal, 'Нет ответа') k, count(*) n, count(*) filter (where bought) b
                from answers group by 1) q),
    'promo_codes', (
      select coalesce(jsonb_agg(jsonb_build_object('code', promo_code, 'amount', v, 'sales', n) order by v desc), '[]')
        from (select promo_code, sum(total_amount) v, count(*) n from sr
               where promo_code is not null and sold_at between p_from and p_to group by 1) q),
    'sales_channels', (
      select coalesce(jsonb_object_agg(k, n), '{}')
        from (select case when source = 'mobile' then 'app' else 'admin' end k, count(*) n from sold group by 1) q)
  )
$$;

-- ---------------------------------------------------------------------------
-- Права роли

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'mcp_reader') then
    return;
  end if;
  alter role mcp_reader set default_transaction_read_only = on;
  alter role mcp_reader set statement_timeout = '20s';
  alter role mcp_reader set idle_in_transaction_session_timeout = '30s';
  alter role mcp_reader set search_path = mcp;
  alter role mcp_reader connection limit 10;

  grant usage on schema mcp to mcp_reader;
  revoke all on all tables in schema mcp from public;
  grant select on all tables in schema mcp to mcp_reader;
  revoke all on all functions in schema mcp from public;
  grant execute on all functions in schema mcp to mcp_reader;
end $$;
