-- Перенос массажа обрывался по лимиту времени (роль anon — 3 с). Карточку
-- клиента клуба искали перебором всех клиентов на каждую запись: индексы
-- clients_phone_key_idx / clients_phone2_key_idx / clients_email_norm_idx —
-- частичные («… is not null»), и без этого условия в запросе не работают.
create or replace function public.massage_match_client(p_phone text, p_email text)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare
  v_key text := public.client_phone_key(p_phone);
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_ids uuid[];
begin
  if v_key is not null then
    select array_agg(id) into v_ids from (
      select f.id from (
        select c.id, c.studio_id from public.clients c
         where c.phone is not null and public.client_phone_key(c.phone) = v_key
        union
        select c.id, c.studio_id from public.clients c
         where c.phone2 is not null and public.client_phone_key(c.phone2) = v_key) f
        join public.studios s on s.id = f.studio_id and s.format = 'packages'
       limit 2) x;
    if cardinality(v_ids) = 1 then return v_ids[1]; end if;
    -- Один номер у нескольких карточек — не угадываем.
    if v_ids is not null then return null; end if;
  end if;
  if v_email is not null then
    select array_agg(id) into v_ids from (
      select c.id from public.clients c join public.studios s on s.id = c.studio_id and s.format = 'packages'
       where c.email is not null and lower(btrim(c.email)) = v_email
       limit 2) x;
    if cardinality(v_ids) = 1 then return v_ids[1]; end if;
  end if;
  return null;
end;
$$;

-- Запас: лимит времени PostgREST берёт из настроек вызываемой функции.
alter function public.massage_sync_import(text, jsonb) set statement_timeout = '30s';
alter function public.massage_sync_put(text, bigint, jsonb) set statement_timeout = '15s';
alter function public.massage_sync_missing(text, jsonb) set statement_timeout = '15s';
