-- Dinner Decider: cooked dinners and their ratings
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Safe to run more than once.
--
-- One row per dinner the family cooked. The row is added when the Rate screen
-- opens (right after "Done — enjoy dinner"); the stars, tags and note are filled
-- in when the user taps "Save rating". Each signed-in user can only see and
-- change their own dinners.

-- 1. The table.
create table if not exists public.cooked_dinners (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,

  -- Dish name, e.g. "Lemon chicken with roasted broccoli".
  name text not null
    check (char_length(trim(name)) between 1 and 200),

  -- The whole recipe as suggest-dinner returned it (steps, ingredients, ...).
  recipe jsonb not null default '{}'::jsonb
    check (pg_column_size(recipe) <= 20000),

  -- 1 to 5 stars. Empty until the dinner is rated.
  stars smallint
    check (stars between 1 and 5),

  -- Quick tags from the Rate screen, e.g. "Kids loved it", "Not again".
  tags text[] not null default '{}'
    check (cardinality(tags) <= 10),

  note text not null default ''
    check (char_length(note) <= 500),

  cooked_at timestamptz not null default now(),
  rated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.cooked_dinners is 'Dinners a household cooked, with their rating. Many rows per user.';

create index if not exists cooked_dinners_user_cooked_idx
  on public.cooked_dinners (user_id, cooked_at desc);

-- 2. Row-level security: your own dinners only.
alter table public.cooked_dinners enable row level security;

drop policy if exists "Users can view their own dinners" on public.cooked_dinners;
create policy "Users can view their own dinners"
  on public.cooked_dinners for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can add their own dinners" on public.cooked_dinners;
create policy "Users can add their own dinners"
  on public.cooked_dinners for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can rate their own dinners" on public.cooked_dinners;
create policy "Users can rate their own dinners"
  on public.cooked_dinners for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own dinners" on public.cooked_dinners;
create policy "Users can delete their own dinners"
  on public.cooked_dinners for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Logged-out visitors (the "anon" role) get no access at all.
grant select, insert, update, delete on public.cooked_dinners to authenticated;

-- 3. Keep updated_at current (set_updated_at() comes from the profiles migration).
drop trigger if exists cooked_dinners_set_updated_at on public.cooked_dinners;
create trigger cooked_dinners_set_updated_at
  before update on public.cooked_dinners
  for each row execute function public.set_updated_at();

-- 4. Check: this should list the table with row security on, and the 4 policies.
select 'cooked_dinners' as name, relrowsecurity::text as detail
from pg_class where oid = 'public.cooked_dinners'::regclass
union all
select policyname, cmd from pg_policies
where schemaname = 'public' and tablename = 'cooked_dinners';
