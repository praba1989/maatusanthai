import { noPush, type PushClient } from './push';

/** iOS and tests: no push. Android uses firebasePush.android.ts. */
export function createFirebasePush(): PushClient {
  return noPush;
}
