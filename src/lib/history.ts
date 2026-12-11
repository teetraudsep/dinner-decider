import type { Dinner } from '@/lib/dinner';
import { supabase } from '@/lib/supabase';

/** One dinner the family cooked. Mirrors the `cooked_dinners` table. */
export type CookedDinner = {
  id: string;
  name: string;
  /** 1 to 5, or null if not rated yet. */
  stars: number | null;
  tags: string[];
  note: string;
  cookedAt: Date;
};

export type Rating = { stars: number; tags: string[]; note: string };

type Row = {
  id: string;
  name: string;
  stars: number | null;
  tags: string[];
  note: string;
  cooked_at: string;
};

const COLUMNS = 'id, name, stars, tags, note, cooked_at';

const fromRow = (r: Row): CookedDinner => ({
  id: r.id,
  name: r.name,
  stars: r.stars,
  tags: r.tags,
  note: r.note,
  cookedAt: new Date(r.cooked_at),
});

/** Save that the family cooked this dinner (not rated yet). Returns the new row's id. */
export async function saveCookedDinner(dinner: Dinner): Promise<string> {
  const { data, error } = await supabase
    .from('cooked_dinners')
    .insert({ name: dinner.name.trim().slice(0, 200), recipe: dinner })
    .select('id')
    .single<{ id: string }>();
  if (error) throw error;
  return data.id;
}

/** Add the stars, tags and note to a cooked dinner. */
export async function rateDinner(id: string, rating: Rating): Promise<void> {
  const { error } = await supabase
    .from('cooked_dinners')
    .update({
      stars: rating.stars,
      tags: rating.tags,
      note: rating.note.trim().slice(0, 500),
      rated_at: new Date().toISOString(),
    })
    .eq('id', id);
  if (error) throw error;
}

export async function getCookedDinner(id: string): Promise<CookedDinner | null> {
  const { data, error } = await supabase
    .from('cooked_dinners')
    .select(COLUMNS)
    .eq('id', id)
    .maybeSingle<Row>();
  if (error) throw error;
  return data ? fromRow(data) : null;
}

/** The latest dinners, newest first (row-level security returns only the user's own). */
export async function listCookedDinners(limit = 50): Promise<CookedDinner[]> {
  const { data, error } = await supabase
    .from('cooked_dinners')
    .select(COLUMNS)
    .order('cooked_at', { ascending: false })
    .limit(limit)
    .returns<Row[]>();
  if (error) throw error;
  return (data ?? []).map(fromRow);
}

/** "Today", "Yesterday", "Mon", or "3 Dec" for older dinners. */
export function whenText(date: Date, now = new Date()): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(date)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return date.toLocaleDateString(undefined, { weekday: 'short' });
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** A friendly message for a failed history request. */
export function historyErrorText(e: unknown): string {
  const msg = (e as { message?: string }).message ?? String(e);
  if (/cooked_dinners/.test(msg) && /(does not exist|could not find)/i.test(msg)) {
    return 'The dinners table is missing. Run the cooked_dinners SQL from supabase/migrations in the Supabase SQL Editor.';
  }
  return msg;
}

// Each chosen dinner is saved once, even if the Rate screen opens twice.
const saving = new WeakMap<Dinner, Promise<string>>();

/** Save the chosen dinner as cooked (once), and return its row id. */
export function markCooked(dinner: Dinner): Promise<string> {
  let id = saving.get(dinner);
  if (!id) {
    id = saveCookedDinner(dinner);
    // If it failed, let the next try save it again.
    id.catch(() => saving.delete(dinner));
    saving.set(dinner, id);
  }
  return id;
}
