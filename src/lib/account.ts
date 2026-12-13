import AsyncStorage from '@react-native-async-storage/async-storage';

import { functionError } from '@/lib/allowance';
import { supabase } from '@/lib/supabase';

/**
 * Delete the signed-in user's account: their photos, all their saved data and
 * their login. Done by the `delete-account` Edge Function on the server.
 * Signs out afterwards.
 */
export async function deleteAccount(userId: string): Promise<void> {
  const { error } = await supabase.functions.invoke('delete-account', { method: 'POST' });
  if (error) throw await functionError(error, 'Could not delete your account right now. Please try again.');
  await AsyncStorage.removeItem(consentKey(userId)).catch(() => {});
  // The login no longer exists on the server; clear it on this phone too.
  await supabase.auth.signOut({ scope: 'local' });
}

// ---- Consent to send photos and food details to the AI (Claude) ----
//
// Apple asks apps to say clearly what personal data goes to a third-party AI,
// and to get the user's OK first (App Store guideline 5.1.2(i)). We ask once,
// before the first photo or ingredient list is sent, and remember the answer on
// this phone.

const consentKey = (userId: string) => `ai-consent:${userId}`;

export async function hasAiConsent(userId: string): Promise<boolean> {
  return (await AsyncStorage.getItem(consentKey(userId)).catch(() => null)) !== null;
}

export async function giveAiConsent(userId: string): Promise<void> {
  await AsyncStorage.setItem(consentKey(userId), new Date().toISOString());
}
