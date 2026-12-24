import { useQueryClient } from '@tanstack/react-query';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { api, refreshOnce, setLoggedOutHandler, unwrap, type Schemas } from './lib/api';
import { loadJson, remove, saveJson } from './lib/storage';
import { forgetPush } from './lib/usePush';
import { getRefreshToken, setAccessToken, setRefreshToken } from './lib/tokens';

type Me = Schemas['MeOut'];

interface Auth {
  ready: boolean;
  user: Me | null;
  signIn: (login: Schemas['LoginOut']) => Promise<void>;
  setUser: (user: Me) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<Auth | null>(null);
const ME_KEY = 'me';
// A copy of the user's own details (phone shown only as last 4 digits), so the app opens without internet.
const isMe = (value: unknown): value is Me => typeof value === 'object' && value !== null && 'id' in value && 'profile_complete' in value;

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [ready, setReady] = useState(false);
  const [user, setUserState] = useState<Me | null>(null);
  const setUser = useCallback((next: Me) => {
    setUserState(next);
    void saveJson(ME_KEY, next);
  }, []);

  const clear = useCallback(() => {
    setAccessToken(null);
    setUserState(null);
    void remove(ME_KEY);
    client.clear();
  }, [client]);

  useEffect(() => {
    setLoggedOutHandler(clear);
    void (async () => {
      if (await getRefreshToken()) {
        // Offline at start: the token may still be good, so open with the saved details.
        // A 401 from the server logs out through the handler above.
        const saved = await loadJson(ME_KEY, isMe);
        // Someone who logged in before goes straight to the main page; the check below runs behind it.
        if (saved) {
          setUserState(saved);
          setReady(true);
        }
        const ok = await refreshOnce();
        if (ok) {
          try {
            setUser(await unwrap(api.GET('/me')));
          } catch {
            /* the screens show their own offline state */
          }
        }
      }
      setReady(true);
    })();
    return () => setLoggedOutHandler(null);
  }, [clear, setUser]);

  const signIn = useCallback(async (login: Schemas['LoginOut']) => {
    setAccessToken(login.tokens.access_token);
    await setRefreshToken(login.tokens.refresh_token);
    setUser(login.user);
  }, [setUser]);

  const signOut = useCallback(async () => {
    await forgetPush();
    const token = await getRefreshToken();
    if (token) {
      try {
        await api.POST('/auth/logout', { body: { refresh_token: token } });
      } catch {
        /* offline: the token expires by itself */
      }
    }
    await setRefreshToken(null);
    clear();
  }, [clear]);

  const value = useMemo(() => ({ ready, user, signIn, setUser, signOut }), [ready, user, signIn, setUser, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): Auth {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
