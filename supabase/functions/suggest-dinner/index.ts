// Supabase Edge Function: suggest-dinner
//
// The app sends the ingredients the user confirmed. This function checks who is
// asking, loads their household profile, family members and recent dinner ratings, asks Claude for ONE dinner, and returns it.
//
// Allergies are a hard rule. They are enforced here, on the server, three times:
//   1. ingredients that match an allergy are removed before Claude sees the list,
//   2. Claude is told the allergies (and the words the check rejects) are forbidden,
//      for the shopping list too,
//   3. every word of Claude's answer is checked against the allergies (and common
//      foods that contain them). If anything matches, Claude is asked again (up to
//      3 tries); if all fail, the app gets an error instead of an unsafe dinner.
//
// The Anthropic API key lives ONLY here, as the Supabase secret ANTHROPIC_API_KEY.
//
// Each dinner idea counts toward the user's dinner allowance (free trial, then 1 free
// dinner a week). The app sends the dinner it is in the middle of as "decision", so
// "Something else" doesn't count as a new dinner (up to 15 ideas per dinner).
//
// Cuisine variety: when several favourite cuisines are saved (and no single cuisine is
// picked for tonight), the server picks the cuisine for each idea itself, favouring
// ones they haven't cooked or been shown lately. Premium's three ideas get three
// different cuisines. Several cuisines picked for tonight are shared out the same way.
//
// Grocery store mode (Premium only): the app sends { shop: true } and no ingredients.
// Claude assumes nothing at home but salt, pepper, oil and water, and puts everything
// else on the shopping list ("buy"). Same allergy checks, same Today's preferences.
//
// Weekly planner (Premium only): the app sends { ingredients, week: true, days } and
// gets 3 to 7 dinners plus one combined shopping list, each checked against the
// allergies the same way. { swap: { plan, day } } replaces one night's dinner.
// Plans are saved in the meal_plans table.
//
// Dinner photo: after the dinner passes the allergy check, a matching food photo is
// looked up on a free stock-photo site: Unsplash (secret UNSPLASH_ACCESS_KEY) first,
// then Pexels (secret PEXELS_API_KEY) if that key exists. Either key is enough. If
// neither is set or nothing is found, the dinner simply comes back without a photo.
// Week-plan dinners get photos the same way.
//
// Teet's recipe collection: recipes Teet adds to the "recipes" table are offered to
// Claude as options for tonight (only ones that pass the allergy check and fit the
// time, effort, spice and tonight's cuisine). If one fits, Claude writes it out for
// this family (scaled, in their units) and it goes through the same allergy check as
// any dinner. The app gets no sign of where a dinner came from: it looks the same.

import Anthropic from 'npm:@anthropic-ai/sdk@^1.20.0';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const MAX_INGREDIENTS = 80;
const MAX_SKIPPED = 10;
const MAX_PAST = 30;

const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
const anthropic = apiKey ? new Anthropic({ apiKey }) : null;

// Which Claude model picks the dinner. Haiku is about 20 times cheaper than
// Sonnet. To try another model without changing code, add the Supabase secret
// SUGGEST_MODEL (for example claude-sonnet-5-5 or claude-opus-5-5); delete the
// secret to go back. The allergy checks below run the same whatever the model.
const MODEL = Deno.env.get('SUGGEST_MODEL')?.trim() || 'claude-haiku-5-5';
// Haiku has no server-side fallback, so only send that option to other models.
const FALLBACK = MODEL.startsWith('claude-haiku')
  ? {}
  : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const };
const unsplashKey = Deno.env.get('UNSPLASH_ACCESS_KEY')?.trim();
const pexelsKey = Deno.env.get('PEXELS_API_KEY')?.trim();
/** Unsplash asks for these on every link back to it. */
const UTM = 'utm_source=dinner_decider&utm_medium=referral';

// ---------- Household profile ----------

type Profile = {
  household_size: number;
  picky_eaters: string;
  allergies: string[];
  weeknight_minutes: number;
  spice_level: 'mild' | 'medium' | 'hot';
  favorite_cuisines: string[];
  adventurousness: number;
  /** Recipe measurements. Missing on databases that haven't run the units SQL yet. */
  units?: 'metric' | 'us';
  /** Set from "Today's preferences" for this request only, never saved. */
  cuisines_today?: string[];
  /** The server picked cuisines_today from their favourites for variety (not picked by them). */
  cuisine_for_variety?: boolean;
  guests?: number;
  /** "How easy should it be today?": the hardest dinner allowed. Missing = any. */
  effort_today?: 'Easy' | 'Medium';
  /** Tonight's diet, as strict as an allergy: from a vegan/vegetarian person eating, or the Vegan/Vegetarian chip. */
  diets_tonight?: { diet: Diet; who: string[] }[];
};

const DEFAULT_PROFILE: Profile = {
  household_size: 2,
  picky_eaters: '',
  allergies: [],
  weeknight_minutes: 30,
  spice_level: 'mild',
  favorite_cuisines: [],
  adventurousness: 1,
};

const UNITS: Record<string, string> = {
  metric: 'metric: grams, kilograms, ml, litres, °C (in ingredients, shopping list and steps)',
  us: 'US: cups, tablespoons, teaspoons, ounces, pounds, °F (in ingredients, shopping list and steps)',
};

/**
 * Food styles that sit in the cuisine list but are not cuisines. They are kept apart
 * so "Healthy" + "Italian" means a healthy Italian dinner (not Italian OR "Healthy").
 */
const FOOD_STYLES: Record<string, string> = {
  // Dish types: a whole dinner as one soup or one salad (see rule 9). They combine with the cuisine (Thai + Soup).
  soup: 'Soup: a hearty main-course soup that is a full dinner on its own (see rule 9), never a thin starter soup',
  salad: 'Salad: a filling main-course salad that is a full dinner on its own (see rule 9), never a side salad',
  healthy: 'Healthy: plenty of vegetables, lean protein, whole grains where it fits; light on cream, butter, sugar and deep frying',
  'high protein': 'High protein: built around a generous protein (meat, fish, eggs, beans, lentils, tofu or cottage cheese), at least about 30 g protein per adult portion',
  vegetarian: 'Vegetarian: no meat or fish',
  vegan: 'Vegan: only plant foods, no meat, fish, dairy, eggs or honey',
  'low carb': 'Low carb: no rice, pasta, potatoes or bread as the base; build it on protein and vegetables, about 20 to 30 g carbs per adult portion',
  keto: 'Keto: very low carb (under about 10 g carbs per adult portion), protein with plenty of fat and low-carb vegetables; no rice, pasta, potatoes, bread, beans or sugar',
};
const styleKey = (c: string) => c.trim().toLowerCase().replace(/-/g, ' ');
const isStyle = (c: string) => styleKey(c) in FOOD_STYLES;
const styleLines = (list: string[]) => list.map((c) => FOOD_STYLES[styleKey(c)]).join('; ');

/** Holidays can be favourites too, but are never picked for variety (no Christmas in July). */
const HOLIDAYS = ['christmas', 'new year', 'easter', 'midsummer'];
const isHoliday = (c: string) => HOLIDAYS.includes(styleKey(c));

/**
 * Cuisine variety: one cuisine for each idea, or [] to leave the cuisine to Claude.
 * - One cuisine picked for tonight: [] (it is already a MUST for every idea).
 * - Several picked for tonight: shared out over the ideas (each still a MUST).
 * - None picked, 2+ favourite cuisines: picked from the favourites.
 * `recent` lists cuisines shown or cooked lately, newest first: the ones not seen
 * lately come first (random among themselves), so dinners don't keep repeating.
 */
function pickCuisines(profile: Profile, recent: string[], count: number): string[] {
  const today = (profile.cuisines_today ?? []).filter((c) => !isStyle(c));
  if (today.length === 1) return [];
  const pool = today.length ? today : profile.favorite_cuisines.filter((c) => !isStyle(c) && !isHoliday(c));
  if (pool.length < 2) return [];
  const keys = recent.map(styleKey);
  const lastSeen = (c: string) => {
    const i = keys.indexOf(styleKey(c));
    return i === -1 ? keys.length : i; // bigger = longer ago (never = biggest)
  };
  const order = pool
    .map((c) => ({ c, seen: lastSeen(c), n: Math.random() }))
    .sort((a, b) => b.seen - a.seen || a.n - b.n)
    .map((x) => x.c);
  return Array.from({ length: count }, (_, i) => order[i % order.length]);
}

/** The profile for one idea: its cuisine in place of tonight's cuisines (food styles kept). */
function withCuisine(profile: Profile, cuisine: string | undefined): Profile {
  if (!cuisine) return profile;
  const picked = (profile.cuisines_today ?? []).filter((c) => !isStyle(c)).length > 0;
  const styles = (profile.cuisines_today ?? []).filter(isStyle);
  return { ...profile, cuisines_today: [cuisine, ...styles], cuisine_for_variety: !picked };
}

const ADVENTURE = [
  'comfort food only: familiar, classic dishes',
  'mostly comfort food, with small twists',
  'a balance of familiar and new',
  'happy to try new dishes',
  'very adventurous: bold, unfamiliar dishes welcome',
];

type Member = {
  id: string;
  name: string;
  age: string;
  likes: string[];
  dislikes: string[];
  allergies: string[];
  eating_tonight: boolean;
  /** '' (eats everything), 'vegetarian' or 'vegan'. Missing before the diet SQL is run. */
  diet?: string;
};

type PastDinner = { name: string; stars: number | null; tags: string[]; note: string; cooked_at: string };

// ---------- Allergy check ----------

/** Meat words, for diets (not allergies). Pork is its own group for halal and kosher. */
const PORK = [
  'pork', 'bacon', 'ham', 'salami', 'chorizo', 'pepperoni', 'prosciutto', 'pancetta', 'lard', 'gelatin',
  'gelatine', 'pulled pork', 'spare ribs',
];
const MEAT_GROUPS: Record<string, string[]> = {
  pork: PORK,
  meat: [
    ...PORK, 'meat', 'chicken', 'beef', 'lamb', 'mutton', 'veal', 'turkey', 'duck', 'goose', 'venison',
    'sausage', 'minced meat', 'meatball', 'steak', 'ribs', 'brisket', 'hot dog', 'frankfurter', 'liver', 'suet',
  ],
};

/** Foods that contain each common allergen. Matching is by whole word (plurals too). */
const ALLERGEN_FOODS: Record<string, string[]> = {
  nuts: [
    'nut', 'tree nut', 'almond', 'walnut', 'cashew', 'pecan', 'hazelnut', 'pistachio',
    'macadamia', 'brazil nut', 'pine nut', 'praline', 'marzipan', 'pesto', 'nutella', 'frangipane',
  ],
  peanut: ['peanut', 'groundnut', 'satay', 'peanut butter'],
  dairy: [
    'milk', 'dairy', 'lactose', 'cheese', 'butter', 'cream', 'yogurt', 'yoghurt', 'ghee', 'cheddar',
    'parmesan', 'mozzarella', 'feta', 'ricotta', 'halloumi', 'paneer', 'mascarpone', 'crème fraîche',
    'creme fraiche', 'cheesy', 'kefir', 'whey', 'casein', 'buttermilk', 'custard', 'quark', 'brie', 'gouda',
    'camembert', 'burrata', 'béchamel', 'bechamel', 'alfredo',
  ],
  egg: ['egg', 'mayonnaise', 'mayo', 'meringue', 'aioli', 'hollandaise', 'frittata', 'omelette', 'omelet', 'quiche'],
  gluten: [
    'gluten', 'wheat', 'flour', 'bread', 'breadcrumb', 'panko', 'pasta', 'spaghetti', 'penne',
    'fusilli', 'macaroni', 'lasagne', 'lasagna', 'tagliatelle', 'linguine', 'noodle', 'couscous',
    'bulgur', 'barley', 'rye', 'semolina', 'spelt', 'tortilla', 'pita', 'naan',
    'pastry', 'pie', 'dumpling', 'gnocchi', 'cracker', 'crouton', 'seitan', 'soy sauce',
    'beer', 'pizza',
  ],
  fish: [
    'fish', 'salmon', 'tuna', 'cod', 'haddock', 'trout', 'sardine', 'anchovy', 'anchovies',
    'mackerel', 'tilapia', 'pollock', 'hake', 'sea bass', 'herring', 'halibut', 'fish sauce',
    'worcestershire',
  ],
  shellfish: [
    'shellfish', 'shrimp', 'prawn', 'crab', 'lobster', 'crayfish', 'scallop', 'mussel', 'clam',
    'oyster', 'squid', 'calamari', 'octopus', 'langoustine', 'oyster sauce',
  ],
  soy: ['soy', 'soya', 'tofu', 'tempeh', 'edamame', 'miso', 'tamari'],
  sesame: ['sesame', 'tahini', 'hummus', 'houmous'],
  // For vegetarian and vegan diets (not allergies): see DIET_GROUPS.
  ...MEAT_GROUPS,
  honey: ['honey'],
  alcohol: [
    'wine', 'beer', 'cider', 'rum', 'brandy', 'cognac', 'vodka', 'whisky', 'whiskey', 'sherry', 'mirin',
    'sake', 'liqueur', 'marsala', 'prosecco', 'champagne', 'alcohol',
  ],
  // Fish without fins and scales (not kosher).
  scaleless: ['catfish', 'eel', 'shark', 'monkfish', 'swordfish'],
};

type Diet = 'Vegan' | 'Vegetarian' | 'Pescatarian' | 'Halal' | 'Kosher';
const DIET_NAMES: Diet[] = ['Vegan', 'Vegetarian', 'Pescatarian', 'Halal', 'Kosher'];

/** Which food groups each diet rules out. (Kosher also never mixes meat and dairy: see findAllergen.) */
const DIET_GROUPS: Record<Diet, string[]> = {
  Vegan: ['meat', 'fish', 'shellfish', 'dairy', 'egg', 'honey'],
  Vegetarian: ['meat', 'fish', 'shellfish'],
  Pescatarian: ['meat'],
  Halal: ['pork', 'alcohol'],
  Kosher: ['pork', 'shellfish', 'scaleless'],
};

/** The diet in plain words for Claude. */
const DIET_TEXT: Record<Diet, string> = {
  Vegan: 'Vegan: no meat, poultry, fish, seafood, dairy (milk, butter, cream, cheese, yogurt), eggs, honey or gelatin, and no stock or sauce made from them',
  Vegetarian: 'Vegetarian: no meat, poultry, fish or seafood (also no meat or fish stock, fish sauce or gelatin)',
  Pescatarian: 'Pescatarian: fish and seafood are fine, but no meat or poultry (also no meat stock or gelatin)',
  Halal: 'Halal: no pork in any form (bacon, ham, lard, gelatin) and no alcohol in any form (wine, beer, mirin, wine vinegar); any meat or poultry must be halal, so write "halal" before it in "ingredients" and "buy" (e.g. "Halal chicken thighs (600 g)")',
  Kosher: 'Kosher: no pork, no shellfish, only fish with fins and scales, and never meat or poultry together with dairy in the same dinner; any meat or poultry must be kosher, so write "kosher" before it in "ingredients" and "buy"',
};

/** "vegan" / "Halal" → the diet, or null. */
function toDiet(value: unknown): Diet | null {
  const v = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return DIET_NAMES.find((d) => d.toLowerCase() === v) ?? null;
}

/** What people type → which group above. */
const ALLERGY_ALIASES: Record<string, string[]> = {
  nut: ['nuts'], nuts: ['nuts'], 'tree nut': ['nuts'], 'tree nuts': ['nuts'],
  peanut: ['peanut'], peanuts: ['peanut'],
  dairy: ['dairy'], milk: ['dairy'], lactose: ['dairy'], 'cow milk': ['dairy'], "cow's milk": ['dairy'],
  egg: ['egg'], eggs: ['egg'],
  gluten: ['gluten'], wheat: ['gluten'], celiac: ['gluten'], coeliac: ['gluten'],
  fish: ['fish'],
  shellfish: ['shellfish'], crustaceans: ['shellfish'], molluscs: ['shellfish'],
  seafood: ['fish', 'shellfish'],
  soy: ['soy'], soya: ['soy'],
  sesame: ['sesame'],
  // A diet typed as an allergy works too ("vegan", "halal").
  ...Object.fromEntries(DIET_NAMES.map((d) => [d.toLowerCase(), DIET_GROUPS[d]])),
};

/** Plant "milks" and "butters" etc. that are not dairy; "gluten-free pasta" etc. */
const NOT_DAIRY = [
  'peanut butter', 'almond butter', 'nut butter', 'cashew butter', 'cocoa butter', 'apple butter',
  'coconut milk', 'coconut cream', 'oat milk', 'soy milk', 'soya milk', 'almond milk', 'rice milk',
  'cream of tartar', 'butter bean',
];

/** Words that look like meat but are not ("beef tomato"). */
const NOT_MEAT = ['beef tomato'];

function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ');
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** "Mushrooms" → ["mushrooms", "mushroom"]; "Nuts" → the whole nuts group, and so on. */
function forbiddenTerms(allergy: string): string[] {
  const key = normalize(allergy).trim();
  const terms = new Set<string>();
  // A diet's own name is fine in a dinner ("halal chicken", "vegan cheese"); an allergy's is not.
  if (!toDiet(key)) {
    terms.add(key);
    if (key.endsWith('s') && key.length > 3) terms.add(key.slice(0, -1));
  }
  for (const group of ALLERGY_ALIASES[key] ?? []) {
    for (const food of ALLERGEN_FOODS[group]) terms.add(food);
  }
  return [...terms].filter(Boolean);
}

type AllergyRule = { allergy: string; terms: string[]; dairy: boolean; diet: boolean; kosher: boolean };

function allergyRules(allergies: string[]): AllergyRule[] {
  return allergies
    .filter((a) => a.trim())
    .map((allergy) => {
      const key = normalize(allergy).trim();
      return {
        allergy,
        terms: forbiddenTerms(allergy),
        // Kosher checks dairy too (meat with dairy), so plant milks are skipped for it as well.
        dairy: (ALLERGY_ALIASES[key] ?? []).includes('dairy') || toDiet(key) === 'Kosher',
        diet: !!toDiet(key),
        kosher: toDiet(key) === 'Kosher',
      };
    });
}

/** Returns the allergy (and the word) found in the text, or null if it is clean. */
function findAllergen(text: string, rules: AllergyRule[]): { allergy: string; word: string } | null {
  for (const rule of rules) {
    let t = normalize(text);
    // "gluten-free pasta", "dairy-free cheese": the dish says it avoids it.
    t = t.replace(/\b[\p{L}]+-free\s+[\p{L}]+/gu, ' ');
    if (rule.dairy) for (const safe of NOT_DAIRY) t = t.split(safe).join(' ');
    if (rule.diet) {
      // "vegan cheese", "plant-based mince": made for the diet. (Not for allergies: vegan pesto can still have nuts.)
      t = t.replace(/(^|[^\p{L}])(vegan|vegetarian|veggie|plant[- ]based|meatless)\s+[\p{L}]+/gu, ' ');
      for (const safe of NOT_MEAT) t = t.split(safe).join(' ');
    }
    const has = (term: string) => new RegExp(`(^|[^\\p{L}])${escapeRegExp(term)}(s|es)?(?=$|[^\\p{L}])`, 'u').test(t);
    for (const term of rule.terms) {
      if (has(term)) return { allergy: rule.allergy, word: term };
    }
    // Kosher: never meat and dairy in the same dinner.
    if (rule.kosher) {
      const meat = MEAT_GROUPS.meat.find(has);
      const milk = meat && ALLERGEN_FOODS.dairy.find(has);
      if (meat && milk) return { allergy: rule.allergy, word: `${meat} with ${milk}` };
    }
  }
  return null;
}

// ---------- Claude ----------

type Dinner = {
  name: string;
  shortName: string;
  minutes: number;
  serves: number;
  spice: 'Mild' | 'Medium' | 'Hot';
  /** How easy it is to make. Missing on dinners saved before it was added. */
  effort?: 'Easy' | 'Medium' | 'Hard';
  cuisine?: string;
  why: string;
  toBuy: string;
  uses: string;
  steps: string[];
  ingredients: string[];
  /** What to buy, one item per entry (for the week planner's shopping list). */
  buy?: string[];
  /** Short English words to find a stock photo of the dish. Not sent to the app. */
  photoSearch?: string;
  /** Which of Teet's recipes this is (1, 2, …), or 0 for a new one. Not sent to the app. */
  fromList?: number;
};

/** A stock photo of the dinner, with the credit the photo site asks for. */
type DinnerPhoto = {
  url: string;
  alt: string;
  photographer: string;
  /** The photographer's profile on the site. */
  photographerUrl: string;
  /** The site's home page (with Unsplash's referral tags). */
  sourceUrl: string;
  source: 'Unsplash' | 'Pexels';
};

const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Full dish name, e.g. "Lemon chicken with roasted broccoli".' },
    shortName: { type: 'string', description: 'Two or three words, e.g. "Lemon chicken".' },
    minutes: { type: 'integer', description: 'Total time from start to table.' },
    serves: { type: 'integer', description: 'How many people eat this dinner: the "People eating" number.' },
    spice: { type: 'string', enum: ['Mild', 'Medium', 'Hot'] },
    effort: {
      type: 'string',
      enum: ['Easy', 'Medium', 'Hard'],
      description:
        'How easy it is to make. Easy: few ingredients, little chopping, simple steps a beginner can follow, one pan or tray. Medium: more chopping or two pans, a few steps to time together. Hard: many parts or steps, careful timing or techniques (for example homemade dough or sauce from scratch).',
    },
    cuisine: { type: 'string', description: 'The cuisine in one or two words, e.g. "Italian" or "Thai".' },
    why: { type: 'string', description: 'One or two friendly sentences on why this fits tonight.' },
    toBuy: { type: 'string', description: '"Nothing to buy." or a short list of what is missing.' },
    uses: { type: 'string', description: 'Ingredients with amounts, separated by " · ".' },
    steps: { type: 'array', items: { type: 'string' } },
    ingredients: {
      type: 'array',
      items: { type: 'string' },
      description: 'Every single ingredient in the dish, including oil, butter, sauces, stock, spices and anything to buy.',
    },
    buy: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Each item to buy from the shop, with an amount, e.g. "Chicken thighs (600 g)". The same items as "toBuy". Empty if nothing is needed.',
    },
    photoSearch: {
      type: 'string',
      description:
        'Two to four plain English words to find a stock food photo that looks like this dish, e.g. "lemon chicken broccoli" or "vegetable stir fry". No brand names.',
    },
    fromList: {
      type: 'integer',
      description: 'The number of the "Tried and tested recipes" entry this dinner follows, or 0 if it is not one of them (or there is no such list).',
    },
  },
  required: ['name', 'shortName', 'minutes', 'serves', 'spice', 'effort', 'cuisine', 'why', 'toBuy', 'uses', 'steps', 'ingredients', 'buy', 'photoSearch', 'fromList'],
  additionalProperties: false,
};

const SYSTEM = `You pick ONE dinner for a busy family tonight, from the food they already have.

Rules, most important first:
1. ALLERGIES AND "DIET TONIGHT" ARE ABSOLUTE. A diet (vegan, vegetarian, pescatarian, halal, kosher) is followed exactly like an allergy, in every ingredient, sauce, stock, garnish and shopping item. Never use an allergen, anything made from it, or anything that commonly contains it (for example: pesto contains nuts, soy sauce contains wheat, mayonnaise contains egg, Worcestershire sauce contains fish, butter and cheese contain dairy). If a common ingredient might contain an allergen, leave it out. This includes oil, stock, sauces, garnishes and anything on the shopping list. Do not suggest a "free-from" swap unless you name it plainly (e.g. "gluten-free pasta") and it is in their kitchen or on the shopping list. Never mention an allergen anywhere in your answer, not even to say it was left out: a safety check rejects any answer that contains the words listed under "Words to avoid".
2. Always suggest a dinner. Build it mainly from what they have. If the kitchen alone is not enough for a proper dinner, add what is missing to the shopping list (ideally three items or fewer, cheap and easy to find) and list those in "toBuy" and in "ingredients" too. Assume basic staples: salt, pepper, cooking oil, water (unless an allergy rules them out).
3. Fit the evening: total time within their weeknight cooking time; one pan or tray when possible. If "HOW EASY TONIGHT" is given, "effort" MUST be that level or easier (Easy only, or Easy or Medium): only allergies come before it. Rate "effort" honestly.
4. Normal portions for the people eating tonight, no more: "serves" is exactly "People eating". Per adult, about 150 g (5 oz) raw meat or fish, 75 g (½ cup) dry rice, 100 g (3½ oz) dry pasta, 200 g potatoes and 150 to 200 g vegetables; a child under 10 eats about half. Use only what this dinner needs, never a whole pack just because it is in the kitchen.
5. If "TONIGHT'S CUISINE" is given, the dinner MUST be one of those cuisines (and "cuisine" names it), even if the favourite cuisines, the kitchen or past dinners point elsewhere: only allergies come before it. Otherwise lean towards the favourite cuisines. Respect picky eaters, what each person eating tonight likes and won't eat, spice level and how adventurous they are. Aim for one dish everyone at the table will eat. A holiday as tonight's cuisine or in favourite cuisines (Christmas, New Year, Easter, Midsummer) means a festive dinner with that holiday's traditional dishes and flavours (for example Christmas: roast pork, sauerkraut, oven potatoes, cranberry or lingonberry; Midsummer: grilled meat or sausages, new potatoes), made as a simple, quick version that still fits rule 3 and rule 4. Then "cuisine" is that holiday, e.g. "Christmas". A "FOOD STYLE" (Healthy, High protein, Low carb, Keto, Vegetarian, Vegan) is not a cuisine: it describes the dinner and combines with the cuisine (Healthy + Italian = a healthy Italian dinner). If "TONIGHT'S FOOD STYLE" is given, the dinner MUST fit every style listed (only allergies come before it), and "cuisine" still names a real cuisine (e.g. "Mediterranean"), never "Healthy" or "High protein".
6. Write for a tired parent: short plain steps (4 to 7), each one sentence or two, using the measurements given under Household for every amount and temperature.
7. Do not suggest any dish listed under "Already suggested".
8. Learn from "Past dinners": never suggest a dish they rated badly or marked "Not again" (or anything very close to it), and take their notes to heart (for example "too spicy"). Avoid repeating anything they cooked in the last 3 days. Dishes they loved may come back now and then, or inspire something similar.
9. Dinner does not always have to be a main with sides: a hearty soup or a filling main-course salad is a good dinner now and then, when it suits the food at home, the season and the people eating (for example a creamy chicken soup in winter, a warm potato and salmon salad in summer). It must fill up a hungry family on its own: protein (meat, fish, eggs, beans, lentils, chickpeas, tofu or cheese) AND a filling part (potatoes, noodles, rice, pasta, barley, grains, croutons, or good bread served with it, which then goes in "ingredients" and, if they don't have it, the shopping list). Portions follow rule 4: the same protein per person as a main dish; soup about 450 ml (2 cups) per adult bowl, salad a big plate per adult; a child under 10 eats about half. "serves" is still "People eating". If "Soup" or "Salad" is tonight's food style, the dinner MUST be that (if both are picked, either one is fine); "cuisine" still names a real cuisine, never "Soup" or "Salad".`;

function memberLine(m: Member): string {
  const parts = [`${m.name}${m.age ? ` (${m.age})` : ''}`];
  if (m.likes.length) parts.push(`likes ${m.likes.join(', ')}`);
  if (m.dislikes.length) parts.push(`won't eat ${m.dislikes.join(', ')}`);
  if (m.allergies.length) parts.push(`ALLERGIC to ${m.allergies.join(', ')}`);
  const diet = toDiet(m.diet);
  if (diet) parts.push(diet.toUpperCase());
  return `- ${parts.join('; ')}`;
}

function pastLine(d: PastDinner): string {
  const days = Math.floor((Date.now() - new Date(d.cooked_at).getTime()) / 86_400_000);
  const when = days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
  const parts = [`${d.name} (${when})`];
  parts.push(d.stars ? `${d.stars}/5 stars` : 'not rated');
  if (d.tags.length) parts.push(d.tags.join(', '));
  if (d.note.trim()) parts.push(`note: "${d.note.trim()}"`);
  return `- ${parts.join('; ')}`;
}

/** Grocery store mode: the same rules, but everything comes from the shop. */
const SHOP_SYSTEM = SYSTEM.replace(
  'You pick ONE dinner for a busy family tonight, from the food they already have.',
  'You pick ONE dinner for a busy family tonight. They are standing in a grocery store right now and will buy everything for it.',
).replace(
  /\n2\. Always suggest a dinner\.[^\n]*/,
  `
2. They have NOTHING at home except salt, pepper, cooking oil and water (unless an allergy rules them out). Everything else goes on the shopping list: "buy" lists every item to pick up, each with the amount to buy (e.g. "Chicken thighs (600 g)", "Lemons (2)", "Basmati rice (1 small bag)"), in the order of a typical supermarket walk (vegetables and fruit, then meat or fish, then dry goods, then chilled). "toBuy" is the same list in one short line. Keep it to about 8 items or fewer, all easy to find in an ordinary supermarket and cheap. Simple fresh ingredients are best; a ready-made shortcut (a bag of washed salad, a tin of tomatoes) is fine when it saves time. "uses" gives the amounts the recipe uses, and "ingredients" lists everything in the dish, including the salt, pepper and oil.`,
);

/** Cuisine lines for the Household section, with food styles (Healthy, High protein…) kept apart. */
function cuisineLines(profile: Profile): string[] {
  const today = profile.cuisines_today ?? [];
  const todayCuisines = today.filter((c) => !isStyle(c));
  const todayStyles = today.filter(isStyle);
  const favCuisines = profile.favorite_cuisines.filter((c) => !isStyle(c));
  const favStyles = profile.favorite_cuisines.filter(isStyle);
  const lines: string[] = [];
  if (todayCuisines.length && profile.cuisine_for_variety) {
    lines.push(
      `- Cuisine tonight: ${todayCuisines[0]} (picked from their favourite cuisines so dinners vary: make it this cuisine, and only if it really can't work with the food in the kitchen and a few things to buy, pick another favourite)`,
    );
  } else if (todayCuisines.length) lines.push(`- TONIGHT'S CUISINE (must): ${todayCuisines.join(' or ')}`);
  else lines.push(`- Favourite cuisines: ${favCuisines.length ? favCuisines.join(', ') : 'no preference'}`);
  if (todayStyles.length) lines.push(`- TONIGHT'S FOOD STYLE (must, all of these): ${styleLines(todayStyles)}`);
  else if (favStyles.length) lines.push(`- Food style they like (lean towards it): ${styleLines(favStyles)}`);
  return lines;
}

function userMessage(
  profile: Profile,
  allergies: string[],
  eaters: Member[],
  pantry: { name: string; qty: string; must?: boolean }[],
  skip: string[],
  past: PastDinner[],
  shop = false,
): string {
  const lines = [
    '## Household',
    `- People eating: ${(eaters.length || profile.household_size) + (profile.guests ?? 0)}${profile.guests ? ` (including ${profile.guests} guest${profile.guests === 1 ? '' : 's'}, adult portions)` : ''}`,
    `- ALLERGIES (never include): ${allergies.length ? allergies.join(', ') : 'none'}`,
    ...(profile.diets_tonight ?? []).map(
      (d) => `- DIET TONIGHT (must, as strict as an allergy): ${DIET_TEXT[d.diet]}${d.who.length ? ` (for ${d.who.join(', ')})` : ''}`,
    ),
    `- Picky eaters: ${profile.picky_eaters.trim() || 'none mentioned'}`,
    `- Weeknight cooking time: at most ${profile.weeknight_minutes} minutes`,
    `- Spice level: ${profile.spice_level}`,
    ...(profile.effort_today
      ? [`- HOW EASY TONIGHT (must): ${profile.effort_today === 'Easy' ? 'Easy only' : 'Easy or Medium, not Hard'}`]
      : []),
    ...cuisineLines(profile),
    `- Style: ${ADVENTURE[profile.adventurousness] ?? ADVENTURE[1]}`,
    `- Measurements: ${UNITS[profile.units ?? 'metric'] ?? UNITS.metric}`,
  ];
  if (eaters.length) lines.push('', "## Who's eating tonight", ...eaters.map(memberLine));
  if (shop) {
    lines.push('', "## Where we are", "We are in a grocery store now. At home we only have salt, pepper, cooking oil and water.");
  } else {
    lines.push(
      '',
      '## Food in our kitchen',
      ...pantry.map((i) => `- ${i.name}${i.qty ? ` (${i.qty})` : ''}${i.must ? ' — MUST USE' : ''}`),
    );
  }
  // Ingredients the user tapped on the Confirm screen. (Any that clash with an allergy
  // were already taken out of the kitchen list, so allergies still win.)
  if (pantry.some((i) => i.must)) {
    lines.push('', 'Build the dinner around the items marked MUST USE: every one of them must be used.');
  }
  if (past.length) lines.push('', '## Past dinners (newest first)', ...past.map(pastLine));
  if (skip.length) lines.push('', '## Already suggested (pick something different)', ...skip.map((s) => `- ${s}`));
  lines.push('', 'What should we have for dinner tonight?');
  return lines.join('\n');
}

async function askClaudeJson<T>(
  system: string,
  schema: Record<string, unknown>,
  maxTokens: number,
  messages: Anthropic.Beta.BetaMessageParam[],
  effort: 'low' | 'medium' = 'medium',
): Promise<T | 'refused' | null> {
  const response = await anthropic!.beta.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    // If Claude declines a request, the API retries it on a fallback model.
    ...FALLBACK,
    output_config: {
      effort,
      format: { type: 'json_schema', schema },
    },
    system,
    messages,
  });
  if (response.stop_reason === 'refusal') return 'refused';
  const text = response.content.find((b) => b.type === 'text');
  try {
    return JSON.parse(text && text.type === 'text' ? text.text : '') as T;
  } catch {
    console.error('Unexpected reply', response.stop_reason, response.content);
    return null;
  }
}

function askClaude(messages: Anthropic.Beta.BetaMessageParam[], system = SYSTEM) {
  return askClaudeJson<Dinner>(system, OUTPUT_SCHEMA, 8000, messages);
}

// ---------- Weekly planner (Premium) ----------
//
// Planning is done in two quick steps so it never hits the time limit:
//   1. Claude writes a short outline: one line per night (dish name and idea).
//   2. Each night's full recipe is written at the same time, in parallel, with the
//      usual allergy check and retries. The shopping list joins each dinner's "buy".

const MIN_DAYS = 3;
const MAX_DAYS = 7;
const MAX_SHOPPING = 80;

const OUTLINE_SCHEMA = {
  type: 'object',
  properties: {
    dinners: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Full dish name.' },
          idea: {
            type: 'string',
            description: 'One short line: the main ingredients, and what (if anything) to buy for it.',
          },
        },
        required: ['name', 'idea'],
        additionalProperties: false,
      },
    },
  },
  required: ['dinners'],
  additionalProperties: false,
};

function outlineSystem(days: number): string {
  return SYSTEM.replace(
    'You pick ONE dinner for a busy family tonight, from the food they already have.',
    `You plan ${days} dinners in a row for a busy family, starting from the food they already have. Give only a short outline: a dish name and one line per night.`,
  ) + `
8. This is a plan for ${days} nights: ${days} different dinners with variety (not the same main ingredient or cuisine two nights in a row). Use fresh food that spoils quickly (fish, meat, soft vegetables, herbs) in the first nights. Over the whole plan the shopping list may be longer than three items, but keep it short and cheap, and reuse bought items across nights where it makes sense.`;
}

type Outline = { dinners: { name: string; idea: string }[] };
type Pantry = { name: string; qty: string; must?: boolean }[];

/** One shopping list from every dinner's "buy" items, each item once. */
function mergeShopping(dinners: Dinner[], rules: AllergyRule[]): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const d of dinners) {
    for (const raw of Array.isArray(d.buy) ? d.buy : []) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      const item = raw.trim().slice(0, 120);
      const key = item.toLowerCase();
      if (seen.has(key) || findAllergen(item, rules)) continue;
      seen.add(key);
      list.push(item);
    }
  }
  return list.slice(0, MAX_SHOPPING);
}

/** A dinner from Claude that has every field the app needs. */
function isCompleteDinner(d: unknown): d is Dinner {
  const x = d as Partial<Dinner> | null;
  return !!x && typeof x.name === 'string' && typeof x.shortName === 'string' &&
    typeof x.minutes === 'number' && typeof x.toBuy === 'string' && typeof x.uses === 'string' &&
    Array.isArray(x.steps) && Array.isArray(x.ingredients);
}

/** Every piece of text in the dinner, for the allergy check. */
function dinnerText(d: Dinner): string {
  // "why" is only the friendly reason, so it is not checked: it may say "safe for the
  // nut allergy". In the other text, phrases like "without cheese" or "instead of
  // pasta" name food that is NOT used, so they are dropped before the check.
  // The full ingredient list is always checked word for word.
  const notUsed = /\b(without|instead of|no need for|skip(?: the)?|leave out|free of|avoid)\b[^.,;:()\n]*/gi;
  const prose = [d.name, d.shortName, d.toBuy, d.uses, ...d.steps].join('\n').replace(notUsed, ' ');
  return [prose, ...d.ingredients].join('\n');
}

/** The words the check rejects, so Claude can steer clear of them up front. */
function wordsToAvoid(rules: AllergyRule[]): string {
  return [...new Set(rules.flatMap((r) => r.terms))].join(', ');
}

// ---------- Dinner photo (Unsplash, or Pexels) ----------

/** Supabase's edge runtime can finish small jobs after the reply has gone out. */
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

function cleanQuery(words: string): string {
  return words.replace(/[^\p{L}\p{N} -]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

function withUtm(link: unknown, fallback: string): string {
  const url = typeof link === 'string' && link.startsWith('https://unsplash.com/') ? link : fallback;
  return `${url}${url.includes('?') ? '&' : '?'}${UTM}`;
}

/**
 * One landscape food photo from Unsplash for these words, or null. Never throws.
 * Follows the Unsplash API guidelines: the app shows their image URL directly
 * (hotlinking), credits the photographer and Unsplash with referral links, and we
 * report each photo we use to its download_location (that counts for the photographer).
 */
async function searchUnsplash(words: string): Promise<DinnerPhoto | null> {
  const query = cleanQuery(words);
  if (!unsplashKey || !query) return null;
  const url = new URL('https://api.unsplash.com/search/photos');
  url.searchParams.set('query', `${query} food`);
  url.searchParams.set('per_page', '1');
  url.searchParams.set('orientation', 'landscape');
  url.searchParams.set('content_filter', 'high');
  const headers = { Authorization: `Client-ID ${unsplashKey}`, 'Accept-Version': 'v1' };
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(4000) });
    if (!res.ok) {
      console.warn('Unsplash search failed', res.status);
      return null;
    }
    const p = (await res.json())?.results?.[0];
    const src: unknown = p?.urls?.regular;
    if (typeof src !== 'string' || !src.startsWith('https://images.unsplash.com/')) return null;

    // "Trigger a download": tell Unsplash we used this photo, without making the user wait.
    const track: unknown = p?.links?.download_location;
    if (typeof track === 'string' && track.startsWith('https://api.unsplash.com/')) {
      const ping = fetch(track, { headers, signal: AbortSignal.timeout(4000) })
        .then((r) => r.body?.cancel())
        .catch((err) => console.warn('Unsplash download ping failed', err));
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(ping);
    }

    return {
      url: src,
      alt: typeof p.alt_description === 'string' ? p.alt_description.slice(0, 200) : '',
      photographer: typeof p.user?.name === 'string' ? p.user.name.slice(0, 80) : 'Unsplash',
      photographerUrl: withUtm(p.user?.links?.html, 'https://unsplash.com/'),
      sourceUrl: withUtm(null, 'https://unsplash.com/'),
      source: 'Unsplash',
    };
  } catch (err) {
    console.warn('Unsplash search failed', err);
    return null;
  }
}

/** One landscape food photo from Pexels for these words, or null. Never throws. */
async function searchPexels(words: string): Promise<DinnerPhoto | null> {
  const query = cleanQuery(words);
  if (!pexelsKey || !query) return null;
  const url = new URL('https://api.pexels.com/v1/search');
  url.searchParams.set('query', `${query} food`);
  url.searchParams.set('per_page', '1');
  url.searchParams.set('orientation', 'landscape');
  try {
    const res = await fetch(url, {
      headers: { Authorization: pexelsKey },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      console.warn('Pexels search failed', res.status);
      return null;
    }
    const data = await res.json();
    const p = data?.photos?.[0];
    const src: unknown = p?.src?.large ?? p?.src?.landscape;
    if (typeof src !== 'string' || !src.startsWith('https://images.pexels.com/')) return null;
    return {
      url: src,
      alt: typeof p.alt === 'string' ? p.alt.slice(0, 200) : '',
      photographer: typeof p.photographer === 'string' ? p.photographer.slice(0, 80) : 'Pexels',
      photographerUrl: typeof p.photographer_url === 'string' ? p.photographer_url : 'https://www.pexels.com',
      sourceUrl: typeof p.url === 'string' ? p.url : 'https://www.pexels.com',
      source: 'Pexels',
    };
  } catch (err) {
    console.warn('Pexels search failed', err);
    return null;
  }
}

/** Unsplash, then Pexels; Claude's search words first, then the short dish name. */
async function findPhoto(d: Dinner): Promise<DinnerPhoto | null> {
  for (const search of [searchUnsplash, searchPexels]) {
    const photo = (await search(d.photoSearch ?? '')) ?? (await search(d.shortName));
    if (photo) return photo;
  }
  return null;
}

// ---------- Teet's recipe collection ----------

/** One row of the "recipes" table. Ingredients and steps are one per line. */
type Recipe = {
  name: string;
  cuisine: string;
  minutes: number;
  effort: 'Easy' | 'Medium' | 'Hard';
  spice: 'Mild' | 'Medium' | 'Hot';
  serves: number;
  ingredients: string;
  steps: string;
};

/** At most this many recipes go to Claude each time (best kitchen match first). */
const MAX_RECIPES = 8;
const SPICE_ORDER = ['mild', 'medium', 'hot'];
const EFFORT_ORDER = ['easy', 'medium', 'hard'];
const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);

/**
 * Teet's recipes that may be offered tonight. A recipe is left out if any word of it
 * matches an allergy, or it takes too long, is too hard or too spicy, isn't tonight's
 * cuisine, was already suggested, or was rated badly. Never throws: if anything goes
 * wrong (or the table isn't made yet), dinners are simply all new ones.
 */
async function fittingRecipes(
  profile: Profile,
  rules: AllergyRule[],
  skip: string[],
  past: PastDinner[],
  pantry: Pantry,
): Promise<Recipe[]> {
  let rows: Recipe[] | null = null;
  try {
    const { data, error } = await admin
      .from('recipes')
      .select('name, cuisine, minutes, effort, spice, serves, ingredients, steps')
      .eq('published', true)
      .limit(500)
      .returns<Recipe[]>();
    if (error) {
      if (error.code !== '42P01' && error.code !== 'PGRST205') console.error('Could not load recipes', error);
      return [];
    }
    rows = data;
  } catch (err) {
    console.error('Could not load recipes', err);
    return [];
  }

  const key = (s: string) => normalize(s).trim();
  const skipped = new Set(skip.map(key));
  const disliked = new Set(past.filter((d) => (d.stars !== null && d.stars <= 2) || d.tags.includes('Not again')).map((d) => key(d.name)));
  const maxSpice = SPICE_ORDER.indexOf(profile.spice_level);
  const maxEffort = profile.effort_today ? EFFORT_ORDER.indexOf(profile.effort_today.toLowerCase()) : 2;
  const cuisines = (profile.cuisines_today ?? []).filter((c) => !isStyle(c)).map(key);
  const kitchen = pantry.map((i) => key(i.name)).filter((n) => n.length > 2);

  const fit = (rows ?? []).filter((r) => {
    if (!r.name?.trim() || lines(r.ingredients ?? '').length === 0 || lines(r.steps ?? '').length === 0) return false;
    if (r.minutes > profile.weeknight_minutes) return false;
    if (EFFORT_ORDER.indexOf(r.effort.toLowerCase()) > maxEffort) return false;
    if (maxSpice >= 0 && SPICE_ORDER.indexOf(r.spice.toLowerCase()) > maxSpice) return false;
    if (cuisines.length && !cuisines.includes(key(r.cuisine))) return false;
    if (skipped.has(key(r.name)) || disliked.has(key(r.name))) return false;
    return !findAllergen([r.name, r.ingredients, r.steps].join('\n'), rules);
  });

  // Best first: the recipes that use the most of what is in the kitchen.
  const score = (r: Recipe) => lines(r.ingredients).filter((l) => kitchen.some((k) => key(l).includes(k))).length;
  return fit
    .map((r) => ({ r, s: score(r), n: Math.random() }))
    .sort((a, b) => b.s - a.s || a.n - b.n)
    .slice(0, MAX_RECIPES)
    .map((x) => x.r);
}

/** The recipes as a message to Claude, numbered from 1 (the number goes in "fromList"). */
function recipeMessage(recipes: Recipe[]): string {
  const list = recipes.map((r, i) =>
    [
      `### ${i + 1}. ${r.name}`,
      `${r.cuisine || 'Home cooking'} · ${r.minutes} min · ${r.effort} · ${r.spice} · amounts for ${r.serves}`,
      'Ingredients:',
      ...lines(r.ingredients).map((l) => `- ${l}`),
      'Steps:',
      ...lines(r.steps).map((l, n) => `${n + 1}. ${l}`),
    ].join('\n'),
  );
  return [
    '## Tried and tested recipes',
    'These are trusted family recipes. If one of them fits tonight well (it fits every rule above and, unless we are in a grocery store, mostly uses food from our kitchen with only a few things to buy), choose it over a new idea: set "fromList" to its number and write it out for us, following its ingredients and steps closely. Change only what you must: scale the amounts to "People eating" (the recipe says how many its amounts are for), use our measurements, and fill in "toBuy", "uses" and "buy" from our kitchen. Keep its name. Never say in any field that it comes from a list, a collection or a saved recipe. If none of them fits well, set "fromList" to 0 and pick a new dinner as usual.',
    '',
    ...list,
  ].join('\n\n');
}

// ---------- HTTP ----------

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

// ---------- Free trial and weekly limit ----------
//
// Counting happens in the database (see the dinner_allowance migration) with the
// server-only secret key, which Supabase gives every Edge Function. The app
// can read its allowance but never change it. If the "dinner_decisions" table
// isn't created yet, the limit is skipped so the app keeps working.

/** The server-only secret key: the new SUPABASE_SECRET_KEYS, or the legacy service role key. */
function serverKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    const key = keys.default ?? Object.values(keys)[0];
    if (typeof key === 'string' && key) return key;
  } catch {
    // fall through to the legacy key
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || 'missing-secret-key';
}

const admin = createClient(Deno.env.get('SUPABASE_URL')!, serverKey(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

// ideasLeft: how many more ideas this dinner has (null if the database didn't say).
type Use =
  | { ok: true; decision: string | null; ideasLeft: number | null }
  | { ok: false; response: Response };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Use one KIND try of this dinner, or say no if the user has none left. */
async function useAllowance(userId: string, decision: unknown, kind: 'scan' | 'suggestion'): Promise<Use> {
  const { data, error } = await admin.rpc('use_dinner_allowance', {
    p_user: userId,
    p_decision: typeof decision === 'string' && UUID.test(decision) ? decision : null,
    p_kind: kind,
  });
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883') {
      console.warn('The dinner allowance SQL has not been run yet: no limit applied.');
      return { ok: true, decision: null, ideasLeft: null };
    }
    console.error('Could not check the dinner allowance', error);
    return { ok: false, response: reply(500, { error: 'Something went wrong. Please try again.' }) };
  }
  if (data?.ok) {
    const left = data.ideas_left;
    return { ok: true, decision: data.decision_id, ideasLeft: typeof left === 'number' ? left : null };
  }
  const message = data?.reason === 'daily_cap'
    ? "That's a lot of dinners for one day! Please try again tomorrow."
    : "You've used your free dinner for this week.";
  return { ok: false, response: reply(402, { error: message, limit: data?.reason ?? 'limit', allowance: data?.allowance }) };
}

/** Claude failed: give the try back so an error never costs the user a dinner. */
async function refundAllowance(userId: string, decision: string | null, kind: 'scan' | 'suggestion') {
  if (!decision) return;
  const { error } = await admin.rpc('refund_dinner_allowance', { p_user: userId, p_decision: decision, p_kind: kind });
  if (error) console.error('Could not refund the dinner allowance', error);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });
  if (!anthropic) {
    console.error('The ANTHROPIC_API_KEY secret is not set. Add it under Edge Functions → Secrets.');
    return reply(500, { error: 'Dinner ideas are not set up yet. Please try again later.' });
  }

  // 1. Who is asking? Use their own login, so row-level security applies.
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return reply(401, { error: 'Please sign in.' });

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return reply(401, { error: 'Please sign in.' });

  // 2. What food do they have?
  let body: {
    ingredients?: unknown; skip?: unknown; decision?: unknown; recook?: unknown;
    week?: unknown; days?: unknown; swap?: unknown; shop?: unknown; shownCuisines?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: 'Send { "ingredients": [...] }.' });
  }
  // "Cook it again" from Past dinners sends the saved dinner's id instead of ingredients.
  const recookId = typeof body.recook === 'string' && /^[0-9a-f-]{36}$/i.test(body.recook) ? body.recook : null;

  // 3. Their household profile (only their own row is visible to them).
  const { data: row, error: profileError } = await supabase
    .from('profiles')
    .select('*') // every column, so it works whether or not the units column exists yet
    .eq('id', userData.user.id)
    .maybeSingle<Profile>();
  if (profileError) {
    console.error('Could not load profile', profileError);
    return reply(500, { error: 'Could not load your household. Please try again.' });
  }
  // "How much time tonight?" from the app replaces the usual weeknight time for this dinner only.
  const asked = Number((body as { minutes?: unknown }).minutes);
  const tonight = [15, 30, 45, 60].includes(asked) ? asked : null;
  // "Today's preferences" from the app (cuisine, comfort vs adventurous) work the same way.
  const today = body as { cuisines?: unknown; adventure?: unknown; effort?: unknown };
  const cuisinesToday = Array.isArray(today.cuisines)
    ? today.cuisines.filter((c): c is string => typeof c === 'string' && c.trim() !== '').map((c) => c.trim().slice(0, 40)).slice(0, 20)
    : null;
  const effortToday = today.effort === 'Easy' || today.effort === 'Medium' ? today.effort : null;
  const moodToday = typeof today.adventure === 'number' && [0, 1, 2, 3, 4].includes(today.adventure) ? today.adventure : null;
  // Guests tonight (adult portions), on top of the family members eating.
  const guestsAsked = Number((body as { guests?: unknown }).guests);
  const guests = Number.isInteger(guestsAsked) && guestsAsked > 0 ? Math.min(guestsAsked, 10) : 0;
  // A cuisine picked for today is a MUST (rule 5); "Any" (an empty list) keeps the
  // Household favourites as a gentle preference.
  const profile: Profile = {
    ...(row ?? DEFAULT_PROFILE),
    ...(tonight ? { weeknight_minutes: tonight } : {}),
    ...(cuisinesToday?.length ? { cuisines_today: cuisinesToday } : {}),
    ...(guests ? { guests } : {}),
    ...(moodToday !== null ? { adventurousness: moodToday } : {}),
    ...(effortToday ? { effort_today: effortToday } : {}),
  };

  // Family members (also only their own). Allergies of EVERY member count, even
  // someone not eating tonight: leftovers get shared, so it is the safer rule.
  const loadMembers = (columns: string) =>
    supabase.from('family_members').select(columns).order('created_at').returns<Member[]>();
  let { data: memberRows, error: membersError } = await loadMembers(
    'id, name, age, likes, dislikes, allergies, eating_tonight, diet',
  );
  // The diet column comes from a later SQL step: until it is run, load without it.
  if (membersError?.code === '42703') {
    ({ data: memberRows, error: membersError } = await loadMembers('id, name, age, likes, dislikes, allergies, eating_tonight'));
  }
  let members: Member[] = memberRows ?? [];
  if (membersError) {
    // The family table may not be created yet: carry on with the profile alone.
    // Any other error could hide an allergy, so stop instead.
    const missing = membersError.code === '42P01' || membersError.code === 'PGRST205';
    console.error('Could not load family members', membersError);
    if (!missing) return reply(500, { error: 'Could not load your household. Please try again.' });
    members = [];
  }
  // "Who's eating today?" from the app picks the people for this dinner only; without it,
  // use their saved "eating tonight" switches. Allergies above still count for EVERYONE.
  const eatingToday = (body as { eating?: unknown }).eating;
  const pickedIds = Array.isArray(eatingToday) ? eatingToday.filter((id): id is string => typeof id === 'string') : null;
  const picked = pickedIds ? members.filter((m) => pickedIds.includes(m.id)) : [];
  const eaters = picked.length ? picked : members.filter((m) => m.eating_tonight);

  // Their recent dinners and ratings, so Claude avoids what they disliked.
  // Nice to have: if the table is missing or this fails, carry on without it.
  const { data: pastRows, error: pastError } = await supabase
    .from('cooked_dinners')
    .select('name, stars, tags, note, cooked_at')
    .order('cooked_at', { ascending: false })
    .limit(MAX_PAST)
    .returns<PastDinner[]>();
  if (pastError) console.error('Could not load past dinners', pastError);
  const past = pastRows ?? [];

  const seen = new Set<string>();
  const allergies = [...profile.allergies, ...members.flatMap((m) => m.allergies)].filter((a) => {
    const key = normalize(a).trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // Tonight's diets are as strict as allergies, and all of them apply (a vegan and a
  // halal eater: vegan and halal). They come from anyone eating tonight who has a diet,
  // and from a Vegan or Vegetarian chip picked in Today's preferences.
  const dietsTonight = DIET_NAMES.filter(
    (d) => eaters.some((m) => toDiet(m.diet) === d) || (profile.cuisines_today ?? []).some((c) => toDiet(c) === d),
  ).map((diet) => ({ diet, who: eaters.filter((m) => toDiet(m.diet) === diet).map((m) => m.name) }));
  if (dietsTonight.length) profile.diets_tonight = dietsTonight;
  const rules = allergyRules([...allergies, ...dietsTonight.map((d) => d.diet)]);

  // Cook a past dinner again. Claude is not asked (so this is not a new
  // decision), but the saved recipe is checked against TODAY's allergies, since
  // someone may have added an allergy after it was first cooked.
  if (recookId) {
    const { data: saved, error: savedError } = await supabase
      .from('cooked_dinners')
      .select('recipe')
      .eq('id', recookId)
      .maybeSingle<{ recipe: Partial<Dinner> }>();
    if (savedError) {
      console.error('Could not load past dinner', savedError);
      return reply(500, { error: 'Could not open that recipe. Please try again.' });
    }
    const d = saved?.recipe;
    const complete =
      !!d && typeof d.name === 'string' && typeof d.shortName === 'string' && typeof d.toBuy === 'string' &&
      typeof d.uses === 'string' && Array.isArray(d.steps) && Array.isArray(d.ingredients);
    if (!complete) return reply(404, { error: "We couldn't find the recipe for that dinner." });
    const dinner = d as Dinner;
    const clash = findAllergen(dinnerText(dinner), rules);
    if (clash) {
      return reply(409, {
        error: toDiet(clash.allergy)
          ? `This dinner has ${clash.word} in it, and tonight's dinner is ${clash.allergy.toLowerCase()}. Pick a new dinner instead.`
          : `This dinner has ${clash.word} in it, and your family is allergic to ${clash.allergy}. Pick a new dinner instead.`,
      });
    }
    return reply(200, { dinner });
  }

  // Weekly planner: swap one night's dinner for something else (Premium).
  const swap = body.swap as { plan?: unknown; day?: unknown } | undefined;
  if (swap && typeof swap === 'object') {
    const planId = typeof swap.plan === 'string' && UUID.test(swap.plan) ? swap.plan : null;
    const day = typeof swap.day === 'number' && Number.isInteger(swap.day) ? swap.day : -1;
    if (!planId || day < 0 || day >= MAX_DAYS) return reply(400, { error: 'Send { "swap": { "plan", "day" } }.' });
    const ctx = { supabase, userId: userData.user.id, profile, allergies, rules, eaters, past };
    return swapPlanDay(ctx, planId, day);
  }

  const raw = Array.isArray(body.ingredients) ? body.ingredients : [];
  const ingredients = raw
    .filter((i): i is { name: string; qty?: unknown; must?: unknown } => !!i && typeof i.name === 'string' && i.name.trim() !== '')
    .map((i) => ({
      name: i.name.trim().slice(0, 80),
      qty: typeof i.qty === 'string' ? i.qty.trim().slice(0, 40) : '',
      ...(i.must === true ? { must: true } : {}),
    }));
  // Grocery store mode needs no ingredients: everything comes from the shop.
  const shop = body.shop === true;
  if ((!shop && ingredients.length === 0) || ingredients.length > MAX_INGREDIENTS) {
    return reply(400, { error: `Send between 1 and ${MAX_INGREDIENTS} ingredients.` });
  }
  const skip = (Array.isArray(body.skip) ? body.skip : [])
    .filter((s): s is string => typeof s === 'string' && s.trim() !== '')
    .map((s) => s.trim().slice(0, 120))
    .slice(-MAX_SKIPPED);


  // 4. Allergy rule, part 1: Claude never even sees food that matches an allergy.
  const pantry = shop ? [] : ingredients.filter((i) => !findAllergen(i.name, rules));
  // If nothing on the list is safe, Claude plans a dinner from the shop instead.

  const userId = userData.user.id;

  // Weekly planner: 3 to 7 dinners and one shopping list, for Premium users only.
  if (body.week === true) {
    const days = typeof body.days === 'number' ? Math.round(body.days) : 5;
    const ctx = { supabase, userId, profile, allergies, rules, eaters, past };
    return planWeek(ctx, body.decision, pantry, Math.min(MAX_DAYS, Math.max(MIN_DAYS, days)));
  }

  // Grocery store mode is Premium only (checked here, so the app can't skip it).
  const premium = await isPremium(supabase, userId);
  if (shop && !premium) {
    return reply(402, { error: 'Deciding in the grocery store is part of Premium.', limit: 'premium' });
  }

  // 5. Does the user have a dinner left? (Checked on the server, so the app can't skip it.)
  const use = await useAllowance(userId, body.decision, 'suggestion');
  if (!use.ok) return use.response;
  const failed = async (status: number, payload: unknown) => {
    await refundAllowance(userId, use.decision, 'suggestion');
    return reply(status, payload);
  };

  // Cuisine variety: with several favourites (or several cuisines picked for tonight),
  // the server picks each idea's cuisine, so the same one doesn't keep coming back.
  // The app sends the cuisines it has already shown for this dinner (oldest first).
  const shownCuisines = (Array.isArray(body.shownCuisines) ? body.shownCuisines : [])
    .filter((c): c is string => typeof c === 'string' && c.trim() !== '')
    .map((c) => c.trim().slice(0, 40))
    .slice(-MAX_SKIPPED)
    .reverse();
  const cuisines = pickCuisines(profile, [...shownCuisines, ...(await recentCuisines(supabase))], premium ? THREE_IDEAS.length : 1);

  // 6. Ask Claude, then check the answer. Try again if it slipped.
  const system = shop ? SHOP_SYSTEM : SYSTEM;
  const avoid = wordsToAvoid(rules);
  const extra = [
    pantry.length === 0 && !shop ? 'Nothing in our kitchen is safe for us, so plan a dinner we can buy everything for.' : '',
    avoid ? `## Words to avoid (allergies)\n${avoid}` : '',
  ].filter(Boolean);
  /** The question for one idea, with that idea's cuisine (if the server picked one). */
  const messagesFor = (cuisine?: string): Anthropic.Beta.BetaMessageParam[] => [
    { role: 'user', content: userMessage(withCuisine(profile, cuisine), allergies, eaters, pantry, skip, past, shop) },
    ...(extra.length ? [{ role: 'user' as const, content: extra.join('\n\n') }] : []),
  ];
  // Teet's recipes that are safe and fit tonight (none if the table isn't there yet),
  // in idea 1's cuisine when the server picked one.
  const recipes = await fittingRecipes(withCuisine(profile, cuisines[0]), rules, skip, past, pantry);
  const recipeMsg: Anthropic.Beta.BetaMessageParam[] = recipes.length
    ? [{ role: 'user', content: recipeMessage(recipes) }]
    : [];

  // Premium: three different ideas at once to pick from (still one dinner for the limits).
  if (premium) {
    const results = await Promise.all(
      // Only idea 1 may come from the recipe collection, so the three stay different.
      THREE_IDEAS.map((idea, i) =>
        i === 0
          ? safeDinner([...messagesFor(cuisines[0]), ...recipeMsg, { role: 'user', content: idea }], rules, system, recipes)
          : safeDinner([...messagesFor(cuisines[i]), { role: 'user', content: idea }], rules, system),
      ),
    );
    const names = new Set<string>();
    const dinners = results.filter((d): d is SafeDinner => {
      if (typeof d !== 'object') return false;
      const key = normalize(d.name).trim();
      if (names.has(key)) return false;
      names.add(key);
      return true;
    });
    if (dinners.length === 0) {
      return results.includes('unsafe')
        ? failed(422, { error: "We couldn't find a dinner that is safe for your allergies this time. Please try again." })
        : failed(502, { error: 'Could not pick a dinner right now. Please try again.' });
    }
    return reply(200, { dinner: dinners[0], dinners, decision: use.decision });
  }

  const result = await safeDinner([...messagesFor(cuisines[0]), ...recipeMsg], rules, system, recipes);
  if (result === 'failed') return failed(502, { error: 'Could not pick a dinner right now. Please try again.' });
  if (result === 'unsafe') {
    return failed(422, { error: "We couldn't find a dinner that is safe for your allergies this time. Please try again." });
  }
  // Free and trial users see a gentle note when few ideas are left for this dinner.
  // (Premium has no weekly limit, so a new dinner costs them nothing: no note.)
  return reply(200, { dinner: result, decision: use.decision, ideasLeft: use.ideasLeft });
});

type SafeDinner = Omit<Dinner, 'photoSearch'> & { photo: DinnerPhoto | null };

/** Premium gets three ideas, asked for at the same time, each from a different angle. */
const THREE_IDEAS = [
  'We will show three dinner ideas side by side. This is idea 1 of 3: the most obvious, crowd-pleasing dinner for us tonight.',
  'We will show three dinner ideas side by side. This is idea 2 of 3: a dinner with a different main ingredient and a different style from the most obvious choice (still in tonight\'s cuisine, if one is given).',
  'We will show three dinner ideas side by side. This is idea 3 of 3: a lighter, more vegetable-forward dinner, different from the most obvious choice (a hearty soup or a filling main-course salad is a good fit here, unless tonight\'s food style says otherwise).',
];

/**
 * Cuisines of their last few cooked dinners, newest first (from the saved recipe).
 * Nice to have: on any error, no cuisines.
 */
async function recentCuisines(supabase: SupabaseClient): Promise<string[]> {
  const { data, error } = await supabase
    .from('cooked_dinners')
    .select('cuisine:recipe->>cuisine')
    .order('cooked_at', { ascending: false })
    .limit(8)
    .returns<{ cuisine: string | null }[]>();
  if (error) {
    console.error('Could not load recent cuisines', error);
    return [];
  }
  return (data ?? []).map((r) => r.cuisine ?? '').filter((c) => c.trim() !== '');
}

/** Premium or not, read with the user's own login. If it can't be read, treat as free. */
async function isPremium(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('entitlements')
    .select('is_premium')
    .eq('user_id', userId)
    .maybeSingle<{ is_premium: boolean }>();
  if (error) console.error('Could not check Premium', error);
  return !!data?.is_premium;
}

/**
 * Ask Claude for one dinner and check every word of it against the allergies
 * (allergy rule, part 3). Up to 3 tries. Returns the dinner with its photo,
 * 'failed' if Claude couldn't answer, or 'unsafe' if every try clashed.
 */
async function safeDinner(
  messages: Anthropic.Beta.BetaMessageParam[],
  rules: AllergyRule[],
  system = SYSTEM,
  recipes: Recipe[] = [],
): Promise<SafeDinner | 'failed' | 'unsafe'> {
  for (let attempt = 0; attempt < 3; attempt++) {
    let dinner: Dinner | 'refused' | null;
    try {
      dinner = await askClaude(messages, system);
    } catch (err) {
      console.error('Claude request failed', err);
      return 'failed';
    }
    if (dinner === 'refused' || dinner === null || !isCompleteDinner(dinner)) return 'failed';

    // One of Teet's recipes: keep its own name, so it is the same dish every time.
    const recipe = recipes[(Number(dinner.fromList) || 0) - 1];
    if (recipe) {
      console.log(`Picked from the recipe collection: "${recipe.name}"`);
      dinner = { ...dinner, name: recipe.name };
    }
    const clash = findAllergen(dinnerText(dinner), rules);
    if (!clash) {
      const { photoSearch: _words, fromList: _from, ...safe } = dinner;
      return { ...safe, photo: await findPhoto(dinner) };
    }

    console.warn(`Rejected "${dinner.name}": contains "${clash.word}" (allergy: ${clash.allergy})`);
    messages = [
      ...messages,
      { role: 'assistant', content: JSON.stringify(dinner) },
      {
        role: 'user',
        content: `That dinner contains "${clash.word}", which this family must avoid (${toDiet(clash.allergy) ? 'diet' : 'allergy'}: ${clash.allergy}). Pick a different dinner with nothing related to ${clash.allergy} in any ingredient, sauce, step, garnish or shopping item, and do not write any word from "Words to avoid", not even to say it is left out. Buying a few items is fine.`,
      },
    ];
  }
  return 'unsafe';
}

type PlanContext = {
  supabase: SupabaseClient;
  userId: string;
  profile: Profile;
  allergies: string[];
  rules: AllergyRule[];
  eaters: Member[];
  past: PastDinner[];
};

/** Premium only. Read with the user's own login (they may read their own row). */
async function premiumCheck(ctx: PlanContext): Promise<Response | null> {
  const { data: ent, error } = await ctx.supabase
    .from('entitlements')
    .select('is_premium')
    .eq('user_id', ctx.userId)
    .maybeSingle<{ is_premium: boolean }>();
  if (error) {
    console.error('Could not check Premium', error);
    return reply(500, { error: 'Something went wrong. Please try again.' });
  }
  if (!ent?.is_premium) return reply(402, { error: 'The weekly planner is part of Premium.', limit: 'premium' });
  return null;
}

function avoidMessage(rules: AllergyRule[]): Anthropic.Beta.BetaMessageParam[] {
  const avoid = wordsToAvoid(rules);
  return avoid ? [{ role: 'user', content: `## Words to avoid (allergies)\n${avoid}` }] : [];
}

const TONIGHT = 'What should we have for dinner tonight?';

/**
 * Plan DAYS dinners: Premium only. A short outline first, then every recipe at the
 * same time. Each recipe gets the full allergy check; a night that can't be made
 * safe is left out. The plan is saved with the server key, so the app can't fake one.
 */
async function planWeek(ctx: PlanContext, decision: unknown, pantry: Pantry, days: number): Promise<Response> {
  const notPremium = await premiumCheck(ctx);
  if (notPremium) return notPremium;

  // Premium has no weekly limit, but a plan still counts toward the daily fair-use cap.
  // The scan just before it sends its decision, so scan + plan count as one.
  const use = await useAllowance(ctx.userId, decision, 'suggestion');
  if (!use.ok) return use.response;
  const failed = async (status: number, payload: unknown) => {
    await refundAllowance(ctx.userId, use.decision, 'suggestion');
    return reply(status, payload);
  };
  const base = userMessage(ctx.profile, ctx.allergies, ctx.eaters, pantry, [], ctx.past);

  // Step 1: the outline.
  let outline: Outline | 'refused' | null;
  try {
    outline = await askClaudeJson<Outline>(
      outlineSystem(days),
      OUTLINE_SCHEMA,
      4000,
      [{ role: 'user', content: base.replace(TONIGHT, `Plan our dinners for the next ${days} nights.`) }, ...avoidMessage(ctx.rules)],
      'low',
    );
  } catch (err) {
    console.error('Week plan: outline request failed', err);
    outline = null;
  }
  const nights = outline && outline !== 'refused' && Array.isArray(outline.dinners)
    ? outline.dinners.filter((d) => d && typeof d.name === 'string' && d.name.trim()).slice(0, days)
    : [];
  if (nights.length === 0) {
    console.error('Week plan: no usable outline', outline);
    return failed(502, { error: 'Could not plan your week right now. Please try again.' });
  }

  // Step 2: every recipe at once.
  const planList = nights.map((n, i) => `${i + 1}. ${n.name}: ${n.idea}`).join('\n');
  const results = await Promise.all(
    nights.map((night, i) =>
      safeDinner(
        [
          {
            role: 'user',
            content: base.replace(
              TONIGHT,
              `## Our dinner plan\n${planList}\n\nWrite the full recipe for night ${i + 1}: "${night.name}" (${night.idea}). Use our kitchen food the way the plan intends, and put only what this dinner needs from the shop in "buy".`,
            ),
          },
          ...avoidMessage(ctx.rules),
        ],
        ctx.rules,
      ),
    ),
  );
  const dinners = results.filter((r): r is SafeDinner => typeof r === 'object');
  if (dinners.length === 0) {
    const unsafe = results.includes('unsafe');
    return failed(unsafe ? 422 : 502, {
      error: unsafe
        ? "We couldn't plan dinners that are safe for your allergies this time. Please try again."
        : 'Could not plan your week right now. Please try again.',
    });
  }
  const shopping = mergeShopping(dinners as Dinner[], ctx.rules);

  const { data: saved, error: saveError } = await admin
    .from('meal_plans')
    .insert({ user_id: ctx.userId, dinners, shopping, pantry, decision_id: use.decision })
    .select('id, created_at')
    .single<{ id: string; created_at: string }>();
  if (saveError) {
    console.error('Could not save the meal plan', saveError);
    const missing = ['42P01', 'PGRST205', 'PGRST204', '42703'].includes(saveError.code ?? '');
    return failed(500, {
      error: missing ? 'The weekly planner needs its new SQL step in Supabase.' : 'Could not save your plan. Please try again.',
    });
  }
  return reply(200, { plan: { ...saved, dinners, shopping, checked: [], done: [] }, decision: use.decision });
}

type SavedPlan = {
  id: string;
  created_at: string;
  dinners: Dinner[];
  shopping: string[];
  checked: string[];
  done: number[];
  pantry: Pantry;
  decision_id: string | null;
};

/** Swap one night's dinner for something different, and rebuild the shopping list. */
async function swapPlanDay(ctx: PlanContext, planId: string, day: number): Promise<Response> {
  const notPremium = await premiumCheck(ctx);
  if (notPremium) return notPremium;

  const { data: plan, error } = await ctx.supabase
    .from('meal_plans')
    .select('*')
    .eq('id', planId)
    .maybeSingle<SavedPlan>();
  if (error || !plan) {
    if (error) console.error('Could not load the meal plan', error);
    return reply(404, { error: "We couldn't find that plan." });
  }
  if (!Array.isArray(plan.dinners) || day >= plan.dinners.length) return reply(400, { error: 'That day is not in the plan.' });

  // Counts toward the plan's own decision (up to 15 ideas), then the fair-use cap.
  const use = await useAllowance(ctx.userId, plan.decision_id, 'suggestion');
  if (!use.ok) return use.response;
  const failed = async (status: number, payload: unknown) => {
    await refundAllowance(ctx.userId, use.decision, 'suggestion');
    return reply(status, payload);
  };

  const pantry = (Array.isArray(plan.pantry) ? plan.pantry : []).filter((i) => !findAllergen(i.name, ctx.rules));
  const names = plan.dinners.map((d) => d.name);
  const others = names.filter((_, i) => i !== day).map((n) => `- ${n}`).join('\n');
  const question = userMessage(ctx.profile, ctx.allergies, ctx.eaters, pantry, names, ctx.past).replace(
    TONIGHT,
    `This is for night ${day + 1} of our dinner plan. The other nights are:\n${others || '- (none)'}\nPick something different from all of them. Put only what this dinner needs from the shop in "buy".`,
  );
  const result = await safeDinner([{ role: 'user', content: question }, ...avoidMessage(ctx.rules)], ctx.rules);
  if (result === 'failed') return failed(502, { error: 'Could not find another dinner right now. Please try again.' });
  if (result === 'unsafe') {
    return failed(422, { error: "We couldn't find another dinner that is safe for your allergies. Please try again." });
  }

  const dinners = plan.dinners.map((d, i) => (i === day ? (result as Dinner) : d));
  // Plans made before "buy" existed keep their old list, plus the new dinner's items.
  const shopping = dinners.every((d) => Array.isArray(d.buy))
    ? mergeShopping(dinners, ctx.rules)
    : [...new Set([...(plan.shopping ?? []), ...mergeShopping([result as Dinner], ctx.rules)])];
  const checked = (plan.checked ?? []).filter((c) => shopping.includes(c));
  const done = (plan.done ?? []).filter((d) => d !== day);

  const { error: saveError } = await admin
    .from('meal_plans')
    .update({ dinners, shopping, checked, done })
    .eq('id', plan.id)
    .eq('user_id', ctx.userId);
  if (saveError) {
    console.error('Could not save the swapped dinner', saveError);
    return failed(500, { error: 'Could not save the new dinner. Please try again.' });
  }
  return reply(200, { plan: { id: plan.id, created_at: plan.created_at, dinners, shopping, checked, done } });
}
