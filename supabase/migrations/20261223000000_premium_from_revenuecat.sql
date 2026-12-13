-- Dinner Decider: Premium from RevenueCat (App Store subscriptions)
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Safe to run more than once.
--
-- The revenuecat-webhook Edge Function switches entitlements.is_premium on when
-- someone subscribes and off when the subscription ends. These columns record
-- where Premium came from, so Premium given by hand (yours, testers, friends)
-- is never switched off by a webhook.

alter table public.entitlements
  add column if not exists premium_source text
    check (premium_source in ('manual', 'revenuecat')),
  add column if not exists premium_until timestamptz;

comment on column public.entitlements.premium_source is
  'manual = given by hand in the SQL Editor (never touched by the webhook); revenuecat = a subscription.';
comment on column public.entitlements.premium_until is
  'When the current subscription period ends (from RevenueCat). Null for manual Premium.';

-- Everyone who has Premium today got it by hand.
update public.entitlements
  set premium_source = 'manual'
  where is_premium and premium_source is null;

-- The webhook writes with the server key; make sure it may.
grant select, insert, update on public.entitlements to service_role;

-- Check: lists everyone with Premium and where it came from.
select u.email, e.is_premium, e.premium_source, e.premium_until
from public.entitlements e join auth.users u on u.id = e.user_id
where e.is_premium;

-- To give Premium by hand from now on (so the webhook leaves it alone):
--   insert into public.entitlements (user_id, is_premium, premium_source)
--   select id, true, 'manual' from auth.users where email = 'someone@example.com'
--   on conflict (user_id) do update set is_premium = true, premium_source = 'manual';
