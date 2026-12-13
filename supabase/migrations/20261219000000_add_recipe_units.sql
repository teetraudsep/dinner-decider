-- Dinner Decider: recipe measurements (metric or US) on the household profile
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Safe to run more than once.
--
-- Everyone starts on metric (grams, ml, °C). "us" means cups, ounces, pounds, °F.
-- Row-level security on profiles already covers this new column: each user can
-- only read and change their own row.

alter table public.profiles
  add column if not exists units text not null default 'metric';

alter table public.profiles
  drop constraint if exists profiles_units_check;

alter table public.profiles
  add constraint profiles_units_check check (units in ('metric', 'us'));

comment on column public.profiles.units is
  'Recipe measurements: metric (g, ml, °C) or us (cups, oz, lb, °F).';
