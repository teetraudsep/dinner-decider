-- Dinner Decider: favourite dinners (Premium)
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Safe to run more than once.
--
-- Adds a heart ("favourite") to past dinners. Only Premium users can turn it on:
-- the database itself refuses it for everyone else, so the app can't get around it.
-- Turning a heart OFF is always allowed.

alter table public.cooked_dinners
  add column if not exists favorite boolean not null default false;

create or replace function public.favorites_need_premium()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- On insert there is no old row, so old.favorite is null.
  if new.favorite
     and coalesce(old.favorite, false) = false
     and (select auth.uid()) is not null  -- the server key (no user) is never blocked
     and not exists (
       select 1 from public.entitlements e
       where e.user_id = new.user_id and e.is_premium
     )
  then
    raise exception 'Favourites are part of Premium.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists cooked_dinners_favorite_premium on public.cooked_dinners;
create trigger cooked_dinners_favorite_premium
  before insert or update of favorite on public.cooked_dinners
  for each row execute function public.favorites_need_premium();
