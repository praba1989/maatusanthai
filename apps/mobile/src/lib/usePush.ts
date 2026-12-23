import { useEffect } from 'react';

import { getPushClient } from '../adapters/push';
import { api } from './api';
import { destinationFor, type Destination } from './routing';

/** Sends this phone's push token to the server after login, and opens the right screen when a push is tapped. */
export function usePush(loggedIn: boolean, go: (to: Destination) => void): void {
  useEffect(() => {
    if (!loggedIn) return;
    const push = getPushClient();
    void push.register().then((token) => {
      if (token) void api.POST('/me/device-tokens', { body: { token, platform: 'android' } });
    });
    void push.initialData().then((data) => data && go(destinationFor(data)));
    return push.onOpen((data) => go(destinationFor(data)));
  }, [loggedIn, go]);
}
