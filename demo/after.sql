-- Функция из db/client_app_fixes.sql: в живой базе есть, а при сборке с нуля
-- старые файлы идут в другом порядке, и она не создаётся.
create or replace function public.my_stats_30d()
returns table (studio_id uuid, user_id uuid, visits_30d int, calories_30d int,
  visits_percentile double precision, calories_percentile double precision, cohort_size bigint)
language sql stable security definer set search_path = public as $$
  select m.studio_id, m.user_id, m.visits_30d, m.calories_30d,
         m.visits_percentile, m.calories_percentile, m.cohort_size
  from public.client_stats_30d_mv m where m.user_id = auth.uid()
$$;
-- Счета сотрудников в демо — российские (вымышленные), а не грузинские IBAN.
alter table public.trainer_bank_details drop constraint if exists trainer_bank_details_account_number_check;
