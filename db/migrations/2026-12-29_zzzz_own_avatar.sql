-- «Мой аккаунт» (2026-12-28): своё фото ставит и человек портала без клуба
-- (сотрудник управляющей компании). Загрузка в папку staff/ бакета avatars —
-- сотруднику клуба или человеку портала; путь в профиль пишет сервер админки.
drop policy if exists "avatars staff folder insert" on storage.objects;
create policy "avatars staff folder insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = 'staff'
    and (public.is_staff((select auth.uid())) or public.is_portal_user((select auth.uid())))
  );
