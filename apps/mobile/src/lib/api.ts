import type { ApiComponents, ApiPaths } from '@maatusanthai/shared';
import createClient from 'openapi-fetch';

import { API_URL } from '../config';
import { getAccessToken, getRefreshToken, setAccessToken, setRefreshToken } from './tokens';

export type Schemas = ApiComponents['schemas'];

/** An API answer that is not a success, with the error code from `{code, message, details}`. */
export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: unknown = null,
  ) {
    super(code);
  }
}

let refreshing: Promise<boolean> | null = null;
let onLoggedOut: (() => void) | null = null;

/** Called when the refresh token no longer works, so the app can show the login screen. */
export function setLoggedOutHandler(handler: (() => void) | null): void {
  onLoggedOut = handler;
}

async function refreshTokens(): Promise<boolean> {
  const token = await getRefreshToken();
  if (!token) return false;
  let response: Response;
  try {
    response = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: token }),
    });
  } catch {
    return false; // offline: keep the refresh token for later
  }
  if (!response.ok) {
    if (response.status === 401) {
      await setRefreshToken(null);
      setAccessToken(null);
      onLoggedOut?.();
    }
    return false;
  }
  const body = (await response.json()) as { access_token: string; refresh_token: string };
  setAccessToken(body.access_token);
  await setRefreshToken(body.refresh_token);
  return true;
}

export function refreshOnce(): Promise<boolean> {
  refreshing ??= refreshTokens().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function authFetch(input: Request): Promise<Response> {
  const retry = input.clone();
  const token = getAccessToken();
  if (token) input.headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(input);
  if (response.status !== 401 || input.url.includes('/auth/')) return response;
  if (!(await refreshOnce())) return response;
  retry.headers.set('Authorization', `Bearer ${getAccessToken() ?? ''}`);
  return fetch(retry);
}

export const api = createClient<ApiPaths>({ baseUrl: API_URL, fetch: authFetch });

interface FetchResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

function readError(error: unknown): { code: string; details: unknown } {
  if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string') {
    return { code: error.code, details: 'details' in error ? error.details : null };
  }
  return { code: 'error', details: null };
}

/** Data, or a thrown ApiFailure. A network failure is thrown as code "offline". */
export async function unwrap<T>(request: Promise<FetchResult<T>>): Promise<T> {
  let result: FetchResult<T>;
  try {
    result = await request;
  } catch {
    throw new ApiFailure(0, 'offline');
  }
  const { data, error, response } = result;
  if (error !== undefined || (data === undefined && response.status !== 204)) {
    const { code, details } = readError(error);
    throw new ApiFailure(response.status, code, details);
  }
  return data as T;
}

/** A change to the user's own details in which nothing is changed yet. */
export const NO_ME_CHANGES: Schemas['MePatchIn'] = { account_type: null, alternate_phone: null, language: null, location: null, name: null };

/** The API's patch types list every field; send null for the ones not changed. */
export function patch<T extends object>(empty: T, changes: Partial<T>): T {
  return { ...empty, ...changes };
}
