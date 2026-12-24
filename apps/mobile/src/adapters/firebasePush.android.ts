import { getInitialNotification, getMessaging, getToken, onNotificationOpenedApp } from '@react-native-firebase/messaging';
import { PermissionsAndroid, Platform } from 'react-native';

import { noPush, type PushClient } from './push';

type Data = Record<string, string>;

/** Our server sends only text values; anything else is left out. */
function texts(data: object | undefined): Data {
  return Object.fromEntries(Object.entries(data ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

/** Push messages through Firebase. A phone without Google Play services simply gets none. */
export function createFirebasePush(): PushClient {
  let messaging: ReturnType<typeof getMessaging>;
  try {
    messaging = getMessaging();
  } catch {
    return noPush; // built without google-services.json
  }
  return {
    register: async () => {
      try {
        if (Number(Platform.Version) >= 33) await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS');
        // Also without permission: the user can allow messages later in the phone settings.
        return await getToken(messaging);
      } catch {
        return null;
      }
    },
    onOpen: (handler) => onNotificationOpenedApp(messaging, (message) => handler(texts(message.data))),
    initialData: async () => {
      try {
        const message = await getInitialNotification(messaging);
        return message ? texts(message.data) : null;
      } catch {
        return null;
      }
    },
  };
}
