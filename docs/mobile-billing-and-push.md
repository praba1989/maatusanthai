# Push messages and Play Billing in the Android app

Both need accounts you create yourself. The app side of both is done; the steps below connect the accounts.
The server side (FCM HTTP v1, Play Developer API, Real-time developer notifications) is tested with fakes.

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

The app side is done, without a React Native package: `BillingModule.kt` opens Google's window with Play Billing
Library 9.2.1, and `src/adapters/billing.ts` wraps it. iOS has no payments. The app never acknowledges or consumes a
purchase; the server does that after checking it with Google. If the app closes right after paying, the home screen
sends the purchase to the server at the next start (`src/lib/unfinishedPurchases.ts`).

Do the steps in this order:

1. Payments profile in Play Console: the business owner fills in the name, PAN and bank account.
2. Upload a build that contains the billing library to internal testing. Google Play offers one-time products only after that.
3. Create one-time products whose **product ids equal `play_product_id`** in the admin panel, and activate them.
   `manage.py seed` fills in the missing `play_product_id` of the standard plans. Google charges the price set in
   Play Console, and the Buy button shows that price. When you change a price, change it in both places.
4. Play Console, Settings, License testing: add the Google accounts of the testers. **Only these accounts pay with
   Google's test cards. Anyone else who can install the build and presses Buy pays real money**; the server refuses such
   a purchase, and Google gives the money back after three days. So keep `payments_on` off except while testing.
5. Server: create a service account, invite it in Play Console with *View financial data* and *Manage orders*. Its key
   file is a secret: it goes in `deploy/secrets/`, never in Git or a chat. Fill `PAYMENT_PROVIDER=google_play`,
   `GOOGLE_PLAY_PACKAGE_NAME` and `GOOGLE_PLAY_SERVICE_ACCOUNT_FILE`.
6. Real-time developer notifications: create a Pub/Sub topic, a push subscription to
   `https://<api domain>/webhooks/google-play` with authentication on, and fill
   `GOOGLE_PLAY_PUBSUB_AUDIENCE` and `GOOGLE_PLAY_PUBSUB_EMAIL`. Until all of 5 and 6 is filled in, the app says that
   buying is not possible yet.
7. Test on a phone with a license tester: a card that is approved, one that is declined, a slow one, closing the app
   right after paying, and a refund.
8. Keep `ALLOW_REAL_PURCHASES=false` until the business decides to take payments; until then only
   test purchases are accepted.
