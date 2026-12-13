import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Alert, Linking } from 'react-native';

import { supabase } from '@/lib/supabase';

/**
 * Your own photo of a dinner you cooked. One per dinner: it is saved as
 * dinner-photos/<user id>/<dinner id>.jpg, so a new photo replaces the old one.
 * The bucket is private; the app shows photos through short-lived signed links.
 */
const BUCKET = 'dinner-photos';

/** Big enough for a phone screen, small enough to be about 150-200 KB. */
const LONG_EDGE = 1080;
const QUALITY = 0.6;

/** Signed links last an hour; screens ask for new ones each time they load. */
const LINK_SECONDS = 60 * 60;

const PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: 'images',
  quality: 0.8,
  preferredAssetRepresentationMode:
    ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
};

type Picked = { uri: string; width: number; height: number };

function askForSettings(what: string) {
  Alert.alert(`Allow ${what}`, `You can turn on ${what} access for Dinner Decider in Settings.`, [
    { text: 'Not now', style: 'cancel' },
    { text: 'Open Settings', onPress: () => Linking.openSettings() },
  ]);
}

/** Open the camera or the photo library. Null if the user cancels or says no. */
export async function pickDinnerPhoto(from: 'camera' | 'library'): Promise<Picked | null> {
  if (from === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      askForSettings('camera');
      return null;
    }
  } else {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      askForSettings('photo library');
      return null;
    }
  }
  const result =
    from === 'camera'
      ? await ImagePicker.launchCameraAsync(PICKER_OPTIONS)
      : await ImagePicker.launchImageLibraryAsync(PICKER_OPTIONS);
  if (result.canceled || !result.assets[0]) return null;
  const { uri, width, height } = result.assets[0];
  return { uri, width, height };
}

/** Shrink to at most LONG_EDGE pixels and save as JPEG (also turns HEIC into JPEG). */
async function shrink(photo: Picked): Promise<ArrayBuffer> {
  const context = ImageManipulator.manipulate(photo.uri);
  const { width, height } = photo;
  if (!width || !height || width > LONG_EDGE || height > LONG_EDGE) {
    context.resize(width >= height ? { width: LONG_EDGE, height: null } : { width: null, height: LONG_EDGE });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: QUALITY });
  return (await fetch(saved.uri)).arrayBuffer();
}

/**
 * Save this photo as the dinner's photo (replacing any old one) and return a
 * link to show it. `dinnerId` is the cooked_dinners row.
 */
export async function saveDinnerPhoto(userId: string, dinnerId: string, photo: Picked): Promise<string> {
  const path = `${userId}/${dinnerId}.jpg`;
  const body = await shrink(photo);
  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(path, body, { contentType: 'image/jpeg', upsert: true });
  if (uploadError) throw uploadError;

  const { error } = await supabase.from('cooked_dinners').update({ photo_path: path }).eq('id', dinnerId);
  if (error) throw error;

  const url = await dinnerPhotoUrls([path]);
  const link = url.get(path);
  if (!link) throw new Error('The photo was saved but could not be shown. Please try again.');
  return link;
}

/** Signed links for these photo paths (path → link). Missing photos are left out. */
export async function dinnerPhotoUrls(paths: string[]): Promise<Map<string, string>> {
  const links = new Map<string, string>();
  if (paths.length === 0) return links;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, LINK_SECONDS);
  if (error) {
    console.warn('Could not load dinner photos', error);
    return links;
  }
  for (const item of data ?? []) {
    if (item.path && item.signedUrl && !item.error) links.set(item.path, item.signedUrl);
  }
  return links;
}

/** A friendly message for a failed photo upload. */
export function photoErrorText(e: unknown): string {
  const msg = (e as { message?: string }).message ?? String(e);
  if (/bucket not found|photo_path/i.test(msg)) {
    return 'Dinner photos need their SQL step in Supabase first (add_dinner_photos).';
  }
  if (/network|fetch/i.test(msg)) return 'Check your internet connection and try again.';
  return msg;
}
