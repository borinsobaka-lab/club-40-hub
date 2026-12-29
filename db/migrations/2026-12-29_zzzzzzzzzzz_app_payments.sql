-- Оплата абонементов в мобильном приложении через KEEPZ (решение владельца
-- 2026-12-29), первый этап: только клиенту без действующего абонемента,
-- продления — позже.
--
-- memberships.app_purchase — «Доступна покупка в приложении» (галочка в
-- «Номенклатурах», по умолчанию выключена; только пакет тренировок и пакет
-- персональных).
--
-- app_payments — попытки оплаты: id = integratorOrderId в KEEPZ, цена и клуб
-- зафиксированы при создании. Пишет только сервер админки
-- (lib/app-payments/*.server.ts) функциями app_payment_* (service_role):
--   app_payment_start   — проверяет право на покупку, заводит попытку, отдаёт
--                         прежние открытые (сервер закрывает их в KEEPZ, чтобы
--                         не заплатили дважды);
--   app_payment_opened  — адрес страницы оплаты получен;
--   app_payment_settle  — статус заказа, который сервер сам спросил у KEEPZ.
--                         SUCCESS выдаёт абонемент один раз: продажа (source
--                         'mobile', способ «Приложение», без продавца — бонуса
--                         нет), дальше activate_membership_from_sale.
-- Возврат клиента в приложение и тело колбэка оплатой не считаются.
-- Прямая вставка продажи клиентом по-прежнему закрыта
-- (sales_client_insert_guard).

alter table public.memberships
  add column if not exists app_purchase boolean not null default false;
alter table public.memberships drop constraint if exists memberships_app_purchase_check;
alter table public.memberships add constraint memberships_app_purchase_check
  check (not app_purchase or (coalesce(kind, 'package') in ('package', 'personal') and price > 0));
comment on column public.memberships.app_purchase is
  'Доступна покупка в мобильном приложении (кнопка «Оплатить», KEEPZ)';

create table if not exists public.app_payments (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'keepz',
  -- Тестовый режим KEEPZ: деньги не настоящие.
  is_test boolean not null default false,
  studio_id uuid references public.studios(id) on delete set null,
  client_id uuid references public.clients(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  membership_id uuid references public.memberships(id) on delete set null,
  membership_name text not null,
  amount numeric(12, 2) not null check (amount > 0),
  currency text not null default 'GEL',
  -- open — ждём оплату; paid — оплачен (sale_id пуст — абонемент не выдан,
  -- причина в error); остальное — закрыт без оплаты; refunded — возвращён.
  status text not null default 'open'
    check (status in ('open', 'paid', 'failed', 'canceled', 'refunded')),
  provider_status text,
  transaction_id text,
  checkout_url text,
  sale_id uuid references public.sales(id) on delete set null,
  issued_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  paid_at timestamptz
);
create index if not exists app_payments_client_idx on public.app_payments (client_id, created_at desc);
create index if not exists app_payments_unissued_idx on public.app_payments (created_at)
  where issued_at is null;
create index if not exists app_payments_sale_idx on public.app_payments (sale_id);

comment on table public.app_payments is
  'Оплаты абонементов в приложении (KEEPZ): попытка, статус, выданная продажа; пишет только сервер';

alter table public.app_payments enable row level security;
revoke all on public.app_payments from public, anon, authenticated;
grant select on public.app_payments to authenticated;
grant all on public.app_payments to service_role;
drop policy if exists "app_payments staff read" on public.app_payments;
create policy "app_payments staff read" on public.app_payments
  for select to authenticated
  using (studio_id = any ((select public.auth_network_studio_ids())::uuid[]));

-- Завести попытку. Ответ: { error } или { payment, stale: [...] } — stale
-- сервер закрывает до выдачи адреса оплаты.
create or replace function public.app_payment_start(
  p_user uuid, p_membership uuid, p_test boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_client public.clients%rowtype;
  v_m public.memberships%rowtype;
  v_payment public.app_payments%rowtype;
  v_stale jsonb;
begin
  select c.* into v_client
    from public.clients c
    join public.studios s on s.id = c.studio_id and s.format = 'packages'
   where c.user_id = p_user
   order by c.created_at
   limit 1
   for update of c;
  if not found then
    return jsonb_build_object('error', 'no_client');
  end if;

  select m.* into v_m from public.memberships m
   where m.id = p_membership
     and m.app_purchase and m.is_active and m.price > 0
     and coalesce(m.kind, 'package') in ('package', 'personal')
     and public.catalog_shared(m.studio_id, v_client.studio_id);
  if not found then
    return jsonb_build_object('error', 'not_available');
  end if;

  if public.app_payment_has_membership(v_client.id) then
    return jsonb_build_object('error', 'has_membership');
  end if;

  if (select count(*) from public.app_payments p
       where p.client_id = v_client.id and p.created_at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('error', 'too_many_requests');
  end if;

  -- Оплачено, но ещё не выдано — вторую оплату не начинаем.
  if exists (select 1 from public.app_payments p
              where p.client_id = v_client.id and p.status = 'paid' and p.issued_at is null) then
    return jsonb_build_object('error', 'payment_pending');
  end if;

  select coalesce(jsonb_agg(p.id), '[]'::jsonb) into v_stale
    from public.app_payments p
   where p.client_id = v_client.id and p.status = 'open';

  insert into public.app_payments
    (is_test, studio_id, client_id, user_id, membership_id, membership_name, amount)
  values (coalesce(p_test, false), v_client.studio_id, v_client.id, p_user, v_m.id, v_m.name, v_m.price)
  returning * into v_payment;

  return jsonb_build_object('payment', to_jsonb(v_payment), 'stale', v_stale);
end;
$$;

-- Есть ли у клиента живой абонемент: действующий, замороженный или ждущий,
-- любого вида. Отхоженные и просроченные перед этим закрывает packages_settle.
create or replace function public.app_payment_has_membership(p_client uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.packages_settle(p_client);
  return exists (
    select 1 from public.client_memberships cm
     where cm.client_id = p_client
       and (cm.status in ('frozen', 'pending')
            or (cm.status = 'active'
                and (cm.ends_at is null or cm.ends_at >= (now() at time zone 'Asia/Tbilisi')::date)))
  );
end;
$$;

create or replace function public.app_payment_opened(p_id uuid, p_url text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.app_payments set checkout_url = p_url where id = p_id;
$$;

-- Статус заказа от KEEPZ (сервер спросил его сам) → состояние попытки и, при
-- SUCCESS, выдача абонемента. Повторный вызов ничего не меняет. SUCCESS
-- принимается и после «отменён»: деньги уже списаны.
create or replace function public.app_payment_settle(
  p_id uuid, p_provider_status text, p_transaction text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.app_payments%rowtype;
  v_kind text;
  v_sale uuid;
  v_error text;
begin
  select * into v from public.app_payments where id = p_id for update;
  if not found then
    return null;
  end if;

  if p_provider_status in ('REFUNDED_BY_OPERATOR', 'REFUNDED_BY_INTEGRATOR', 'REFUNDED_BY_KEEPZ') then
    v.status := 'refunded';
  elsif p_provider_status in ('SUCCESS', 'REFUND_REQUESTED', 'PARTIALLY_REFUNDED', 'REFUNDED_FAILED') then
    v.status := 'paid';
    v.paid_at := coalesce(v.paid_at, now());
  elsif v.status = 'open' then
    v.status := case
      when p_provider_status = 'FAILED' then 'failed'
      when p_provider_status in ('CANCELED', 'EXPIRED') then 'canceled'
      else 'open'
    end;
  end if;

  update public.app_payments
     set status = v.status, paid_at = v.paid_at, checked_at = now(),
         provider_status = p_provider_status,
         transaction_id = coalesce(p_transaction, transaction_id)
   where id = p_id;

  -- issued_at, а не sale_id: продажу могли удалить — второй раз не выдаём.
  if p_provider_status = 'SUCCESS' and v.issued_at is null then
    begin
      if v.client_id is null or v.membership_id is null or v.studio_id is null then
        raise exception 'клиент, клуб или номенклатура удалены до оплаты';
      end if;
      perform 1 from public.clients where id = v.client_id for update;
      -- Тип — как в портале: у кого уже был абонемент — продление. Если пока
      -- клиент платил, абонемент оформил администратор, продление его не
      -- вытеснит, а встанет в очередь.
      v_kind := case when exists (
        select 1 from public.client_memberships cm
          join public.memberships m on m.id = cm.membership_id
         where cm.client_id = v.client_id
           and (cm.status in ('active', 'frozen', 'pending')
                or coalesce(m.kind, 'package') in ('package', 'personal', 'carryover'))
      ) then 'renewal' else 'new' end;
      insert into public.sales (
        studio_id, client_id, membership_id, sold_at, total_amount, down_payment_amount,
        remaining_installments, source, sale_kind, payment_method, list_price, discount_amount,
        comment
      ) values (
        v.studio_id, v.client_id, v.membership_id, (now() at time zone 'Asia/Tbilisi')::date,
        v.amount, v.amount, 0, 'mobile', v_kind, 'app', v.amount, 0,
        case when v.is_test then 'ТЕСТОВАЯ оплата в приложении (KEEPZ), деньги не настоящие'
             else 'Оплачено в приложении через KEEPZ' end
          || coalesce(', транзакция ' || coalesce(p_transaction, v.transaction_id), '')
      ) returning id into v_sale;
      update public.app_payments
         set sale_id = v_sale, issued_at = now(), error = null
       where id = p_id;
    exception when others then
      -- Деньги получены: попытка остаётся «оплачен, не выдан», сервер повторяет.
      v_error := sqlerrm;
      update public.app_payments set error = left(v_error, 500) where id = p_id;
    end;
  end if;

  select * into v from public.app_payments where id = p_id;
  return to_jsonb(v);
end;
$$;

-- Что проверить фоном: открытые попытки и оплаченные без выдачи; закрытые без
-- оплаты — ещё сутки раз в час (вдруг деньги всё же прошли).
create or replace function public.app_payments_due(p_limit integer default 50)
returns setof public.app_payments
language sql
security definer
set search_path = public
as $$
  select * from public.app_payments p
   where p.issued_at is null
     and (p.status in ('open', 'paid')
          or (p.status in ('failed', 'canceled')
              and p.created_at > now() - interval '1 day'
              and p.checked_at < now() - interval '1 hour'))
     and p.created_at < now() - interval '1 minute'
     -- Свежие — каждую минуту, старые — реже.
     and (p.checked_at is null
          or p.checked_at < now() - least(interval '1 hour', greatest(interval '50 seconds', (now() - p.created_at) / 20)))
   order by p.checked_at nulls first, p.created_at
   limit p_limit;
$$;

revoke all on function public.app_payment_start(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.app_payment_has_membership(uuid) from public, anon, authenticated;
revoke all on function public.app_payment_opened(uuid, text) from public, anon, authenticated;
revoke all on function public.app_payment_settle(uuid, text, text) from public, anon, authenticated;
revoke all on function public.app_payments_due(integer) from public, anon, authenticated;
grant execute on function public.app_payment_start(uuid, uuid, boolean) to service_role;
grant execute on function public.app_payment_has_membership(uuid) to service_role;
grant execute on function public.app_payment_opened(uuid, text) to service_role;
grant execute on function public.app_payment_settle(uuid, text, text) to service_role;
grant execute on function public.app_payments_due(integer) to service_role;
