# Play Store release checklist

Tick each line before sending a build to production. Items marked *(you)* need your accounts.

## Before the pilot

- [ ] Pilot district chosen; its LGD file imported, and names plus Tamil spellings checked by a person (docs/lgd-import.md)
- [ ] WhatsApp account connected and the login code message approved *(you)*: docs/runbook.md section 11
- [ ] Privacy policy, terms and grievance officer details written and linked in the app and on the Play listing *(you)*
- [ ] Staging passes every check in docs/runbook.md section 10
- [ ] Five to ten farmers completed a post without help, on a small low-cost Android phone, in Tamil

## Build

- [ ] Upload key and Play App Signing set up *(you)*; the keystore is outside git and backed up
- [ ] `versionCode` raised and `versionName` set in `apps/mobile/android/app/build.gradle`
- [ ] Release API URL set in `apps/mobile/src/config.ts`
- [ ] `google-services.json` in place and the Firebase push adapter plugged in (docs/mobile-billing-and-push.md)
- [ ] Maps key restricted to the package name and signing certificate
- [ ] `cd apps/mobile/android && ./gradlew bundleRelease` builds an `.aab`
- [ ] The bundle holds no secrets: unzip it and search for "secret", "password", "BEGIN PRIVATE"
- [ ] `pnpm typecheck && pnpm lint && pnpm test` pass

## Play Console *(you)*

- [ ] Store listing in Tamil and English: short and full description, screenshots from a small phone, icon, feature graphic
- [ ] Content rating questionnaire
- [ ] Data safety form: phone number, approximate and precise location, photos and videos, purchase history; data encrypted in transit; users can delete their account in the app
- [ ] App access: the number and PIN of the demo account, tried on the release build (docs/runbook.md section 4)
- [ ] Target audience: adults; app category: Shopping or Business
- [ ] Location permission explained in the listing: precise location only to place the animal's pin, and only while using the app
- [ ] Internal testing track first, then closed testing with the pilot farmers, then production in stages (10%, 50%, 100%)

## Payments (only when the business decides, PLAN.md section 8)

- [ ] Written confirmation from Google on how the plans must be sold
- [ ] Products created with ids equal to the plan codes; prices match the admin panel
- [ ] Service account and Pub/Sub notifications set up; `ALLOW_REAL_PURCHASES=true` only in production
- [ ] Accountant's advice on GST followed

## Launch conditions (PLAN.md section 8)

- [ ] Animal Welfare Board of India and Tamil Nadu departments replied in writing
- [ ] Lawyer's opinion on livestock, consumer, IT and data protection rules
- [ ] Who approves posts is decided, with a 24-hour target
