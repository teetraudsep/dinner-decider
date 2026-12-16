import { FunctionsFetchError } from '@supabase/supabase-js';

import { clearDecision, functionError, getDecision } from '@/lib/allowance';
import type { Dinner } from '@/lib/dinner';
import { toServer, type Ingredient } from '@/lib/ingredients';
import { clearLastList } from '@/lib/last-list';
import { supabase } from '@/lib/supabase';

/** A Premium plan: 3 to 7 dinners and one shopping list. Mirrors `meal_plans`. */
export type MealPlan = {
  id: string;
  created_at: string;
  dinners: Dinner[];
  shopping: string[];
  /** Shopping items already bought. */
  checked: string[];
  /** Nights already cooked (0 = the first night). */
  done: number[];
};

/** How many dinners a plan can have, and the default. */
export const PLAN_DAY_CHOICES = [3, 5, 7] as const;
let wantedDays = 5;

/** Remember how many dinners to plan, chosen on the planner before the photos. */
export function setWantedDays(days: number) {
  wantedDays = days;
}

export function getWantedDays() {
  return wantedDays;
}

/** The newest plan, or null if there is none yet. */
export async function getLatestPlan(): Promise<MealPlan | null> {
  const { data, error } = await supabase
    .from('meal_plans')
    .select('*') // every column, so it works before and after the "done" SQL
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle<MealPlan>();
  if (error) throw error;
  return data ? { ...data, done: data.done ?? [] } : null;
}

// Planning takes Claude a while: wait up to 2.5 minutes.
const PLAN_TIMEOUT_MS = 150_000;

async function callPlanner(body: object, fallback: string, timeoutText: string): Promise<MealPlan> {
  const { data, error } = await supabase.functions.invoke<{ plan: MealPlan }>('suggest-dinner', {
    body,
    timeout: PLAN_TIMEOUT_MS,
  });
  if (error) {
    if (error instanceof FunctionsFetchError) throw new Error(timeoutText);
    // Without Premium this is a LimitReachedError, so the app can show the Premium screen.
    throw await functionError(error, fallback);
  }
  if (!data?.plan) throw new Error(fallback);
  return { ...data.plan, done: data.plan.done ?? [] };
}

/** Ask the server (and Claude) to plan dinners from these ingredients. Premium only. */
export async function planWeek(ingredients: Ingredient[], days = wantedDays): Promise<MealPlan> {
  const plan = await callPlanner(
    { ingredients: ingredients.map(toServer), week: true, days, decision: getDecision() },
    'Could not plan your week right now. Please try again.',
    'Planning took too long. Check your internet connection and try again.',
  );
  // The week is decided: the next scan starts a new dinner.
  clearDecision();
  clearLastList();
  return plan;
}

/** Swap one night's dinner for something else. The shopping list is rebuilt too. */
export function swapPlanDay(planId: string, day: number): Promise<MealPlan> {
  return callPlanner(
    { swap: { plan: planId, day } },
    'Could not find another dinner right now. Please try again.',
    'That took too long. Check your internet connection and try again.',
  );
}

/** Save which shopping items are ticked off. */
export async function saveChecked(planId: string, checked: string[]): Promise<void> {
  const { error } = await supabase.from('meal_plans').update({ checked }).eq('id', planId);
  if (error) throw error;
}

/** Save which nights are done. */
export async function saveDone(planId: string, done: number[]): Promise<void> {
  const { error } = await supabase.from('meal_plans').update({ done }).eq('id', planId);
  if (error) throw error;
}

// The plan night being cooked right now, so finishing it marks that night done.
let cooking: { planId: string; day: number; dinner: Dinner } | null = null;

export function setCookingFromPlan(planId: string, day: number, dinner: Dinner) {
  cooking = { planId, day, dinner };
}

/** Called when a dinner is cooked: if it came from the plan, mark that night done. */
export async function finishPlanDay(dinner: Dinner): Promise<void> {
  if (!cooking || cooking.dinner !== dinner) return;
  const { planId, day } = cooking;
  cooking = null;
  const { data, error } = await supabase.from('meal_plans').select('*').eq('id', planId).maybeSingle<MealPlan>();
  if (error || !data) return;
  const done = data.done ?? [];
  if (!done.includes(day)) await saveDone(planId, [...done, day]);
}

/** "Mon", "Tue"… for each dinner, starting the day the plan was made. */
export function planDayLabel(plan: MealPlan, index: number): string {
  const date = new Date(plan.created_at);
  date.setDate(date.getDate() + index);
  return date.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
}
