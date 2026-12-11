-- Dinner Decider: family members
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Safe to run more than once.
--
-- One row per person in the household. Each signed-in user can only see, add,
-- change and delete their own family members.

-- 1. The table.
create table if not exists public.family_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,

  name text not null
    check (char_length(trim(name)) between 1 and 40),

  -- Free text, e.g. "Adult" or "Child, 9".
  age text not null default ''
    check (char_length(age) <= 40),

  likes text[] not null default '{}'
    check (cardinality(likes) <= 20),

  -- Foods this person won't eat (a preference, not an allergy).
  dislikes text[] not null default '{}'
    check (cardinality(dislikes) <= 20),

  -- HARD CONSTRAINT: a suggested dinner must never contain any of these.
  allergies text[] not null default '{}'
    check (cardinality(allergies) <= 20),

  -- Is this person eating with the family tonight?
  eating_tonight boolean not null default true,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.family_members is 'People in a household, many rows per user.';
comment on column public.family_members.allergies is
  'Hard constraint: a suggested dinner must never contain these.';

create index if not exists family_members_user_id_idx on public.family_members (user_id);

-- 2. Row-level security: your own family members only.
alter table public.family_members enable row level security;

drop policy if exists "Users can view their own family members" on public.family_members;
create policy "Users can view their own family members"
  on public.family_members for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can add their own family members" on public.family_members;
create policy "Users can add their own family members"
  on public.family_members for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own family members" on public.family_members;
create policy "Users can update their own family members"
  on public.family_members for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own family members" on public.family_members;
create policy "Users can delete their own family members"
  on public.family_members for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Logged-out visitors (the "anon" role) get no access at all.
grant select, insert, update, delete on public.family_members to authenticated;

-- 3. Keep updated_at current (set_updated_at() comes from the profiles migration).
drop trigger if exists family_members_set_updated_at on public.family_members;
create trigger family_members_set_updated_at
  before update on public.family_members
  for each row execute function public.set_updated_at();

-- 4. Check: this should list the table with row security on, and the 4 policies.
select 'family_members' as name, relrowsecurity::text as detail
from pg_class where oid = 'public.family_members'::regclass
union all
select policyname, cmd from pg_policies
where schemaname = 'public' and tablename = 'family_members';
