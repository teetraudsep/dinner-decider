import { FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';

/** One food item, as shown on the Confirm screen. */
export type Ingredient = { name: string; qty: string; maybe?: boolean };

/** A photo the user took or picked, still on the phone. */
export type LocalPhoto = { uri: string; mimeType?: string | null };

const BUCKET = 'pantry-photos';

/** At most this many photos per scan (the Edge Function enforces it too). */
export const MAX_PHOTOS = 10;

/**
 * Upload one photo to the private `pantry-photos` bucket, inside the user's
 * own folder (storage rules only allow that folder). Returns its storage path.
 */
export async function uploadPhoto(userId: string, photo: LocalPhoto): Promise<string> {
  const isPng = photo.mimeType === 'image/png';
  const contentType = isPng ? 'image/png' : 'image/jpeg';
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${isPng ? 'png' : 'jpg'}`;
  const path = `${userId}/${name}`;

  // Read the file from the phone as raw bytes.
  const body = await (await fetch(photo.uri)).arrayBuffer();

  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType });
  if (error) throw error;
  return path;
}

/**
 * Ask the `detect-ingredients` Edge Function which food is in the uploaded photos.
 * Claude is called there, on the server: the app never sees the Anthropic key.
 */
export async function detectIngredients(paths: string[]): Promise<Ingredient[]> {
  const { data, error } = await supabase.functions.invoke<{ ingredients: Ingredient[] }>(
    'detect-ingredients',
    { body: { paths } },
  );

  if (error) {
    // The function sends a friendly message in its JSON body; show that if we can.
    if (error instanceof FunctionsHttpError) {
      const body = await error.context.json().catch(() => null);
      if (body?.error) throw new Error(body.error);
    }
    throw new Error('Could not read the photos right now. Please try again.');
  }
  return data?.ingredients ?? [];
}
