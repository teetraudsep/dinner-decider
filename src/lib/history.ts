import type { Dinner } from '@/lib/dinner';
import { dinnerPhotoUrls } from '@/lib/dinner-photo';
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
  /** Hearted as a favourite (Premium). */
  favorite: boolean;
  /** A link to the family's own photo of this dinner, or null. */
  photoUrl: string | null;
};

export type Rating = { stars: number; tags: string[]; note: string };

type Row = {
  id: string;
  name: string;
  stars: number | null;
  tags: string[];
  note: string;
  cooked_at: string;
  favorite?: boolean;
  photo_path?: string | null;
};

const BASE_COLUMNS = 'id, name, stars, tags, note, cooked_at';
/** Newest columns first: databases that haven't run every SQL step fall back to fewer. */
const COLUMN_SETS = [`${BASE_COLUMNS}, favorite, photo_path`, `${BASE_COLUMNS}, favorite`, BASE_COLUMNS];

/** True if a newer SQL step hasn't been run yet (a missing column). */
const missingColumn = (e: { message?: string } | null) => !!e && /favorite|photo_path/.test(e.message ?? '');

/** Run a query with the newest columns this database has. */
async function withColumns<T>(
  query: (columns: string) => PromiseLike<{ data: T | null; error: { message?: string } | null }>,
): Promise<T | null> {
  let result = await query(COLUMN_SETS[0]);
  for (const columns of COLUMN_SETS.slice(1)) {
    if (!missingColumn(result.error)) break;
    result = await query(columns);
  }
  if (result.error) throw result.error;
  return result.data;
}

/** Add a link to each dinner's own photo. */
async function withPhotos(rows: Row[]): Promise<CookedDinner[]> {
  const links = await dinnerPhotoUrls(rows.flatMap((r) => (r.photo_path ? [r.photo_path] : [])));
  return rows.map((r) => fromRow(r, r.photo_path ? (links.get(r.photo_path) ?? null) : null));
}

const fromRow = (r: Row, photoUrl: string | null): CookedDinner => ({
  id: r.id,
  name: r.name,
  stars: r.stars,
  tags: r.tags,
  note: r.note,
  cookedAt: new Date(r.cooked_at),
  favorite: r.favorite ?? false,
  photoUrl,
});

/** Save that the family cooked this dinner (not rated yet). Returns the new row's id. */
export async function saveCookedDinner(dinner: Dinner): Promise<string> {
  const { data, error } = await supabase
    .from('cooked_dinners')
    // ownPhotoUrl is a short-lived link that only the app uses, so it isn't saved.
    .insert({ name: dinner.name.trim().slice(0, 200), recipe: { ...dinner, ownPhotoUrl: undefined } })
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
  const row = await withColumns((columns) =>
    supabase.from('cooked_dinners').select(columns).eq('id', id).maybeSingle<Row>(),
  );
  return row ? (await withPhotos([row]))[0] : null;
}

/** The latest dinners, newest first (row-level security returns only the user's own). */
export async function listCookedDinners(limit = 50): Promise<CookedDinner[]> {
  const rows = await withColumns((columns) =>
    supabase
      .from('cooked_dinners')
      .select(columns)
      .order('cooked_at', { ascending: false })
      .limit(limit)
      .returns<Row[]>(),
  );
  return withPhotos(rows ?? []);
}

/** Thrown when a free user tries to heart a dinner. */
export class FavoritesNeedPremiumError extends Error {
  constructor() {
    super('Favourites are part of Premium.');
    this.name = 'FavoritesNeedPremiumError';
  }
}

/** Heart or un-heart a past dinner. The database only lets Premium users heart one. */
export async function setFavorite(id: string, favorite: boolean): Promise<void> {
  const { error } = await supabase.from('cooked_dinners').update({ favorite }).eq('id', id);
  if (error) {
    if (/part of Premium/.test(error.message)) throw new FavoritesNeedPremiumError();
    throw error;
  }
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
