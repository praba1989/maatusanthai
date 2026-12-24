import { useEffect } from 'react';

import { getPushClient } from '../adapters/push';
import { api } from './api';
import { destinationFor, type Destination } from './routing';

let sentToken: string | null = null;

/** Before logout: this phone must not get the messages of the person who left. */
export async function forgetPush(): Promise<void> {
  const token = sentToken;
  sentToken = null;
  if (!token) return;
  try {
    await api.POST('/me/device-tokens/remove', { body: { token, platform: 'android' } });
  } catch {
    /* offline: the next login on this phone takes the token over */
  }
}

/** Sends this phone's push token to the server after login, and opens the right screen when a push is tapped. */
export function usePush(loggedIn: boolean, go: (to: Destination) => void): void {
  useEffect(() => {
    if (!loggedIn) return;
    const push = getPushClient();
    void push.register().then((token) => {
      if (!token) return;
      sentToken = token;
      void api.POST('/me/device-tokens', { body: { token, platform: 'android' } }).catch(() => undefined); // sent again at the next start
    });
    void push.initialData().then((data) => data && go(destinationFor(data)));
    return push.onOpen((data) => go(destinationFor(data)));
  }, [loggedIn, go]);
}
