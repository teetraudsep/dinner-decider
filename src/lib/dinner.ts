import { FunctionsFetchError } from '@supabase/supabase-js';

import { functionError, getDecision, setDecision } from '@/lib/allowance';
import { toServer, type Ingredient } from '@/lib/ingredients';
import { supabase } from '@/lib/supabase';

/** One dinner idea, as the `suggest-dinner` Edge Function returns it. */
export type Dinner = {
  name: string;
  shortName: string;
  minutes: number;
  serves: number;
  spice: 'Mild' | 'Medium' | 'Hot';
  /** How easy it is to make. Missing on dinners made before it was added. */
  effort?: Effort;
  /** e.g. "Italian". Missing on dinners made before it was added. */
  cuisine?: string;
  why: string;
  toBuy: string;
  /** What to buy, one item per entry with its amount. Missing on older dinners. */
  buy?: string[];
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

/** How easy a dinner is to make: Easy, Medium or Hard ("Takes effort"). */
export type Effort = 'Easy' | 'Medium' | 'Hard';

/** "Today's preferences" from the Confirm screen. They apply to this dinner only. */
export type Today = {
  /** 15/30/45/60. */
  minutes?: number;
  /** Cuisines for today; an empty list means any cuisine. */
  cuisines?: string[];
  /** 0 = comfort food … 4 = very adventurous. */
  adventure?: number;
  /** Ids of the family members eating today. Missing = use their "eating tonight" switches. */
  eating?: string[];
  /** Extra people tonight, on top of the family (adult portions). */
  guests?: number;
  /** The hardest dinner allowed today: "Easy" = easy only, "Medium" = easy or medium. Missing = any. */
  effort?: 'Easy' | 'Medium';
  /** Grocery store mode (Premium): nothing at home, everything goes on the shopping list. */
  shop?: boolean;
};

/**
 * Ask the `suggest-dinner` Edge Function for dinner ideas that fit the household:
 * one for free users, up to three to pick from for Premium.
 * Claude is called there, on the server, which also enforces allergies.
 * `skip` lists dishes already shown, so "Something else" gets new ideas.
 * `shownCuisines` lists their cuisines, so the server can pick a different one next.
 * Throws a LimitReachedError when the user has no free dinners left.
 * `ideasLeft` is how many more ideas this dinner has (free and trial users only).
 * With `today.shop` (grocery store mode, Premium) no ingredients are needed.
 */
export async function suggestDinner(
  ingredients: Ingredient[],
  skip: string[] = [],
  today: Today = {},
  shownCuisines: string[] = [],
): Promise<{ dinners: Dinner[]; ideasLeft: number | null }> {
  const { data, error } = await supabase.functions.invoke<{
    dinner: Dinner;
    dinners?: Dinner[];
    decision?: string | null;
    ideasLeft?: number | null;
  }>('suggest-dinner', {
    body: {
      ingredients: ingredients.map(toServer),
      skip,
      shownCuisines,
      decision: getDecision(),
      ...today,
    },
  });

  const fallback = 'Could not pick a dinner right now. Please try again.';
  if (error) throw await functionError(error, fallback);
  if (!data?.dinner) throw new Error(fallback);
  setDecision(data.decision);
  return {
    dinners: data.dinners?.length ? data.dinners : [data.dinner],
    ideasLeft: typeof data.ideasLeft === 'number' ? data.ideasLeft : null,
  };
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

/** How easy it is to make, as a short tag. Empty for old dinners that don't have it. */
export function effortText(effort: Dinner['effort']): string {
  if (!effort) return '';
  return { Easy: 'Easy', Medium: 'Medium effort', Hard: 'Takes effort' }[effort] ?? '';
}

/** What a screen reader says for the effort tag. */
export function effortLabel(effort: Dinner['effort']): string {
  if (!effort) return '';
  return { Easy: 'Easy to make', Medium: 'Medium effort to make', Hard: 'Takes effort to make' }[effort] ?? '';
}

// The dinner the user chose to cook, shared with the Cooking and Rate screens.
let chosen: Dinner | null = null;

export function setChosenDinner(dinner: Dinner) {
  chosen = dinner;
}

export function getChosenDinner(): Dinner | null {
  return chosen;
}
