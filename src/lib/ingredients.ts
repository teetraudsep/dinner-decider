import { FunctionsHttpError } from '@supabase/supabase-js';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { supabase } from '@/lib/supabase';

/** One food item, as shown on the Confirm screen. */
export type Ingredient = { name: string; qty: string; maybe?: boolean };

/** A photo the user took or picked, still on the phone. */
export type LocalPhoto = { uri: string; width?: number; height?: number };

const BUCKET = 'pantry-photos';

/** At most this many photos per scan (the Edge Function enforces it too). */
export const MAX_PHOTOS = 10;

/** Claude scales photos down to about this size anyway, so we send no more. */
const LONG_EDGE = 1568;

/**
 * Shrink a photo so its longest side is at most LONG_EDGE pixels and save it as
 * JPEG. This also turns iPhone HEIC photos into JPEG, which the server needs.
 */
async function shrinkToJpeg(photo: LocalPhoto): Promise<string> {
  const context = ImageManipulator.manipulate(photo.uri);
  const { width = 0, height = 0 } = photo;
  if (width > LONG_EDGE || height > LONG_EDGE || !width || !height) {
    context.resize(width >= height ? { width: LONG_EDGE, height: null } : { width: null, height: LONG_EDGE });
  }
  const image = await context.renderAsync();
  const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7 });
  return result.uri;
}

/**
 * Upload one photo to the private `pantry-photos` bucket, inside the user's
 * own folder (storage rules only allow that folder). Returns its storage path.
 */
export async function uploadPhoto(userId: string, photo: LocalPhoto): Promise<string> {
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;

  // Shrink it, then read the file from the phone as raw bytes.
  const uri = await shrinkToJpeg(photo);
  const body = await (await fetch(uri)).arrayBuffer();

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, body, { contentType: 'image/jpeg' });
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
