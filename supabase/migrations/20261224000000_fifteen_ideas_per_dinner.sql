-- Dinner Decider: 15 dinner ideas per dinner (was 6)
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Safe to run more than once.
--
-- One "dinner" is now up to 3 photo scans and 15 dinner ideas ("Something else")
-- within 6 hours. After that, the next idea starts a new dinner, which counts again.
-- Premium's three-ideas-at-once counts as ONE of the 15 (one tap = one idea).
--
-- The answer now also says how many ideas are left for this dinner ("ideas_left"),
-- so the app can show "You have 5 more ideas for this dinner" from the 10th idea on.
-- Everything else (trial, weekly limit, daily cap, testers) is unchanged.

create or replace function public.use_dinner_allowance(p_user uuid, p_decision uuid, p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_max_scans constant int := 3;
  v_max_suggestions constant int := 15;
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
        where id = v_decision.id
        returning * into v_decision;
      return jsonb_build_object('ok', true, 'decision_id', v_decision.id,
        'ideas_left', v_max_suggestions - v_decision.suggestions);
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
  return jsonb_build_object('ok', true, 'decision_id', v_decision.id,
    'ideas_left', v_max_suggestions - v_decision.suggestions);
end;
$$;
