-- Dinner Decider: weekly planner, part 2 (choose days, swap a dinner, mark done)
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Safe to run more than once.

-- The food from the fridge photos, so one night can be swapped later.
alter table public.meal_plans add column if not exists pantry jsonb not null default '[]';
-- Which nights are done (0 = the first night).
alter table public.meal_plans add column if not exists done smallint[] not null default '{}';
-- The dinner decision the plan counted as, so swaps don't each count as a new one.
alter table public.meal_plans add column if not exists decision_id uuid;

-- The app may tick shopping items and mark nights done, nothing else.
grant update (checked, done) on public.meal_plans to authenticated;
