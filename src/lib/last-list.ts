import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Ingredient } from '@/lib/ingredients';

/**
 * The last ingredient list from the Confirm screen (with edits and ★ must-use marks),
 * so going back by mistake doesn't lose it and doesn't need a new scan.
 *
 * Kept in memory and on the phone (AsyncStorage), so it also survives the app closing.
 * It's only for the person who made it, and only for a few hours. Cleared once they
 * pick a dinner to cook or plan their week.
 */
type LastList = { userId: string; items: Ingredient[]; savedAt: number };

const KEY = 'last-ingredient-list';
/** After this long the fridge has probably changed: start fresh. */
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

let current: LastList | null = null;

const fresh = (list: LastList | null, userId: string) =>
  list && list.userId === userId && list.items.length > 0 && Date.now() - list.savedAt < MAX_AGE_MS
    ? list.items
    : null;

/** The saved list for this user, read from the phone if needed. Null if there's none. */
export async function loadLastList(userId: string): Promise<Ingredient[] | null> {
  if (!current) {
    try {
      const raw = await AsyncStorage.getItem(KEY);
      current = raw ? (JSON.parse(raw) as LastList) : null;
    } catch {
      current = null;
    }
  }
  return fresh(current, userId);
}

/** Same as loadLastList, but only from memory (after loadLastList or saveLastList). */
export function getLastList(userId: string): Ingredient[] | null {
  return fresh(current, userId);
}

/** Remember the list as it is now. An empty list clears it. */
export function saveLastList(userId: string, items: Ingredient[]) {
  if (items.length === 0) return clearLastList();
  current = { userId, items, savedAt: Date.now() };
  AsyncStorage.setItem(KEY, JSON.stringify(current)).catch(() => {});
}

export function clearLastList() {
  current = null;
  AsyncStorage.removeItem(KEY).catch(() => {});
}
