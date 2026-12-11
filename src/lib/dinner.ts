import { FunctionsHttpError } from '@supabase/supabase-js';

import type { Ingredient } from '@/lib/ingredients';
import { supabase } from '@/lib/supabase';

/** One dinner idea, as the `suggest-dinner` Edge Function returns it. */
export type Dinner = {
  name: string;
  shortName: string;
  minutes: number;
  serves: number;
  spice: 'Mild' | 'Medium' | 'Hot';
  why: string;
  toBuy: string;
  uses: string;
  steps: string[];
  /** Every ingredient in the dish (the server checked these against allergies). */
  ingredients: string[];
  /** A stock photo of a similar dish, or null if none was found. */
  photo?: DinnerPhoto | null;
};

/** A food photo from Pexels, with the credit Pexels asks us to show. */
export type DinnerPhoto = {
  url: string;
  alt: string;
  photographer: string;
  photographerUrl: string;
  pexelsUrl: string;
};

/**
 * Ask the `suggest-dinner` Edge Function for ONE dinner that fits the household.
 * Claude is called there, on the server, which also enforces allergies.
 * `skip` lists dishes already shown, so "Something else" gets a new idea.
 */
export async function suggestDinner(ingredients: Ingredient[], skip: string[] = []): Promise<Dinner> {
  const { data, error } = await supabase.functions.invoke<{ dinner: Dinner }>('suggest-dinner', {
    body: { ingredients: ingredients.map(({ name, qty }) => ({ name, qty })), skip },
  });

  if (error || !data?.dinner) {
    // The function sends a friendly message in its JSON body; show that if we can.
    if (error instanceof FunctionsHttpError) {
      const body = await error.context.json().catch(() => null);
      if (body?.error) throw new Error(body.error);
    }
    throw new Error('Could not pick a dinner right now. Please try again.');
  }
  return data.dinner;
}

/**
 * Open a past dinner's recipe to cook it again. The server checks the saved
 * recipe against today's allergies first, and refuses it with a clear message
 * if anything clashes. Claude is not asked, so this is not a new decision.
 */
export async function recookDinner(cookedDinnerId: string): Promise<Dinner> {
  const { data, error } = await supabase.functions.invoke<{ dinner: Dinner }>('suggest-dinner', {
    body: { recook: cookedDinnerId },
  });

  if (error || !data?.dinner) {
    if (error instanceof FunctionsHttpError) {
      const body = await error.context.json().catch(() => null);
      if (body?.error) throw new Error(body.error);
    }
    throw new Error('Could not open that recipe right now. Please try again.');
  }
  return data.dinner;
}

// The dinner the user chose to cook, shared with the Cooking and Rate screens.
let chosen: Dinner | null = null;

export function setChosenDinner(dinner: Dinner) {
  chosen = dinner;
}

export function getChosenDinner(): Dinner | null {
  return chosen;
}
