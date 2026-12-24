import type { ApiPaths } from '@maatusanthai/shared';
import createClient from 'openapi-fetch';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { API_URL } from './env';

/**
 * Staff session. The access token lives only in memory. The refresh token is kept in sessionStorage,
 * so closing the browser tab logs the staff member out.
 */
const REFRESH_KEY = 'ms_admin_refresh';

export interface StaffInfo {
  id: number;
  email: string;
  name: string;
  role: 'moderator' | 'super_admin';
}

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
/** Set by AuthProvider: shows the login page when the session has ended. */
let onSessionEnd: () => void = () => undefined;

/** A refresh token works only once, so everyone who needs a new one waits for the same request. */
function refreshTokens(): Promise<boolean> {
  refreshing ??= requestTokens().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function requestTokens(): Promise<boolean> {
  const token = sessionStorage.getItem(REFRESH_KEY);
  if (!token) return false;
  const response = await fetch(`${API_URL}/admin/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: token }),
  }).catch(() => null);
  // No connection: keep the token, so the next try can still use it.
  if (!response) return false;
  if (!response.ok) {
    sessionStorage.removeItem(REFRESH_KEY);
    accessToken = null;
    return false;
  }
  const body = (await response.json()) as { access_token: string; refresh_token: string };
  accessToken = body.access_token;
  sessionStorage.setItem(REFRESH_KEY, body.refresh_token);
  return true;
}

/** fetch that adds the token and refreshes it once when the API answers 401. */
async function authFetch(input: Request): Promise<Response> {
  const retry = input.clone();
  if (accessToken) input.headers.set('Authorization', `Bearer ${accessToken}`);
  const response = await fetch(input);
  if (response.status !== 401 || input.url.includes('/admin/auth/')) return response;
  if (!(await refreshTokens())) {
    if (!sessionStorage.getItem(REFRESH_KEY)) onSessionEnd();
    return response;
  }
  retry.headers.set('Authorization', `Bearer ${accessToken ?? ''}`);
  return fetch(retry);
}

export const api = createClient<ApiPaths>({ baseUrl: API_URL, fetch: authFetch });

interface Auth {
  staff: StaffInfo | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  restore: () => Promise<void>;
}

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [staff, setStaff] = useState<StaffInfo | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    onSessionEnd = () => setStaff(null);
    return () => {
      onSessionEnd = () => undefined;
    };
  }, []);

  const loadMe = useCallback(async () => {
    const { data } = await api.GET('/admin/auth/me');
    setStaff(data ? (data as StaffInfo) : null);
  }, []);

  const restore = useCallback(async () => {
    if (sessionStorage.getItem(REFRESH_KEY) && (await refreshTokens())) await loadMe();
    setReady(true);
  }, [loadMe]);

  const login = useCallback(async (email: string, password: string) => {
    const { data } = await api.POST('/admin/auth/login', { body: { email, password } });
    if (!data) return false;
    accessToken = data.tokens.access_token;
    sessionStorage.setItem(REFRESH_KEY, data.tokens.refresh_token);
    setStaff(data.staff as StaffInfo);
    return true;
  }, []);

  const logout = useCallback(async () => {
    const token = sessionStorage.getItem(REFRESH_KEY);
    if (token) await api.POST('/admin/auth/logout', { body: { refresh_token: token } });
    sessionStorage.removeItem(REFRESH_KEY);
    accessToken = null;
    setStaff(null);
  }, []);

  const value = useMemo(() => ({ staff, ready, login, logout, restore }), [staff, ready, login, logout, restore]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): Auth {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
