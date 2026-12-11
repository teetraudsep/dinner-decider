-- Dinner Decider: private storage for fridge/pantry photos
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Safe to run more than once.
--
-- Photos are stored as  pantry-photos/<user id>/<file name>.jpg
-- Each signed-in user can only upload, see and delete files in their own folder.

-- 1. The bucket. Private (no public links), max 10 MB per photo, images only.
--    If it already exists, its settings are updated to these.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pantry-photos', 'pantry-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 2. Row-level security on the files: your own folder only.
drop policy if exists "Users can upload their own pantry photos" on storage.objects;
create policy "Users can upload their own pantry photos"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'pantry-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users can view their own pantry photos" on storage.objects;
create policy "Users can view their own pantry photos"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'pantry-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users can delete their own pantry photos" on storage.objects;
create policy "Users can delete their own pantry photos"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'pantry-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- 3. Check: this should list the bucket (public = false) and the 3 policies above.
select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'pantry-photos'
union all
select policyname, null, null, null from pg_policies
where schemaname = 'storage' and tablename = 'objects' and policyname like '%pantry photos';
