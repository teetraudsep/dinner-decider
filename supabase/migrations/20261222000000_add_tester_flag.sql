-- Dinner Decider: tester flag (no daily fair-use cap while testing)
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Safe to run more than once.
--
-- Everyone has a fair-use cap of 10 dinners a day. Testers get 100 a day instead,
-- which in practice means no cap, but still stops a runaway bug from running up
-- Claude costs. Only the server can set the flag: users can read their own
-- entitlement row but never change it.
--
-- No Edge Function redeploy is needed: the functions ask the database.

-- 1. The flag.
alter table public.entitlements
  add column if not exists is_tester boolean not null default false;

comment on column public.entitlements.is_tester is
  'Testers get a daily cap of 100 dinners instead of 10. Set by hand in the SQL Editor.';

-- 2. The same check as before, with the tester cap.
create or replace function public.use_dinner_allowance(p_user uuid, p_decision uuid, p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_max_scans constant int := 3;
  v_max_suggestions constant int := 6;
  v_decision_hours constant int := 6;
  v_daily_cap constant int := 10;
  v_tester_cap constant int := 100;
  v_cap int;
  v_decision public.dinner_decisions;
  v_allowance jsonb;
  v_today int;
begin
  if p_user is null or p_kind not in ('scan', 'suggestion') then
    raise exception 'use_dinner_allowance: bad arguments';
  end if;

  -- Lock this user's row so two requests at the same moment can't both slip through.
  insert into public.entitlements (user_id) values (p_user) on conflict (user_id) do nothing;
  perform 1 from public.entitlements where user_id = p_user for update;

  -- Still inside the same dinner, with tries left? Then it doesn't count again.
  if p_decision is not null then
    select * into v_decision from public.dinner_decisions
      where id = p_decision
        and user_id = p_user
        and created_at > now() - make_interval(hours => v_decision_hours);
    if found and (
      (p_kind = 'scan' and v_decision.scans < v_max_scans) or
      (p_kind = 'suggestion' and v_decision.suggestions < v_max_suggestions)
    ) then
      update public.dinner_decisions
        set scans = scans + (p_kind = 'scan')::int,
            suggestions = suggestions + (p_kind = 'suggestion')::int
        where id = v_decision.id;
      return jsonb_build_object('ok', true, 'decision_id', v_decision.id);
    end if;
  end if;

  -- A new dinner. The very first one starts the free trial.
  update public.entitlements
    set trial_started_at = now()
    where user_id = p_user and trial_started_at is null and not is_premium;

  v_allowance := public.dinner_allowance_for(p_user);
  if not (v_allowance ->> 'can_decide')::boolean then
    return jsonb_build_object('ok', false, 'reason', 'limit', 'allowance', v_allowance);
  end if;

  -- Testers (is_tester) get a much higher cap, so testing doesn't hit the wall.
  -- It stays as a safety net in case the app ever loops by mistake.
  select case when is_tester then v_tester_cap else v_daily_cap end into v_cap
    from public.entitlements where user_id = p_user;

  select count(*) into v_today from public.dinner_decisions
    where user_id = p_user and created_at > now() - interval '24 hours';
  if v_today >= coalesce(v_cap, v_daily_cap) then
    return jsonb_build_object('ok', false, 'reason', 'daily_cap', 'allowance', v_allowance);
  end if;

  insert into public.dinner_decisions (user_id, scans, suggestions)
    values (p_user, (p_kind = 'scan')::int, (p_kind = 'suggestion')::int)
    returning * into v_decision;
  return jsonb_build_object('ok', true, 'decision_id', v_decision.id);
end;
$$;

-- 3. Make an account a tester (put their email in, then run these lines too).
--    Premium stays on if they had it.
--
--   insert into public.entitlements (user_id, is_tester)
--   select id, true from auth.users where email = 'someone@example.com'
--   on conflict (user_id) do update set is_tester = true;
--
-- To take it away again:
--   update public.entitlements set is_tester = false
--   where user_id = (select id from auth.users where email = 'someone@example.com');

-- 4. Check: lists every tester.
select u.email, e.is_premium, e.is_tester
from public.entitlements e join auth.users u on u.id = e.user_id
where e.is_tester;
