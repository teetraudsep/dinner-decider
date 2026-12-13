-- Dinner Decider: your own photo of a dinner you cooked
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Safe to run more than once.
--
-- One photo per cooked dinner. It is stored as
--   dinner-photos/<user id>/<cooked dinner id>.jpg
-- so a new photo simply replaces the old one. The bucket is private: each
-- signed-in user can only add, see, replace and delete files in their own folder.

-- 1. The bucket. Private (no public links), max 2 MB per photo (the app sends
--    about 150-200 KB), JPEG only. If it already exists, its settings are updated.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dinner-photos', 'dinner-photos', false, 2097152, array['image/jpeg'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 2. Row-level security on the files: your own folder only.
drop policy if exists "Users can upload their own dinner photos" on storage.objects;
create policy "Users can upload their own dinner photos"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'dinner-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users can view their own dinner photos" on storage.objects;
create policy "Users can view their own dinner photos"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'dinner-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Replacing a photo overwrites the file, which needs "update".
drop policy if exists "Users can replace their own dinner photos" on storage.objects;
create policy "Users can replace their own dinner photos"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'dinner-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'dinner-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users can delete their own dinner photos" on storage.objects;
create policy "Users can delete their own dinner photos"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'dinner-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- 3. Where each dinner's photo is. It can only be that dinner's own file in
--    that user's own folder, so one dinner never points at another's photo.
alter table public.cooked_dinners
  add column if not exists photo_path text;

alter table public.cooked_dinners
  drop constraint if exists cooked_dinners_photo_path_own;
alter table public.cooked_dinners
  add constraint cooked_dinners_photo_path_own
  check (photo_path is null or photo_path = user_id::text || '/' || id::text || '.jpg');

-- 4. Check: this should list the bucket (public = false) and the 4 policies above.
select id, public::text, file_size_limit::text from storage.buckets where id = 'dinner-photos'
union all
select policyname, cmd, null from pg_policies
where schemaname = 'storage' and tablename = 'objects' and policyname like '%dinner photos';
