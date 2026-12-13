-- Dinner Decider: Weekly planner (Premium)
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Run it once.
--
-- A meal plan is five dinners for the week plus one combined shopping list. The
-- suggest-dinner Edge Function makes it (only for Premium users) and saves it here
-- with the server-only key, after checking every dinner against the family's
-- allergies. The app can read its own plans and tick items off the shopping list,
-- but it can never write the dinners themselves.

create table public.meal_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Five dinners, in the same shape as a single suggestion.
  dinners jsonb not null check (jsonb_typeof(dinners) = 'array'),
  -- Everything to buy for the whole week, one item per entry.
  shopping text[] not null default '{}',
  -- Shopping items already bought (ticked off in the app).
  checked text[] not null default '{}',
  created_at timestamptz not null default now()
);

create index meal_plans_user_created_idx on public.meal_plans (user_id, created_at desc);

comment on table public.meal_plans is
  'Premium weekly plans: five dinners and a shopping list. Written by the server; the app may only update "checked".';

alter table public.meal_plans enable row level security;

create policy "Users can view their own meal plans"
  on public.meal_plans for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can tick their own shopping list"
  on public.meal_plans for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select on public.meal_plans to authenticated;
-- Only the "checked" column may be changed by the app.
grant update (checked) on public.meal_plans to authenticated;
