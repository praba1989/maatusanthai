# Push messages and Play Billing in the Android app

Both need accounts you create yourself, so the app ships with stand-ins:
`apps/mobile/src/adapters/push.ts` (`noPush`) and `apps/mobile/src/adapters/billing.ts`
(`unavailableStore`). The rest of the app already uses these interfaces, so plugging in the real
libraries changes only those two files and `index.js`. The server side (FCM HTTP v1, Play Developer
API, Real-time developer notifications) is done and tested with fakes.

## Push (Firebase Cloud Messaging)

The app side is done: `src/adapters/firebasePush.android.ts`, plugged in by `index.js`. iOS has no push.

1. App: `google-services.json` from Firebase (package `com.maatusanthai.app`) goes in
   `apps/mobile/android/app/`. It is in `.gitignore`; keep a copy. A build without it gets no push.
2. Server: in Firebase, Project settings → Service accounts → Generate new private key. This file is a
   secret: put it on the server in `deploy/secrets/`, never in Git or a chat, and fill
   `PUSH_PROVIDER=fcm`, `FCM_PROJECT_ID` and `FCM_SERVICE_ACCOUNT_FILE`.
3. Test on a real Android phone: allow messages, send one, tap it with the app open, in the background and closed.

iOS, after the Android pilot: `GoogleService-Info.plist` is kept in `apps/mobile/ios/` (in `.gitignore`), but not
used yet. It then needs a paid Apple Developer account, an APNs key uploaded in Firebase, the file added to the
Xcode project, the two `ios: null` lines removed from `react-native.config.js`, an iOS version of
`firebasePush`, and the right `platform` in `usePush.ts`.

Push data keys the server sends (`screen`, `listing_id`, `enquiry_id`, `view`) are turned into
screens by `src/lib/routing.ts`, which has tests.

## Play Billing

1. Create the app in Play Console and upload a signed build to the internal testing track.
2. Create one-time products whose **product ids equal the plan codes** in the admin panel
   (`play_product_id`), and add license testers.
   `manage.py seed` fills in the missing `play_product_id` of the standard plans.
   Google charges the price set in Play Console, not the one in the admin panel. When you change a
   price, change it in both places.
3. Install a Play Billing library for React Native (for example `react-native-iap`; check that its
   current version uses Play Billing Library 7 or newer) and write `createPlayStore()` in
   `src/adapters/billing.ts` implementing `Store`. Pass `obfuscatedAccountId` and
   `obfuscatedProfileId` from `POST /orders` to the purchase call: the server refuses a purchase
   whose ids do not match the order.
   Do **not** acknowledge or consume the purchase in the app; the server consumes it after checking.
4. Server: create a service account, invite it in Play Console with *View financial data* and
   *Manage orders*, and fill `PAYMENT_PROVIDER=google_play`, `GOOGLE_PLAY_PACKAGE_NAME`,
   `GOOGLE_PLAY_SERVICE_ACCOUNT_FILE`.
5. Real-time developer notifications: create a Pub/Sub topic, a push subscription to
   `https://<api domain>/webhooks/google-play` with authentication on, and fill
   `GOOGLE_PLAY_PUBSUB_AUDIENCE` and `GOOGLE_PLAY_PUBSUB_EMAIL`.
6. Keep `ALLOW_REAL_PURCHASES=false` until the business decides to take payments; until then only
   test purchases are accepted.
