-- Dinner Decider: let the server save weekly plans
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Safe to run more than once.
--
-- Newer Supabase projects don't give the server key ("service_role") rights on new
-- tables automatically. The suggest-dinner function saves each weekly plan with
-- that key, so it needs them on meal_plans. The app's rights don't change.

grant select, insert, update, delete on public.meal_plans to service_role;
