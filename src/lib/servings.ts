import type { Dinner } from '@/lib/dinner';

/** The servings stepper on the Suggestion screen goes from 1 to this. */
export const MAX_SERVES = 12;

// Words right after a number that mean "this is an amount to scale" in a cooking step.
// Steps also hold times and temperatures ("bake 20 min at 200 °C"), which must never change.
const MEASURES = [
  'g', 'gram', 'grams', 'kg', 'kilo', 'kilos', 'kilogram', 'kilograms',
  'mg', 'ml', 'millilitre', 'millilitres', 'milliliter', 'milliliters', 'dl', 'cl',
  'l', 'litre', 'litres', 'liter', 'liters',
  'tsp', 'teaspoon', 'teaspoons', 'tbsp', 'tablespoon', 'tablespoons',
  'cup', 'cups', 'oz', 'ounce', 'ounces', 'lb', 'lbs', 'pound', 'pounds',
  'clove', 'cloves', 'egg', 'eggs', 'can', 'cans', 'tin', 'tins', 'handful', 'handfuls',
  'pinch', 'slice', 'slices', 'piece', 'pieces', 'fillet', 'fillets',
];

// Shop sizes that don't grow with the number of people: one bottle of soy sauce (or one
// bag of rice) is still enough for six. Times, temperatures and sizes never change either.
const PACKAGE = /^\s*(?:(?:small|large|big|medium|mini)\s+)?(?:bottle|jar|tube|bulb|bag|pack|packet|box|bunch)(?:s|es)?\b/i;
const KEEP = [
  'min', 'mins', 'minute', 'minutes', 'hour', 'hours', 'hr', 'hrs', 'sec', 'seconds',
  '°', '°c', '°f', 'c', 'f', 'degrees', 'cm', 'mm', 'inch', 'inches', 'x', '%',
];

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };

// A number: "2", "1.5", "0,5", "1/2", "1 1/2", "½", "1½".
const NUM = String.raw`\d+\s+\d+\/\d+|\d+\/\d+|\d+[½¼¾⅓⅔]|\d+(?:[.,]\d+)?|[½¼¾⅓⅔]`;
// A number or a range ("2-3"), then the word after it ("tbsp").
const AMOUNT = new RegExp(String.raw`(${NUM})(?:\s*([-–])\s*(${NUM}))?(\s*)([^\s\d,.;:()·]*)`, 'g');

function parse(text: string): number {
  const t = text.trim();
  const mixed = t.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const frac = t.match(/^(\d+)\/(\d+)$/);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  const glyph = t.match(/^(\d*)([½¼¾⅓⅔])$/);
  if (glyph) return Number(glyph[1] || 0) + FRACTIONS[glyph[2]];
  return Number(t.replace(',', '.'));
}

/** A tidy amount: 380 not 375, 2½ not 2.5, never 0. */
function format(value: number, unit: string): string {
  const big = /^(g|grams?|ml|millilit(?:re|er)s?)$/i.test(unit);
  if (big && value >= 1000) return String(Math.round(value / 50) * 50);
  if (big && value >= 100) return String(Math.round(value / 10) * 10);
  if (value >= 10) return String(Math.round(value));
  const quarters = Math.max(1, Math.round(value * 4));
  const whole = Math.floor(quarters / 4);
  const part = ['', '¼', '½', '¾'][quarters % 4];
  return whole === 0 ? part : `${whole}${part}`;
}

/**
 * Multiply the amounts in one line of text.
 * `measuredOnly`: only numbers followed by a measure ("2 tbsp"), for cooking steps.
 */
export function scaleText(text: string, factor: number, measuredOnly = false): string {
  if (factor === 1) return text;
  return text.replace(AMOUNT, (match, num: string, dash: string | undefined, num2: string | undefined, space: string, word: string, offset: number) => {
    // Leave "step 2", "night 3" and numbers glued to letters ("5x", "B12") alone.
    const before = text.slice(Math.max(0, offset - 1), offset);
    if (/[A-Za-z]/.test(before)) return match;
    const unit = word.toLowerCase();
    if (KEEP.includes(unit) || unit.startsWith('°')) return match;
    if (PACKAGE.test(text.slice(offset + num.length))) return match;
    if (measuredOnly && !MEASURES.includes(unit)) return match;
    const value = parse(num);
    if (!Number.isFinite(value) || value === 0) return match;
    const first = format(value * factor, unit);
    if (!num2) return `${first}${space}${word}`;
    const value2 = parse(num2);
    if (!Number.isFinite(value2)) return match;
    return `${first}${dash}${format(value2 * factor, unit)}${space}${word}`;
  });
}

/**
 * The same dinner, with amounts changed to feed `serves` people.
 * The ingredient list and the shopping list scale fully; in the steps only measured
 * amounts change, so cooking times and oven temperatures stay as Claude wrote them.
 */
export function scaleDinner(dinner: Dinner, serves: number): Dinner {
  if (!dinner.serves || serves === dinner.serves) return dinner;
  const factor = serves / dinner.serves;
  // "Nothing to buy." has no numbers, so it is left as it is.
  return {
    ...dinner,
    serves,
    uses: scaleText(dinner.uses, factor),
    toBuy: scaleText(dinner.toBuy, factor),
    ...(dinner.buy ? { buy: dinner.buy.map((item) => scaleText(item, factor)) } : {}),
    steps: dinner.steps.map((step) => scaleText(step, factor, true)),
  };
}
