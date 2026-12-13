import * as Linking from 'expo-linking';
import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';

import { createSessionFromUrl } from '@/lib/social-sign-in';

/**
 * Return address for Google/Facebook sign-in.
 * Normally the in-app browser catches it and this screen never shows. If the phone
 * opens the app via the link instead, finish signing in here, then go Home.
 */
export default function AuthCallback() {
  const url = Linking.useLinkingURL();
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!url) return;
    createSessionFromUrl(url)
      .catch(() => {})
      .finally(() => setDone(true));
  }, [url]);

  return done || !url ? <Redirect href="/" /> : null;
}
