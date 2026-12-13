import { FunctionsFetchError } from '@supabase/supabase-js';

import { clearDecision, functionError, getDecision } from '@/lib/allowance';
import type { Dinner } from '@/lib/dinner';
import type { Ingredient } from '@/lib/ingredients';
import { supabase } from '@/lib/supabase';

/** A Premium week plan: five dinners and one shopping list. Mirrors `meal_plans`. */
export type MealPlan = {
  id: string;
  created_at: string;
  dinners: Dinner[];
  shopping: string[];
  /** Shopping items already bought. */
  checked: string[];
};

/** The newest plan, or null if there is none yet. */
export async function getLatestPlan(): Promise<MealPlan | null> {
  const { data, error } = await supabase
    .from('meal_plans')
    .select('id, created_at, dinners, shopping, checked')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle<MealPlan>();
  if (error) throw error;
  return data;
}

// Planning five dinners takes Claude a while: wait up to 2.5 minutes.
const PLAN_TIMEOUT_MS = 150_000;

/** Ask the server (and Claude) to plan the week from these ingredients. Premium only. */
export async function planWeek(ingredients: Ingredient[]): Promise<MealPlan> {
  const { data, error } = await supabase.functions.invoke<{ plan: MealPlan }>('suggest-dinner', {
    body: { ingredients: ingredients.map(({ name, qty }) => ({ name, qty })), week: true, decision: getDecision() },
    timeout: PLAN_TIMEOUT_MS,
  });

  const fallback = 'Could not plan your week right now. Please try again.';
  if (error) {
    if (error instanceof FunctionsFetchError) {
      throw new Error('Planning took too long. Check your internet connection and try again.');
    }
    // Without Premium this is a LimitReachedError, so the app can show the Premium screen.
    throw await functionError(error, fallback);
  }
  if (!data?.plan) throw new Error(fallback);
  // The week is decided: the next scan starts a new dinner.
  clearDecision();
  return data.plan;
}

/** Save which shopping items are ticked off. */
export async function saveChecked(planId: string, checked: string[]): Promise<void> {
  const { error } = await supabase.from('meal_plans').update({ checked }).eq('id', planId);
  if (error) throw error;
}

/** "Mon", "Tue"… for each dinner, starting the day the plan was made. */
export function planDayLabel(plan: MealPlan, index: number): string {
  const date = new Date(plan.created_at);
  date.setDate(date.getDate() + index);
  return date.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
}
