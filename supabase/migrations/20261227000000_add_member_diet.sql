-- Dinner Decider: a diet for each family member (vegetarian, vegan, pescatarian, halal, kosher)
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Safe to run more than once.
--
-- '' means the person eats everything. When a person with a diet is eating,
-- suggest-dinner treats their diet like an allergy: every dinner follows it.
-- Row-level security on family_members already covers this column.

alter table public.family_members
  add column if not exists diet text not null default '';

alter table public.family_members
  drop constraint if exists family_members_diet_check;
alter table public.family_members
  add constraint family_members_diet_check check (diet in ('', 'vegetarian', 'vegan', 'pescatarian', 'halal', 'kosher'));

comment on column public.family_members.diet is
  'Hard constraint when this person is eating: '''' (everything), vegetarian, vegan, pescatarian, halal or kosher.';
