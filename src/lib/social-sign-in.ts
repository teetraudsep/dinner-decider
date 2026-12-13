import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import { supabase } from '@/lib/supabase';

export type SocialProvider = 'google' | 'facebook';

/**
 * Where Google/Facebook send people back after they say "yes".
 * - In a real build: dinnerdecider://auth-callback
 * - In Expo Go:      exp://<your PC's address>:8081/--/auth-callback
 * Both must be allowed in Supabase → Authentication → URL Configuration → Redirect URLs.
 */
export const redirectTo = Linking.createURL('auth-callback');

/**
 * Sign in with Google or Facebook through Supabase.
 * Opens a secure in-app browser, the person signs in there, and Supabase hands
 * the app a session. Works in Expo Go and in real builds, with no extra packages.
 *
 * Returns false if the person closed the browser without signing in.
 */
export async function signInWithProvider(provider: SocialProvider) {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo,
      skipBrowserRedirect: true,
      // Facebook only shares the email address when asked for it.
      scopes: provider === 'facebook' ? 'email' : undefined,
    },
  });
  if (error) throw error;

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') return false;

  await createSessionFromUrl(result.url);
  return true;
}

/**
 * Read the sign-in tokens Supabase put in the return address and sign in with them.
 * Also used if the phone opens the app via the return address directly.
 */
export async function createSessionFromUrl(url: string) {
  const params = readParams(url);

  if (params.error || params.error_description) {
    throw new Error(params.error_description || params.error);
  }
  if (!params.access_token || !params.refresh_token) return;

  const { error } = await supabase.auth.setSession({
    access_token: params.access_token,
    refresh_token: params.refresh_token,
  });
  if (error) throw error;
}

/** Supabase puts the values after "#" (and errors sometimes after "?"). */
function readParams(url: string) {
  const out: Record<string, string> = {};
  const [beforeHash, hash = ''] = url.split('#');
  const query = beforeHash.split('?')[1] ?? '';
  for (const part of [query, hash]) {
    new URLSearchParams(part).forEach((value, key) => {
      out[key] = value;
    });
  }
  return out;
}
