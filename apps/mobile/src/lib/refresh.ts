import { focusManager } from '@tanstack/react-query';
import { AppState } from 'react-native';

/** How often an open screen asks the server for changes. Nothing is asked while the app is in the background. */
export const REFRESH_MS = 30_000;

/** Tells the data library when the app comes back to the front, so it refreshes then and rests otherwise. */
export function watchAppState(): () => void {
  const subscription = AppState.addEventListener('change', (state) => focusManager.setFocused(state === 'active'));
  return () => subscription.remove();
}
