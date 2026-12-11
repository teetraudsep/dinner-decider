-- Dinner Decider: free trial and weekly dinner allowance
--
-- Where to run this: Supabase Dashboard → your project → SQL Editor → New query →
-- paste this whole file → Run. Run it once; running it a second time fails with
-- "already exists", which is harmless.
--
-- The rules (all enforced here, on the server; the app only displays them):
--   * 7-day free trial with everything unlocked. It starts with the user's first
--     dinner (their first photo scan), not at sign-up.
--   * After the trial: 1 free dinner per 7 days (rolling, counted from that dinner).
--   * Premium (a simple yes/no flag for now; payments come later): unlimited.
--   * One "dinner" = one decision: up to 3 photo scans and 6 dinner ideas
--     ("Something else") within 6 hours. After that, the next scan or idea starts
--     a new dinner, which counts again. So tries can't be used to get around the limit.
--   * Everyone, trial and Premium included, has a fair-use cap of 10 dinners a day,
--     which keeps Claude costs safe if something goes wrong.
--
-- Users can READ their own rows, but never write them: only the Edge Functions
-- (with the server-only service role) can count dinners or change Premium.

-- 1. One row per user: trial start and the Premium flag.
create table public.entitlements (
  user_id uuid primary key references auth.users (id) on delete cascade,
  trial_started_at timestamptz,
  is_premium boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.entitlements is
  'Free trial start and Premium flag. Written only by the server (service role).';

-- 2. One row per dinner decision, with how many scans and ideas it used.
create table public.dinner_decisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  scans smallint not null default 0 check (scans >= 0),
  suggestions smallint not null default 0 check (suggestions >= 0),
  created_at timestamptz not null default now()
);

create index dinner_decisions_user_created_idx
  on public.dinner_decisions (user_id, created_at desc);

comment on table public.dinner_decisions is
  'Each dinner a user asked for. Counts toward the free weekly limit. Written only by the server.';

-- 3. Row-level security: users may only read their own rows. No insert, update or
--    delete policies, so the app can never change them.
alter table public.entitlements enable row level security;
alter table public.dinner_decisions enable row level security;

create policy "Users can view their own entitlement"
  on public.entitlements for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can view their own dinner decisions"
  on public.dinner_decisions for select
  to authenticated
  using ((select auth.uid()) = user_id);

grant select on public.entitlements to authenticated;
grant select on public.dinner_decisions to authenticated;

create trigger entitlements_set_updated_at
  before update on public.entitlements
  for each row execute function public.set_updated_at();

-- 4. Where a user stands right now. Used by the functions below.
create function public.dinner_allowance_for(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_trial_days constant int := 7;
  v_free_per_week constant int := 1;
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

  if v_plan = 'free' then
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
    'free_left', v_left,           -- null when unlimited
    'next_free_at', v_next,        -- when the next free dinner unlocks, if none left
    'can_decide', v_plan <> 'free' or v_left > 0
  );
end;
$$;

-- 5. For the app: "where do I stand?" (only ever about the signed-in user).
create function public.my_dinner_allowance()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.dinner_allowance_for((select auth.uid()));
$$;

-- 6. For the Edge Functions only: use one scan or one dinner idea.
--    p_decision is the dinner the app is in the middle of (or null to start one).
--    p_kind is 'scan' (detect-ingredients) or 'suggestion' (suggest-dinner).
--    Returns { ok: true, decision_id } or { ok: false, reason, allowance }.
create function public.use_dinner_allowance(p_user uuid, p_decision uuid, p_kind text)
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

  select count(*) into v_today from public.dinner_decisions
    where user_id = p_user and created_at > now() - interval '24 hours';
  if v_today >= v_daily_cap then
    return jsonb_build_object('ok', false, 'reason', 'daily_cap', 'allowance', v_allowance);
  end if;

  insert into public.dinner_decisions (user_id, scans, suggestions)
    values (p_user, (p_kind = 'scan')::int, (p_kind = 'suggestion')::int)
    returning * into v_decision;
  return jsonb_build_object('ok', true, 'decision_id', v_decision.id);
end;
$$;

-- 7. For the Edge Functions only: give a try back when Claude failed, so a server
--    error never costs the user their free dinner.
create function public.refund_dinner_allowance(p_user uuid, p_decision uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.dinner_decisions
    set scans = greatest(scans - (p_kind = 'scan')::int, 0),
        suggestions = greatest(suggestions - (p_kind = 'suggestion')::int, 0)
    where id = p_decision and user_id = p_user;
  -- A dinner that never got anything doesn't count at all.
  delete from public.dinner_decisions
    where id = p_decision and user_id = p_user and scans = 0 and suggestions = 0;
end;
$$;

-- 8. Who may call what. Postgres lets everyone run new functions by default,
--    so take that away first.
revoke all on function public.dinner_allowance_for(uuid) from public, anon, authenticated;
revoke all on function public.use_dinner_allowance(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.refund_dinner_allowance(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.my_dinner_allowance() from public, anon;

grant execute on function public.dinner_allowance_for(uuid) to service_role;
grant execute on function public.use_dinner_allowance(uuid, uuid, text) to service_role;
grant execute on function public.refund_dinner_allowance(uuid, uuid, text) to service_role;
grant execute on function public.my_dinner_allowance() to authenticated;

-- To give someone Premium by hand while payments aren't built (for example yourself,
-- for testing), run this with their email:
--
--   insert into public.entitlements (user_id, is_premium)
--   select id, true from auth.users where email = 'someone@example.com'
--   on conflict (user_id) do update set is_premium = true;
