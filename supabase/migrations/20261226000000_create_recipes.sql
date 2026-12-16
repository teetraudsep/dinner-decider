-- Dinner Decider: Teet's own recipe collection
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Safe to run more than once.
--
-- Recipes added here are suggested to every user, mixed in with the AI's ideas.
-- The app never shows which dinners come from this table: they look exactly the same.
--
-- How to add a recipe (no SQL needed):
--   Supabase Dashboard → Table Editor → recipes → Insert → Insert row.
--   Fill in:
--     name         Full dish name, e.g. "Creamy chicken and mushroom pasta"
--     cuisine      e.g. Italian, Estonian, Thai (one or two words)
--     minutes      Total time from start to table
--     effort       Easy, Medium or Hard
--     spice        Mild, Medium or Hot
--     serves       How many people your amounts are for (the app scales them)
--     ingredients  One ingredient per line, with its amount, e.g. "Chicken thighs (600 g)"
--     steps        One step per line, short and plain
--   Leave id, published and created_at as they are. To hide a recipe without deleting
--   it, set published to false.
--
-- Who can see it: only the suggest-dinner function (the server key). Row-level
-- security is on with no policies, so the app and its users can't read the
-- collection directly. You see it in the Dashboard because you are the owner.

create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  cuisine text not null default '',
  minutes integer not null default 30 check (minutes between 5 and 300),
  effort text not null default 'Easy' check (effort in ('Easy', 'Medium', 'Hard')),
  spice text not null default 'Mild' check (spice in ('Mild', 'Medium', 'Hot')),
  serves integer not null default 4 check (serves between 1 and 20),
  ingredients text not null default '',
  steps text not null default '',
  published boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.recipes enable row level security;

-- The app never reads this table; only the server does.
revoke all on public.recipes from anon, authenticated;
grant select on public.recipes to service_role;

-- Example (optional). Remove the two dashes at the start of each line below to add it.
-- insert into public.recipes (name, cuisine, minutes, effort, spice, serves, ingredients, steps)
-- values (
--   'Creamy chicken and mushroom pasta', 'Italian', 30, 'Easy', 'Mild', 4,
--   E'Pasta (400 g)\nChicken breast (500 g)\nMushrooms (250 g)\nCooking cream (200 ml)\nGarlic (2 cloves)\nParmesan (40 g)',
--   E'Boil the pasta in salted water.\nFry the chicken pieces in oil until golden, about 6 minutes.\nAdd sliced mushrooms and garlic and fry 4 minutes.\nPour in the cream, simmer 3 minutes, season with salt and pepper.\nToss with the pasta and top with parmesan.'
-- );
