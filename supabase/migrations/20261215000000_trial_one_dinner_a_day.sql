-- Dinner Decider: the free trial gives 1 dinner a day (not unlimited)
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Run it AFTER 20261214000000_create_dinner_allowance.sql.
-- It is safe to run more than once.
--
-- Changes the trial rule: during the 7-day trial a family gets 1 dinner a day
-- (about 7 in all), instead of up to 10 a day. A dinner still covers up to 3 photo
-- scans and 6 "Something else" ideas within 6 hours. After the trial: 1 free dinner
-- a week, as before. Premium stays unlimited (fair-use cap of 10 a day).
--
-- No Edge Function redeploy is needed: the functions ask the database.

create or replace function public.dinner_allowance_for(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_trial_days constant int := 7;
  v_free_per_week constant int := 1;
  v_trial_per_day constant int := 1;
  v_trial_gap constant interval := interval '20 hours';
  v_ent public.entitlements;
  v_trial_ends timestamptz;
  v_since timestamptz;
  v_used int;
  v_oldest timestamptz;
  v_plan text;
  v_left int;
  v_next timestamptz;
begin
  select * into v_ent from public.entitlements where user_id = p_user;
  v_trial_ends := v_ent.trial_started_at + make_interval(days => v_trial_days);

  if coalesce(v_ent.is_premium, false) then
    v_plan := 'premium';
  elsif v_ent.trial_started_at is null then
    v_plan := 'trial_not_started';
  elsif now() < v_trial_ends then
    v_plan := 'trial';
  else
    v_plan := 'free';
  end if;

  if v_plan = 'trial' then
    -- 1 dinner a day. "A day" is 20 hours, so a family that cooks a bit earlier
    -- tomorrow than today isn't kept waiting (and no time zones are needed).
    select count(*), min(created_at) into v_used, v_oldest
      from public.dinner_decisions
      where user_id = p_user and created_at > now() - v_trial_gap;
    v_left := greatest(v_trial_per_day - v_used, 0);
    if v_left = 0 then
      v_next := v_oldest + v_trial_gap;
    end if;
  elsif v_plan = 'free' then
    -- Dinners from the trial don't count against the free week.
    v_since := greatest(now() - interval '7 days', v_trial_ends);
    select count(*), min(created_at) into v_used, v_oldest
      from public.dinner_decisions
      where user_id = p_user and created_at >= v_since;
    v_left := greatest(v_free_per_week - v_used, 0);
    if v_left = 0 then
      v_next := v_oldest + interval '7 days';
    end if;
  end if;

  return jsonb_build_object(
    'plan', v_plan,
    'trial_days', v_trial_days,
    'trial_ends_at', v_trial_ends,
    'free_per_week', v_free_per_week,
    'trial_per_day', v_trial_per_day,
    'free_left', v_left,           -- dinners left today (trial) or this week (free); null for Premium
    'next_free_at', v_next,        -- when the next free dinner unlocks, if none left
    'can_decide', v_left is null or v_left > 0
  );
end;
$$;
