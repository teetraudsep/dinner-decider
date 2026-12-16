import { FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';

/**
 * The free trial and weekly limit, as the server sees it.
 *
 * The server (database + Edge Functions) decides and enforces everything. The app
 * only shows it, so changing this file can never unlock more dinners.
 */
export type Allowance = {
  /** trial_not_started: the free trial (14 days) begins with the first dinner. */
  plan: 'trial_not_started' | 'trial' | 'free' | 'premium';
  trial_days: number;
  trial_ends_at: string | null;
  free_per_week: number;
  /** Dinners a day during the trial. */
  trial_per_day: number;
  /** Dinners left today (trial) or this week (free); null for Premium. */
  free_left: number | null;
  /** When the next free dinner unlocks, if none are left. */
  next_free_at: string | null;
  can_decide: boolean;
};

/** Where the signed-in user stands right now. Null if it can't be loaded. */
export async function getAllowance(): Promise<Allowance | null> {
  const { data, error } = await supabase.rpc('my_dinner_allowance');
  if (error) {
    console.warn('Could not load the dinner allowance', error.message);
    return null;
  }
  return data as Allowance;
}

/** Thrown when the server says the user has no dinners left. */
export class LimitReachedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LimitReachedError';
  }
}

/**
 * Turn an Edge Function error into a friendly Error (or a LimitReachedError).
 * The functions send `{ error: "..." }` in their JSON body, plus `limit` when it's the limit.
 */
export async function functionError(error: unknown, fallback: string): Promise<Error> {
  if (error instanceof FunctionsHttpError) {
    const body = await error.context.json().catch(() => null);
    // 'daily_cap' (a fair-use cap) is shown as a normal message, not the Premium screen.
    // 'premium': a Premium-only feature (the weekly planner) was asked for without Premium.
    if (body?.limit === 'limit' || body?.limit === 'premium') return new LimitReachedError(body.error ?? fallback);
    if (body?.error) return new Error(body.error);
  }
  return new Error(fallback);
}

// The dinner the user is in the middle of. The server hands it out on the first
// scan, and the app sends it back so re-scans and "Something else" don't count as
// new dinners. Cleared once they pick a dinner to cook.
let decision: string | null = null;

export function getDecision() {
  return decision;
}

export function setDecision(id: string | null | undefined) {
  if (id) decision = id;
}

export function clearDecision() {
  decision = null;
}

/** "Thursday", or "tomorrow" / "today". */
export function dayName(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const days = Math.round(
    (new Date(date.toDateString()).getTime() - new Date(now.toDateString()).getTime()) / 86_400_000,
  );
  if (days <= 0) return 'later today';
  if (days === 1) return 'tomorrow';
  return `on ${date.toLocaleDateString('en-US', { weekday: 'long' })}`;
}

/** Whole days left in the trial, at least 1 while it is running. */
export function trialDaysLeft(a: Allowance, now = new Date()): number {
  if (!a.trial_ends_at) return a.trial_days;
  return Math.max(1, Math.ceil((new Date(a.trial_ends_at).getTime() - now.getTime()) / 86_400_000));
}

/** One short line for the Home screen. */
export function allowanceLine(a: Allowance | null): string {
  if (!a) return '';
  switch (a.plan) {
    case 'premium':
      return 'Premium · unlimited dinners';
    case 'trial_not_started':
      return `${a.trial_days}-day free trial, 1 dinner a day. Starts with your first dinner.`;
    case 'trial': {
      const left = trialDaysLeft(a);
      const days = `${left} ${left === 1 ? 'day' : 'days'} left`;
      if (a.can_decide) return `Free trial · ${days} · today's dinner is ready`;
      return a.next_free_at ? `Free trial · ${days} · next dinner ${dayName(a.next_free_at)}` : `Free trial · ${days}`;
    }
    case 'free':
      if (a.can_decide) return `${a.free_left} free ${a.free_left === 1 ? 'dinner' : 'dinners'} this week`;
      return a.next_free_at ? `Next free dinner ${dayName(a.next_free_at)}` : 'No free dinners left this week';
  }
}
