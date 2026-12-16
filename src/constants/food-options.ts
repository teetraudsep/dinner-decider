/**
 * Ready-made choices for the profile pickers. Anything else can be typed under "Other".
 * Keep the lists short: a parent should find their answer at a glance.
 */

/** Matches how suggest-dinner sizes portions (children under 10 eat about half). */
export const AGE_OPTIONS = [
  'Adult',
  'Teen (13–17)',
  'Child (10–12)',
  'Child (6–9)',
  'Child (3–5)',
  'Toddler (1–2)',
] as const;

export const LIKE_OPTIONS = [
  'Pasta',
  'Rice',
  'Potatoes',
  'Chicken',
  'Beef',
  'Pork',
  'Fish',
  'Meatballs',
  'Soup',
  'Pizza',
  'Pancakes',
  'Vegetables',
] as const;

export const DISLIKE_OPTIONS = [
  'Mushrooms',
  'Onion',
  'Tomatoes',
  'Peppers',
  'Spicy food',
  'Fish',
  'Seafood',
  'Cheese',
  'Olives',
  'Beans',
  'Pork',
  'Meat',
] as const;

/**
 * The most common food allergies. Each name is one the server's allergy check knows
 * (supabase/functions/suggest-dinner: ALLERGY_ALIASES), so it also blocks the foods
 * that contain it, e.g. "Dairy" blocks cheese and butter.
 */
export const ALLERGY_OPTIONS = [
  'Nuts',
  'Peanuts',
  'Dairy',
  'Lactose',
  'Eggs',
  'Gluten',
  'Fish',
  'Shellfish',
  'Soy',
  'Sesame',
  'Celery',
  'Mustard',
] as const;
