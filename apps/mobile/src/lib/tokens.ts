import * as Keychain from 'react-native-keychain';

/** The refresh token lives in the Android Keystore through Keychain. The access token stays in memory. */
const SERVICE = 'maatusanthai.refresh';
let accessToken: string | null = null;

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export async function getRefreshToken(): Promise<string | null> {
  const saved = await Keychain.getGenericPassword({ service: SERVICE });
  return saved ? saved.password : null;
}

export async function setRefreshToken(token: string | null): Promise<void> {
  if (token === null) await Keychain.resetGenericPassword({ service: SERVICE });
  else await Keychain.setGenericPassword('refresh', token, { service: SERVICE });
}
