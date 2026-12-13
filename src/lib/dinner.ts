import { FunctionsFetchError } from '@supabase/supabase-js';

import { functionError, getDecision, setDecision } from '@/lib/allowance';
import type { Ingredient } from '@/lib/ingredients';
import { supabase } from '@/lib/supabase';

/** One dinner idea, as the `suggest-dinner` Edge Function returns it. */
export type Dinner = {
  name: string;
  shortName: string;
  minutes: number;
  serves: number;
  spice: 'Mild' | 'Medium' | 'Hot';
  /** e.g. "Italian". Missing on dinners made before it was added. */
  cuisine?: string;
  why: string;
  toBuy: string;
  uses: string;
  steps: string[];
  /** Every ingredient in the dish (the server checked these against allergies). */
  ingredients: string[];
  /** A stock photo of a similar dish, or null if none was found. */
  photo?: DinnerPhoto | null;
  /** The family's own photo, when cooking a past dinner again. Shown instead of `photo`. App only. */
  ownPhotoUrl?: string | null;
};

/** A stock food photo (Unsplash or Pexels), with the credit the site asks us to show. */
export type DinnerPhoto = {
  url: string;
  alt: string;
  photographer: string;
  /** The photographer's profile on the site. */
  photographerUrl: string;
  /** The site's page to link to. Missing on dinners saved before Unsplash. */
  sourceUrl?: string;
  /** Missing on dinners saved before Unsplash: those photos are from Pexels. */
  source?: 'Unsplash' | 'Pexels';
  /** Old Pexels dinners only (saved in plans and history before Unsplash). */
  pexelsUrl?: string;
};

/**
 * Ask the `suggest-dinner` Edge Function for ONE dinner that fits the household.
 * Claude is called there, on the server, which also enforces allergies.
 * `skip` lists dishes already shown, so "Something else" gets a new idea.
 * Throws a LimitReachedError when the user has no free dinners left.
 */
export async function suggestDinner(
  ingredients: Ingredient[],
  skip: string[] = [],
  /** Cooking time for tonight only (15/30/45/60). Leave out to use the Household setting. */
  minutes?: number,
  /** Main ingredient for tonight only, e.g. "chicken". Leave out for any. */
  protein?: string,
): Promise<Dinner> {
  const { data, error } = await supabase.functions.invoke<{ dinner: Dinner; decision?: string | null }>(
    'suggest-dinner',
    {
      body: {
        ingredients: ingredients.map(({ name, qty }) => ({ name, qty })),
        skip,
        decision: getDecision(),
        minutes,
        protein,
      },
    },
  );

  const fallback = 'Could not pick a dinner right now. Please try again.';
  if (error) throw await functionError(error, fallback);
  if (!data?.dinner) throw new Error(fallback);
  setDecision(data.decision);
  return data.dinner;
}

const RECOOK_TIMEOUT_MS = 20_000;

/**
 * Open a past dinner's recipe to cook it again. The server checks the saved
 * recipe against today's allergies first, and refuses it with a clear message
 * if anything clashes. Claude is not asked, so this is not a new decision.
 */
export async function recookDinner(cookedDinnerId: string): Promise<Dinner> {
  const { data, error } = await supabase.functions.invoke<{ dinner: Dinner }>('suggest-dinner', {
    body: { recook: cookedDinnerId },
    // Never leave the button stuck on "Opening…": give up after 20 seconds.
    timeout: RECOOK_TIMEOUT_MS,
  });

  const fallback = 'Could not open that recipe right now. Please try again.';
  if (error) {
    console.warn('recook failed', error);
    if (error instanceof FunctionsFetchError) {
      throw new Error('The recipe took too long to open. Check your internet connection and try again.');
    }
    throw await functionError(error, fallback);
  }
  if (!data?.dinner) throw new Error(fallback);
  return data.dinner;
}

/** Spice as chilli peppers: none, one or two. "Medium" alone read like difficulty. */
export function spiceText(spice: Dinner['spice']): string {
  return { Mild: 'Not spicy', Medium: '🌶️', Hot: '🌶️🌶️' }[spice] ?? spice;
}

/** What a screen reader says for the spice tag. */
export function spiceLabel(spice: Dinner['spice']): string {
  return { Mild: 'Not spicy', Medium: 'Medium spicy', Hot: 'Very spicy' }[spice] ?? spice;
}

// The dinner the user chose to cook, shared with the Cooking and Rate screens.
let chosen: Dinner | null = null;

export function setChosenDinner(dinner: Dinner) {
  chosen = dinner;
}

export function getChosenDinner(): Dinner | null {
  return chosen;
}
