import AsyncStorage from '@react-native-async-storage/async-storage';

/** Small typed values kept on the phone. Never tokens: those are in tokens.ts. */
export async function loadJson<T>(key: string, isValid: (value: unknown) => value is T): Promise<T | null> {
  const raw = await AsyncStorage.getItem(key);
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return isValid(value) ? value : null;
  } catch {
    return null;
  }
}

export async function saveJson(key: string, value: unknown): Promise<void> {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

export async function remove(key: string): Promise<void> {
  await AsyncStorage.removeItem(key);
}
