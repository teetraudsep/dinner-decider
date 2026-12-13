import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { disconnectPurchases } from '@/lib/purchases';
import { supabase } from '@/lib/supabase';

type AuthState = {
  session: Session | null;
  /** True until we know whether someone is signed in. */
  loading: boolean;
};

const AuthContext = createContext<AuthState>({ session: null, loading: true });

/** Tracks who is signed in and makes it available to every screen. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ session: null, loading: true });

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setState({ session: data.session, loading: false });
    });

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setState({ session, loading: false });
      // A purchase must never end up on the wrong account.
      if (!session) disconnectPurchases();
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
