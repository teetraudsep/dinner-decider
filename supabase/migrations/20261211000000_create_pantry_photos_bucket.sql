-- Dinner Decider: private storage for fridge/pantry photos
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Run it once.
--
-- Photos are stored as  pantry-photos/<user id>/<file name>.jpg
-- Each signed-in user can only upload, see and delete files in their own folder.

-- 1. The bucket. Private (no public links), max 10 MB per photo, images only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pantry-photos', 'pantry-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp']);

-- 2. Row-level security on the files: your own folder only.
create policy "Users can upload their own pantry photos"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'pantry-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users can view their own pantry photos"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'pantry-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users can delete their own pantry photos"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'pantry-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
