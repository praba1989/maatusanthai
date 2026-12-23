/**
 * Push messages (Firebase Cloud Messaging), behind a small interface.
 *
 * Firebase needs google-services.json from the project's Firebase console, so this build
 * uses `noPush`. docs/mobile-billing-and-push.md lists the steps. The app still shows every
 * message in the Messages screen, which reads them from the server.
 */
export interface PushClient {
  /** Asks for permission (Android 13+) and returns the device token, or null. */
  register: () => Promise<string | null>;
  /** Called with the data of a tapped push. Returns a function that stops listening. */
  onOpen: (handler: (data: Record<string, string>) => void) => () => void;
  /** The push that opened the app from closed, if any. */
  initialData: () => Promise<Record<string, string> | null>;
}

export const noPush: PushClient = {
  register: () => Promise.resolve(null),
  onOpen: () => () => undefined,
  initialData: () => Promise.resolve(null),
};

let current: PushClient = noPush;
export function setPushClient(client: PushClient): void {
  current = client;
}
export function getPushClient(): PushClient {
  return current;
}
