-- Локальная проверка MCP-сервера (README.md, «Проверка на своём компьютере»).
-- Только для тестовой базы, собранной db/test/build-schema.sh — НЕ для боевой.
-- Пароль роли mcp_reader, суперадминистратор owner@example.com и немного
-- данных, чтобы инструментам было что показать.

alter role mcp_reader password 'mcp_local';

-- Учётная запись без handle_new_user (тот пускает только по карточке клиента).
set session_replication_role = replica;
insert into auth.users (id, email)
values ('00000000-0000-0000-0000-00000000a001', 'owner@example.com')
on conflict (id) do nothing;
set session_replication_role = origin;

insert into access_user_rights (user_id, portal, rights)
values ('00000000-0000-0000-0000-00000000a001', true, array['portal.admin'])
on conflict (user_id) do update set portal = true, rights = excluded.rights;

do $$
declare
  s uuid; m uuid; c uuid; w uuid; e uuid; b uuid;
begin
  if exists (select 1 from studios where name = 'Демо-клуб MCP') then return; end if;
  insert into studios (name, format, city) values ('Демо-клуб MCP', 'packages', 'Тбилиси') returning id into s;
  insert into memberships (studio_id, name, kind, visits_count, duration_days, price)
    values (s, 'Пакет 8 занятий', 'package', 8, 30, 300) returning id into m;
  insert into clients (studio_id, first_name, last_name, email, phone, registration_date)
    values (s, 'Тамара', 'Квернадзе', 'tamara@example.com', '+995555123456', current_date - 3) returning id into c;
  insert into sales (studio_id, client_id, membership_id, total_amount, sold_at, sale_kind, payment_method)
    values (s, c, m, 300, current_date - 2, 'new', 'cash');
  insert into workouts (studio_id, name, capacity) values (s, 'Стретчинг', 10) returning id into w;
  insert into schedule_entries (studio_id, workout_id, kind, starts_at, ends_at)
    values (s, w, 'group', now() - interval '1 day', now() - interval '23 hours') returning id into e;
  insert into schedule_bookings (studio_id, entry_id, client_id, status) values (s, e, c, 'booked') returning id into b;
  update schedule_bookings set status = 'attended' where id = b;
  insert into cash_operations (studio_id, kind, category, amount, comment)
    values (s, 'income', 'Продажа', 300, 'Оплата от Тамары'), (s, 'expense', 'Хозтовары', 40, '');
  insert into nps_responses (studio_id, score, comment, client_id)
    values (s, 9, 'Тамара довольна, звоните +995 555 12 34 56', c);
end $$;
