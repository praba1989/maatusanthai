# MaatuSanthai: build plan for Claude CLI

MaatuSanthai (மாட்டுச் சந்தை) is a cattle marketplace for Tamil Nadu. Farmers post animals, buyers find them and contact the seller, and admins approve every post.

It has three parts: a React Native app, a React admin panel and one backend API. The apps are written in TypeScript, the backend in Python, and files are stored on Cloudflare R2.

## How to use this file

1. Create an empty folder, run `git init`, and put `CLAUDE.md` and `PLAN.md` in it.
2. Start Claude CLI in that folder.
3. Paste the prompt for one phase at a time, starting with Phase 0.
4. Check the "Done when" list yourself, commit, then start a new session for the next phase.

Do not ask for the whole app in one prompt. Each phase depends on the one before it being tested.

## Working as one developer

One person builds, tests and runs this, so the plan keeps the number of moving parts low.

- **One codebase, one server.** The API and the job worker share the same Django code and run as two processes. No microservices.
- **One phase at a time.** Finish and commit a phase before starting the next. Do not build the app and admin panel in parallel.
- **Android first.** Build and test iOS only after the Android pilot.
- **Claude CLI as reviewer.** At the end of each phase, start a new session and ask: "Review the changes in this phase against PLAN.md. List bugs, security problems and missing rules by severity. Do not change code."
- **Test by hand on a real low-cost phone** after every app phase, in Tamil.

| Phase | Work | Size | You can show |
| --- | --- | --- | --- |
| 0 | Project setup | Small | Empty app and panel running |
| 1 | Database, login, master data | Medium | Login works |
| 2 | Posts and media | Large | Posting through the API |
| 3 | Admin panel | Medium | Approve and reject |
| 4 | Sell view | Large | A farmer can post an animal |
| 5 | Buy view | Large | **First full demo:** post, approve, find, contact |
| 6 | Notifications | Medium | Alerts on the phone |
| 7 | Plans and payments | Large | Test purchase |
| 8 | Linode server and staging | Medium | Online test version |
| 9 | Location import, pilot, release | Large | Pilot with farmers |

After Phase 5, do Phase 8 before 6 and 7 if you want to show the app to people early. Payments stay off, so nothing in the pilot depends on Phase 7.

**Speaking instead of typing:** on Android every typed field has a microphone, except the PIN and the login code. The phone's own speech app turns the voice into text, in the app's language. We never get the sound. A number that is not fully understood is not filled in; the person is asked to say it again.

**Can wait until after the pilot:** iOS, UPI gateway, buyer-saved alerts, home banners, CSV exports, voice notes, and the monthly location update. Create their tables only when you build them.

**Do not cut:** OTP limits, the state machine tests, phone number and location protection, the credit ledger, audit log and backups.

**Plan for approvals.** While you are the only admin, you also approve posts every day. Find one other person to approve posts before the pilot.

---

## 1. Technology

| Part | Choice |
| --- | --- |
| Repository | One monorepo: pnpm workspaces and Turborepo |
| Language | TypeScript with `strict` on for the apps; Python 3.12+ with strict type checking for the backend |
| Mobile app | React Native CLI (no Expo), React Navigation, TanStack Query |
| Admin panel | React, Vite, React Router, TanStack Query |
| Public website | Astro with its Node server; one small script for the animations, the pages work without it |
| Backend | Django with Django Bolt (Rust HTTP server, msgspec validation), REST, OpenAPI |
| Database | PostgreSQL with PostGIS, Django ORM and Django migrations |
| Validation | msgspec structs in the backend are the source of truth. The apps use TypeScript types generated from the API's OpenAPI document, and Zod for their forms |
| Jobs | Celery with Redis, plus Celery beat for scheduled jobs |
| File storage | Cloudflare R2 through the AWS S3 SDK |
| Media processing | Pillow for images, ffmpeg for video |
| Maps | Google Maps SDK in the app |
| Push | Firebase Cloud Messaging |
| Payments | Google Play Billing first; a UPI gateway can be added behind the same interface |
| Tests | pytest with pytest-django and the Django Bolt test client against a real test database for the API; Vitest for the admin panel and Jest for the mobile app; Maestro for app flows |

Use the latest stable versions that work together. Record them in the lockfile.

```text
apps/
  api/        Django project with Django Bolt routes, migrations, seed data and the Celery worker
  admin/      React admin panel
  web/        public website: information pages and live animals
  mobile/     React Native app
packages/
  shared/     theme, Tamil and English text, API types generated from OpenAPI, form schemas
  config/     shared TypeScript and lint settings
docker-compose.yml   Postgres with PostGIS, Redis, a local S3-compatible store
```

## 2. File storage: Cloudflare R2

Development has used Cloudflare R2 since 2026-12-23 (before that, the plan was Linode Object Storage). The local S3-compatible container still works for offline work and CI. Only environment values may change between them.

```dotenv
S3_ENDPOINT=            # https://<account ID>.r2.cloudflarestorage.com, without the bucket name
S3_REGION=              # auto
S3_ACCESS_KEY_ID=
S3_SECRET_ACCESS_KEY=
S3_BUCKET_PUBLIC=       # processed photos and videos of live posts
S3_BUCKET_PRIVATE=      # originals, health papers, voice notes
S3_FORCE_PATH_STYLE=    # true
S3_PUBLIC_OBJECT_ACL=   # false: R2 has no object ACLs
MEDIA_PUBLIC_BASE_URL=  # public address of the public bucket
```

Rules:

- **Never paste storage keys into a chat, a prompt or the code.** Put them only in `.env`, which is in `.gitignore`. Production keys go in the server's environment.
- Create one R2 API token (Object Read & Write) limited to these two buckets, with separate tokens and buckets for development and production.
- Turn on public access for the public bucket only. The `r2.dev` address is for development; staging and production use our own domain.
- Create the buckets with the Asia-Pacific location. R2 has no choice for Chennai or India.
- The API gives the phone a signed upload link that is valid for 10 minutes and limited to one file key and content type.
- After upload, the API checks the real file size and type before accepting it. Limits: photo 10 MB, video 60 seconds and 100 MB, document 10 MB.
- The worker removes GPS and other metadata from photos, makes 320, 800 and 1600 px versions, and compresses video to 720p.
- Processed files go to the public bucket only when a post goes live or an edit is approved. Admins see pending files through short-lived signed links.
- Health papers are never public. Admins open them through short-lived signed links.
- Admin banner uploads go through the API, so the browser does not need direct bucket access.
- Delete unused uploads after 24 hours, and a deleted user's files as part of account deletion.
- Every Sunday at 11:30 pm India time, delete all photos, videos and health papers of `sold` and `removed` posts, from both buckets. The post's details stay as history.

## 3. Business rules

These rules are the source of truth. Put them in the backend and test them. The apps only display the result.

### Accounts

- One mobile number is one account. A code (OTP) is sent only to register or after a forgotten PIN (decided 2026-12-24, to reduce cost). Codes go by WhatsApp, so a new number must have WhatsApp (decided 2026-12-24).
- After a login with a code, the user must choose a 4-digit PIN. Every later login, on any phone, uses the mobile number and the PIN.
- PIN limits (settings in `apps/api/config/settings.py`): five wrong PINs lock the PIN until the user logs in with a code; at most 60 wrong PINs or number checks per IP address per hour; PINs like 1111, 1234 and 4321 are refused. Logging in with a code removes the old PIN and ends the older sessions. The PIN is stored only as a keyed, slow hash.
- Every account can buy and sell. There is no buyer or seller role. The app has a Buy / Sell switch.
- `account_type` is farmer, trader or broker. Farmer and trader are only labels; a broker can also post for other people (see Brokers).
- Admin staff are separate accounts: `moderator` or `super_admin`.
- Free posts and contacts are given once per phone number, when the profile is completed. Deleting and registering again does not give them again.
- OTP limits (defaults chosen in Phase 1, not yet confirmed; they are settings in `apps/api/config/settings.py`): a code lasts 5 minutes; 5 wrong attempts per code, the sixth is refused; 60 seconds before a new code; at most 5 codes per number per hour and 10 per day; at most 30 codes per IP address per hour.
- A seller must add an alternate mobile number before submitting their first post. It must be different from their login number.

### Brokers

Decided on 2026-12-24.

- A broker (தரகர்) is a normal account with `account_type` broker. Anyone can choose it; no approval is needed first.
- A broker keeps a private list of sellers: name, mobile number and village. To add one, the broker confirms that the person agreed to the sale and to sharing these details.
- Each post is the broker's own animal or for one person in that list. The person can be changed only while the post is a draft.
- Every post still needs admin approval. The admin sees the person's name and number, and other open posts that may be the same animal.
- Buyers see that a broker posted the animal, and unlocking gives the broker's number. One contact opens all of that broker's animals. The person's name and number are never returned to buyers, the website, messages or logs.
- A broker can enter the owner's price and a margin; the server adds them up. Buyers, the website and the admin panel get only the total. A price change needs no approval, as for every post.
- A broker's post is public by default. The broker can make a draft or a live post private: then only the broker sees it, for their own records. A private draft needs no approval, uses no post and can be marked as sold. Sending it for approval makes it public. A live post that was made private can be made public again without a new approval; its 30 days keep running.
- Brokers are free for now. When payments are turned on, there will be a separate broker plan with 100 posts. Its price, and whether only brokers can buy it, are not decided yet.
- An admin can reject a broker at any time. The broker cannot add, submit or activate posts, and buyers no longer see the live ones. Nothing is deleted and an admin can undo it. A new account with the same number stays rejected.
- A person with open posts cannot be removed from the list. Removing a person, or deleting the broker's account, erases the name and number.
- A broker with open posts for other people cannot change to farmer or trader.
- The app does not handle commission.

### Animal posts

- Animals: cow, bull, buffalo, goat, sheep. One post is one animal.
- An animal under six months cannot be posted. Posts for slaughter are not allowed.
- The seller must accept the declaration: owns the animal or has permission, details are true, the animal is over six months and fit, and it is not for slaughter. Save the time and declaration version.
- Every post needs admin approval, including new photos or animal details on a live post. A price change does not.
- Editing photos or animal details on a live post does not hide it. Buyers keep seeing the current approved version, and the changes wait for approval as a separate pending edit. The post stays `live`.
- Before such an edit, the app asks: "Buyers will keep seeing your current post until an admin approves your changes. Continue?" Yes opens the edit; No cancels it.
- When the edit is approved, the new version replaces the old one. When it is rejected, the old version stays live and the seller sees the reason.
- A post has at most one pending edit at a time. Marking the post as sold, or its removal, cancels the pending edit.
- A price-only change needs no approval and shows at once.
- Reject text that contains a phone number. Moderators check photos, video and voice notes for numbers.

| State | Meaning | Next |
| --- | --- | --- |
| `draft` | Not submitted, or rejected with a reason | `pending`, `removed`; `sold` only for a broker's private post |
| `pending` | Waiting for a moderator | `live`, `awaiting_plan`, `on_hold`, `draft`, `removed` |
| `awaiting_plan` | Approved, but the seller has no posts left | `live` when the seller activates it, `pending` if edited, `removed` |
| `live` | Visible to buyers for 30 days; may have a pending edit | `on_hold`, `sold`, `removed` |
| `on_hold` | 30 days are over; hidden from buyers | `live`, `pending`, `sold`, `closed`, `removed` |
| `sold` | Marked as sold by the seller | End |
| `removed` | Removed by an admin, or a draft deleted by its seller | End |
| `closed` | On hold for 90 days | End |

- Going live for the first time uses one post from the seller's balance and sets `expires_at` to 30 days later. Normally that is the moment the admin approves it.
- Approving an edit uses no post and keeps the same `expires_at`. If the post went `on_hold` while the edit was waiting, it stays `on_hold` with the new details.
- Activating an `on_hold` post uses one post and starts a new 30 days. There is no free activation. If details changed, it needs approval first.
- Every 7 days a live post asks its seller or broker "Is this animal still for sale?". With no answer in 2 days the post is hidden from buyers and the website, but stays `live` and its 30 days keep running. "Yes" shows it again at once and uses no post; "Sold" closes it. Questions start only from 7 am to 8 pm. Private posts are not asked.
- Topping up does not activate posts automatically. The seller chooses which posts to activate, including `awaiting_plan` posts. Activating an `awaiting_plan` post is its first time live: it uses one post, needs no new approval, and its 30 days start on the activation date, not the approval date.
- Editing photos or animal details of an `awaiting_plan` post sends it back to `pending` for approval. A price-only change does not.
- Marking as sold is always free.
- An admin can remove a post in any state except `sold`, `removed` and `closed`.
- A seller can delete a `draft`, including a rejected post. Its files are deleted and it cannot be put back.

### Contacts and visits

- The seller's phone number and alternate number are returned only by the unlock API, never in lists, details, logs or errors. In the admin panel a super admin can open the full contact details of one user at a time, and each look is saved in the audit log without the number. Moderators see only the last 4 digits. The same is true for the number of a person a broker posted for.
- One contact unlocks one seller, for all of that seller's animals. Unlocking the same seller again costs nothing.
- A user cannot unlock themselves.
- Call, WhatsApp and visit requests are saved as enquiries.
- A moderator can return a contact if the number is wrong or the animal was already sold when it was unlocked.
- Before the buyer uses a contact for a seller, the API gives only the taluk, the district and an approximate point. It leaves out the village and the seller's name everywhere: lists, details, saved animals, enquiries and messages. Buyers cannot search by village.
- While payments are on, a visit request needs that same contact. One contact gives the number, the name, the village and the right to ask for visits, for all of that seller's animals.
- The exact pin is returned only after the seller accepts that buyer's visit request.
- Distances in search are measured to the approximate point, never to the exact pin, so that searching from many places does not give the pin away.
- The map shows a circle for the area, not a pin.
- Decided on 2026-12-26: no Google Maps key for now, because it needs a billing account. An Android build without the key has no map: the seller stands near the animal and presses "Use my location". The maps come back in a build that has the key.

### Public website

Decided on 2026-12-23: people can see live animals on the website without logging in, and search engines can list them.

- It shows only `live` posts, through `/public/*` API routes with their own list of allowed fields: photos, animal, breed, sex, age, milk, price, description, whether a health paper exists, taluk, district, the date it went live and whether a broker posted it.
- It never shows the seller's name or number, the village, or any map point, not even the approximate one.
- Contacting a seller happens only in the app, after login.
- A post that is sold, on hold or removed leaves the website within about a minute (up to 10 minutes if the API is down).
- Search engines are blocked until the business details in `apps/web/src/business.ts` are filled in and `WEB_ALLOW_INDEXING=true`.
- Decided on 2026-12-26: the main pages open to search engines before the lawyer's check. The privacy, terms and delete-account pages stay out of search results until `legalCheckedOn` has a date.

### Plans

Posts and contacts are separate balances. Unused balance does not expire. A top-up adds to what is left.

| Plan | Seller price | Posts | Buyer price | Contacts |
| --- | --- | --- | --- | --- |
| Free, pilot | ₹0 | 3 | ₹0 | 5 |
| Free, after pilot | ₹0 | 1 | ₹0 | 1 |
| Basic | ₹99 | 1 | ₹99 | 5 |
| Silver (proposed) | ₹249 | 3 | ₹199 | 12 |
| Gold (proposed) | ₹599 | 10 | ₹399 | 30 |
| Platinum (proposed) | ₹1,499 | 30 | ₹799 | 75 |

- Plans are one-time purchases, not subscriptions.
- The super admin controls name, price, quantity, dates and on/off without a code change. A sold plan can be turned off but not deleted.
- Plans and settings are the same for every district. Three app-wide settings are controlled by the super admin: `payments_on`, `posts_paid` (below), and `videos_on` (on by default). With videos off, sellers cannot add a video; videos already in posts stay.
- Free posts and contacts come from the Free plan. The super admin changes its quantities, for example from 3 and 5 in the pilot to 1 and 1 after it. Users keep what they were already given.
- Decided on 2026-12-26: **posting is free for everyone, brokers too; only contacts are paid.** Seller plans stay in the database but are hidden in the app and cannot be bought. The super admin can charge for posts again with the setting `posts_paid` (off by default; it has an effect only while `payments_on` is true).
- While `payments_on` is false, posting, activating and unlocking are free and unlimited. The app then shows "100" as posts left; it is only a number to show, and nobody is given these posts. Posts still go on hold after 30 days.
- Store money as whole paise. Keep a ledger row for every balance change.

### Location

- One master list is used for posts, profiles and filters: State → District → Taluk → Village.
- State, district, taluk and village are required for a post.
- Source: Local Government Directory (LGD) codes for state to village. The full data comes later. Use sample data for one or two districts now.
- Match on codes, never on names. Turn old places off; do not delete them.
- Buyers filter by any level, or by distance from GPS (10, 25, 50 or 100 km), but not both together.

### Notifications

- Send new-animal alerts only the first time a post goes live, never on submission.
- Default match: same district and the animal types the buyer chose or recently searched. Buyers can also save alerts.
- At most 3 new-animal alerts per buyer per day; combine the rest. Send them only from 7 am to 8 pm India time.
- Enquiry and visit messages go out at any time.
- Remind sellers 3 days before a post goes on hold, and when it does.
- Ask the seller if a live animal is still for sale, and tell them when the post is hidden because they did not answer.
- Tell the seller when a post or its changes are approved or rejected (with the reason), and when an admin removes a post. It is in the in-app list at once; the push goes out from 7 am to 8 pm.
- Messages are in the user's language and never contain a phone number or exact location.
- The demo account (for Google Play's reviewers) sees only made-up posts and never a real person's post or number. Nobody else sees its posts: not in the app, on the website or in alerts. The dashboard does not count it.
- Admin > Users > Details shows one user's profile and posts to all staff. A super admin also sees the user's plans, balances and opened sellers there, can set the number of posts or contacts left (0 to 1000), and close an opened seller. Each change is in the ledger and the audit log. Moderators see only the numbers left.
- The admin dashboard shows counts since the start, or for a period (last 7, 15 or 30 days, 6 months, 1 year, or chosen dates). Dates are India days. Income is shown only to super admins.
- Staff can send one user a message in their own words (up to 300 characters), about a post or in general. It is in the in-app list at once; the push goes out from 7 am to 8 pm. The audit log records who sent it.
- Every push is also saved to the in-app list.

## 4. Database

| Table | Purpose |
| --- | --- |
| `users`, `otp_requests`, `login_tries`, `refresh_tokens`, `free_grant_claims` | Accounts and login; claims store a keyed hash of the phone number |
| `broker_sellers`, `broker_rejections` | A broker's private list of sellers; rejected brokers' numbers as keyed hashes |
| `staff`, `audit_logs` | Admin accounts and a record of every admin action |
| `states`, `districts`, `taluks`, `villages` | Location master list |
| `animal_types`, `breeds`, `rejection_reasons` | Master data in Tamil and English |
| `listings`, `listing_media`, `listing_edits`, `listing_status_history` | Posts; `listing_edits` holds a pending edit of a live post |
| `products`, `orders`, `credit_balances`, `credit_ledger`, `app_settings` | Plans, payments and balances |
| `contact_unlocks`, `enquiries`, `favourites`, `reports` | Buyer actions |
| `device_tokens`, `notifications`, `notification_settings`, `buyer_alerts` | Notifications |
| `banners` | Home banners by district |

Must have:

- Unique `contact_unlocks (buyer_id, seller_id)` and unique `orders (provider, provider_ref)`.
- A database check that no balance goes below zero.
- A spatial index on listing points, and indexes for status with district, taluk, village, type and price.
- Balance changes, state changes and unlocks in one database transaction with row locking.

## 5. API outline

| Area | Endpoints |
| --- | --- |
| Login | `POST /auth/otp/request`, `/auth/otp/verify`, `/auth/pin/login`, `/auth/refresh`, `/auth/logout` |
| Me | `GET`, `PATCH`, `DELETE /me`; `POST /me/pin`; `GET /me/listings`, `/me/enquiries`, `/me/credits`, `/me/orders`, `/me/favourites`, `/me/notifications` |
| Brokers | `GET`, `POST /me/sellers`, `PATCH`, `DELETE /me/sellers/:id`; `POST /admin/users/:id/broker-reject`, `/broker-restore` |
| Alerts | `POST /me/device-tokens`, `GET` and `PATCH /me/notification-settings`, `GET`, `POST`, `DELETE /me/alerts` |
| Master data | `GET /master-data`, `GET /locations`, `GET /locations/search` |
| Listings | `GET /listings`, `GET /listings/:id`, `POST /listings`, `PATCH /listings/:id`, `DELETE /listings/:id` (own draft) |
| Listing actions | `POST /listings/:id/submit`, `/activate`, `/still-for-sale`, `/sold`, `/report` |
| Media | `POST /media/upload-url`, `POST /media/complete` |
| Public website | `GET /public/animals`, `/public/animals/:id`, `/public/groups`, `/public/sitemap` (no login) |
| Contact | `POST /sellers/:id/unlock`, `POST /listings/:id/enquiries`, `POST /enquiries/:id/accept`, `/decline`, `GET /enquiries/:id/location` |
| Payments | `GET /products`, `POST /orders`, `POST /orders/:id/verify`, `POST /webhooks/:provider` |
| Admin | `/admin/auth`, `/admin/listings`, `/admin/users`, `/admin/reports`, `/admin/products`, `/admin/orders`, `/admin/settings`, `/admin/master-data`, `/admin/locations`, `/admin/banners`, `/admin/dashboard`, `/admin/exports`, `/admin/staff`, `/admin/audit-logs` |

Use cursor paging on lists and one error format: `{ code, message, details }`.

---

## 6. Phases and prompts

### Phase 0: Project setup

```text
Read CLAUDE.md and PLAN.md. Do Phase 0 only.
Create the monorepo in section 1: API with a worker entry point, admin, mobile and shared packages.
Add docker-compose with PostGIS, Redis and a local S3-compatible store, a .env.example
with every variable and no real values, the theme file from section 9, linting, type checking, tests and a CI workflow.
Add GET /health that checks the database, Redis and storage.
Show me the file plan first and wait for my approval before writing code.
```

Done when:

- [ ] `pnpm install`, `pnpm dev`, `pnpm typecheck`, `pnpm lint` and `pnpm test` all work
- [ ] `/health` shows the database, Redis and storage as working
- [ ] The app opens on an Android phone or emulator and the admin panel opens in a browser
- [ ] `.env` is ignored by git

### Phase 1: Database, login and master data

```text
Read CLAUDE.md and PLAN.md. Do Phase 1 only.
Create the database schema from section 4 with migrations. Leave out tables that serve
only the features marked "Can wait until after the pilot".
Seed animal types, breeds, rejection reasons, plans, and sample locations for two
Tamil Nadu districts, clearly marked as sample data.
Build OTP login behind an OtpProvider interface with a development provider, refresh
token rotation, staff login, roles, audit logging, and the master data and location APIs.
Add rate limits on OTP by phone and by IP. Write tests for all of it.
```

Done when:

- [ ] A user can log in, refresh and log out
- [ ] The sixth wrong OTP attempt is blocked, and a used OTP cannot be used again
- [ ] A moderator gets 403 on super admin APIs
- [ ] Choosing a district returns only its taluks
- [ ] Free posts and contacts are given once per phone number, even after account deletion

### Phase 2: Posts and media

```text
Read CLAUDE.md and PLAN.md. Do Phase 2 only.
Build listing create, edit, submit, activate and sold APIs with the state table in
section 3 as one tested state machine. Build signed uploads, upload checks, and the
image and video worker from section 2 against the local storage container.
Add the expiry job (live to on_hold, on_hold to closed). Make every job safe to run twice.
```

Done when:

- [ ] Every allowed state change has a test, and every other change is refused
- [ ] Two approvals at the same moment use only one post
- [ ] A wrong file type or an oversized file is refused after upload
- [ ] Processed photos contain no GPS metadata
- [ ] Moving the test clock 30 days puts a live post on hold

### Phase 3: Admin panel

```text
Read CLAUDE.md and PLAN.md. Do Phase 3 only.
Build the admin panel: staff login, dashboard, approval queue as the first screen,
listings, users, master data, locations, staff and audit log.
The approval queue shows all media large, all details, the seller's history and quick
rejection reasons in Tamil and English. Follow the theme in section 9. Support keyboard shortcuts for approve and reject.
```

Done when:

- [ ] A moderator can approve or reject a post without leaving the queue
- [ ] Two moderators cannot decide the same post
- [ ] Every decision is in the audit log
- [ ] Moderators cannot open super admin screens or APIs

### Phase 4: Mobile app, Sell view

```text
Read CLAUDE.md and PLAN.md. Do Phase 4 only.
Build language choice, OTP login, profile, the Buy / Sell switch, and the Sell view:
add animal as a step-by-step form, location pickers with search, a draggable map pin,
photo and video upload with progress and retry, the seller declaration, and My listings
with status, days left, activate and mark as sold.
Save drafts on the phone. Use large buttons and few typed fields. All text in Tamil and English.
Follow the theme in section 9. Build the shared components first and show them on one
preview screen in both languages, then wait for my approval before building the screens.
```

Done when:

- [ ] A post can be completed in Tamil on a low-cost Android phone
- [ ] A draft and its photos survive airplane mode and an app restart
- [ ] The village search fills in taluk and district
- [ ] A rejected post shows the reason and can be corrected

### Phase 5: Mobile app, Buy view

```text
Read CLAUDE.md and PLAN.md. Do Phase 5 only.
Build the listing search API and the Buy view: home, filters, list and map, details,
favourites, share, report, contact unlock, call, WhatsApp, visit requests, and accept or
decline for sellers. Follow the theme in section 9. Return approximate points only, and the exact pin only after acceptance.
Contacts use the free balance for now; show a "no contacts left" screen without payment.
```

Done when:

- [ ] Filters by location level and by distance return correct results
- [ ] No API response contains a phone number or exact pin before it is allowed (test this)
- [ ] Unlocking the same seller twice uses one contact, even with two requests at once
- [ ] On hold, sold and removed animals never appear in search or on the map
- [ ] Users see "Your animal" on their own posts and cannot unlock themselves

### Phase 6: Notifications

```text
Read CLAUDE.md and PLAN.md. Do Phase 6 only.
Add Firebase push, the in-app list and notification settings. Leave saved alerts for later.
Build new-animal matching as a background job in batches, with the daily limit, combined
message, 7 am to 8 pm India time window, and send-once rule. Remove invalid device tokens.
```

Done when:

- [ ] Approving a new post alerts matching buyers once; pending and rejected posts alert nobody
- [ ] The fourth match in a day is combined, not sent separately
- [ ] A post approved at 11 pm sends alerts after 7 am
- [ ] Tapping a message opens the right screen in the right view

### Phase 7: Plans and payments

```text
Read CLAUDE.md and PLAN.md. Do Phase 7 only.
Build plan management in the admin panel, app settings, plan screens for sellers and
buyers, orders and the credit ledger. Put payments behind a PaymentProvider interface.
Implement Google Play Billing with server-side verification, using test purchases only.
Never add credits from a message sent by the app alone. Keep payments_on false by default.
Before coding, check the current Google Play documentation and tell me what I must set up.
```

Done when:

- [ ] A test purchase adds the right balance exactly once, even if verified twice
- [ ] A failed, cancelled or pending payment adds nothing
- [ ] A refund is recorded and handled without a negative balance
- [ ] Changing a plan or app setting shows in the app without an update
- [ ] The sum of ledger rows equals the balance for every user

### Phase 8: Linode server and staging

```text
Read CLAUDE.md and PLAN.md. Do Phase 8 only.
Prepare a staging deployment on Linode with Docker: API, worker, admin panel, HTTPS,
database backups to private storage, logs, error alerts and uptime checks.
Use Cloudflare R2 for storage, with its own staging buckets, using environment values only.
Write a runbook for deploy, rollback and restore. I will enter the keys myself.
Give me the commands and explain them; do not run anything on the server without asking.
```

Done when:

- [ ] Upload, processing, approval and viewing work with Cloudflare R2 storage
- [ ] Health papers cannot be opened with a plain link
- [ ] A backup has been restored successfully on a test database
- [ ] No key appears in git history, logs or the app package

### Phase 9: Location import, pilot and release

```text
Read CLAUDE.md and PLAN.md. Do Phase 9 only.
Build a repeatable CSV import for the LGD files with a dry run and a report
of missing taluks and Tamil names.
Then do a security review of the whole project, a load test of search, and a release
checklist for the Play Store. List problems by severity before fixing them.
```

Done when:

- [ ] Running the import twice changes nothing the second time
- [ ] Village names and Tamil spellings for the pilot district have been checked by a person
- [ ] Search answers within 500 ms at the 95th percentile with 50,000 sample posts
- [ ] Five to ten real farmers have completed a post without help
- [ ] The launch conditions in section 8 are met

---

## 7. What you need to provide

| Item | Needed by |
| --- | --- |
| Firebase project | Phase 6 |
| Google Maps API key, limited to this app | Phase 4 |
| Google Play developer account and test products | Phase 7 |
| Linode server; two Cloudflare R2 buckets, an API token and a media domain for staging | Phase 8 |
| Domain name: `maatusanthai.com` (bought, DNS set up). One live site, no separate staging (decided 2026-12-23); app login stays closed there until the WhatsApp account is connected | Phase 8 |
| Meta business account with a WhatsApp number, and the approved login code message (docs/runbook.md section 11) | Before the pilot |
| LGD data files | Phase 9 |
| Privacy policy, terms and grievance officer details | Before the pilot |

## 8. Open decisions and launch conditions

Use the default until a decision is made. All of these must be settings or small changes.

| Decision | Default in this plan |
| --- | --- |
| Silver, Gold and Platinum prices | Proposed prices in section 3 |
| When payments start | Off during development; the business decides before launch |
| Free activation for posts with no enquiries | No |
| Pilot district | Not chosen; sample data only |
| Who approves posts | Not chosen; target within 24 hours |

### Defaults chosen while building (not yet confirmed)

These were picked during Phases 2 to 9 where this plan was silent. Each is a setting or a small change; confirm or change them.

| Topic | Default used |
| --- | --- |
| Approximate place shown to buyers | A point on a 0.02° grid (about 2 km), never the exact pin |
| Browsing | Every buyer screen in the app needs login. The public website shows live posts without login (see Public website in section 3) |
| Health papers | Buyers see only that a paper exists; staff open it with a signed link |
| Visit requests | Confirmed on 2026-12-24: need the seller's contact while payments are on, free while payments are off; one pending request per buyer and post |
| Buyer phone | The seller does not see the buyer's phone number in enquiries |
| Returned contact | After an admin returns a contact, unlocking that seller again uses a new contact |
| Enquiry pushes | At most one push per enquiry kind per day |
| New-animal pushes | 3 single pushes a day between 7:00 and 20:00 India time; the rest go in one combined push per delivery run |
| Purchases | Only Google test purchases are accepted until `ALLOW_REAL_PURCHASES=true` |
| Pending purchases | Finished by Google's notification (webhook), not by the app |
| Buyer GPS in "near me" search | Rounded to about 1 km on the phone before it is sent |
| Backups | Daily, kept 30 days, in the private bucket |
| Server access log | Only warnings and errors outside development |

Before public launch or taking payments:

- [ ] Written reply from the Animal Welfare Board of India and the Tamil Nadu departments on whether registration or permission is needed
- [ ] Lawyer's opinion on livestock, consumer, IT and data protection rules
- [ ] Accountant's advice on GST
- [ ] Google's confirmation of how the plans must be sold in the app

---

## 9. Theme: "Santhai"

The look comes from a Tamil Nadu cattle market: neem leaves, turmeric, and bulls with painted horns at Mattu Pongal. It should feel trustworthy and local, and stay readable in bright sunlight. Animal photos are the main colour on every screen; the interface stays quiet around them.

The mobile app got a new layout on 2026-12-24 (rounded cards, warm background, bottom menu), with the same brand colours. `tab` is used only by the mobile app; `cream`, `tile` and `panel` by the app and the website.

The website got a new design on 2026-12-24, after a reference the owner chose: a dark first screen with a large animal, drawn grass, torn earth edges and scroll animations. This is wanted, so the "no decorative animation" rule below is for the app and the admin panel. The website must stay complete without its script and still for people who ask for less motion. It never shows invented customer numbers or reviews.

Put these values in `packages/shared/theme.ts`. The app, the website and the admin panel all use them.

```ts
export const theme = {
  color: {
    primary: '#1F5C3F',       // neem green: main buttons, links, active tab
    primaryTint: '#E3F0E7',   // selected chips, soft backgrounds
    onPrimary: '#FFFFFF',
    accent: '#F2B01E',        // turmeric: price tag, Sell view, highlights
    onAccent: '#1B241E',      // always dark text on turmeric, never white
    danger: '#B3261E',        // horn red: errors, delete, reject only
    dangerTint: '#FBE6E4',
    background: '#F7F9F4',
    cream: '#FBF6E8',         // page background of the mobile app and the website
    mapArea: '#1F5C3F33',     // see-through green: the area circle on the map
    surface: '#FFFFFF',
    text: '#1B241E',
    textMuted: '#536058',
    forest: '#12352A',        // website only: dark first screen and steps
    grass: '#3F8F4E',         // website only: drawn grass, never behind text
    soil: '#2C1C13',          // website only: earth sections and footer
    border: '#D5DDD6',        // dividers
    borderInput: '#7D8A82',   // form fields
  },
  status: {
    live: { bg: '#E3F0E7', text: '#1F5C3F' },
    pending: { bg: '#FFF1CC', text: '#7A4B00' },
    onHold: { bg: '#E8ECEF', text: '#4A5560' },
    sold: { bg: '#E4ECF8', text: '#234E8C' },
    rejected: { bg: '#FBE6E4', text: '#B3261E' },
  },
  font: { family: 'Mukta Malar' }, // one family for Tamil and English
  type: { // size / line height
    price: [24, 32],
    title: [22, 32],
    heading: [18, 28],
    body: [16, 26],
    label: [14, 22],          // smallest text allowed in the app
    tab: [12, 18],            // only the words in the bottom menu
  },
  space: [4, 8, 12, 16, 24, 32],
  radius: { field: 8, card: 12, tile: 16, panel: 22, chip: 999 },
  touchTarget: 48,
} as const;
```

The text and background pairs above were checked for contrast, and all are above 4.5:1.

### Buy and Sell views

- **Buy:** the switch is neem green with white text.
- **Sell:** the switch is turmeric with dark text.
- The switch also shows the words வாங்க / Buy and விற்க / Sell, so colour is never the only sign.

### Logo

The logo (chosen 2026-12-23) shows a bull, a handshake and the name. Use it only on white or a light background, because its green does not show on neem green. Small icons use only the bull and the orange line. The logo keeps its own green and orange; the interface keeps the theme colours.

### Main screens of the app

- **Bottom menu:** a rounded green bar on Home, Enquiries, Saved and Profile. A large turmeric plus in the middle posts an animal. It hides while the keyboard is open.
- **Home, Buy view:** logo and messages, greeting, Buy / Sell switch, a banner to post an animal, animal types with small photos, then the animals. When the list moves up, only the line with filters and animal types stays.
- **Home, Sell view:** three green boxes (live, posts left, enquiries), then the seller's posts.
- **Animal details:** the button that shows the number, or calls, stays at the bottom of the screen.

### Main components

- **Animal card:** white card with a 4:3 photo, then breed, age, milk per day, taluk (the village and taluk after unlocking) and distance, and the price on a turmeric tag. No more than two lines of details. Two cards in a row on a phone, three on a small tablet, four on a large one; one less with very large text.
- **Main button:** full width, turmeric with dark text, 54 px high, with a clear verb such as Call seller or Post animal. One main button per screen.
- **Contact button:** shows what it costs before the tap, such as Uses 1 contact, 4 left.
- **Card button:** green with white text, for the main action inside a card, such as Mark as sold.
- **Animal type picker:** a round photo of a cow, bull, buffalo, goat or sheep, with the name. A type without a photo shows a simple line drawing. No emoji.
- **Status chip:** coloured background with a word, never colour alone.
- **Plan cards:** same layout for all plans, with quantity and price largest. Mark one as Popular at most.
- **Empty screens:** one line saying what to do next, and a button.

### Admin panel

Same colours and font, with denser spacing and 14 px body text. White background, green for approve, red outline for reject. Turmeric is used only for items waiting too long.

### Avoid

- Gradients, glass effects, heavy shadows and decorative animation
- Red for anything except errors and destructive actions
- Religious symbols or images of deities, so that every farmer feels welcome
- Tamil text squeezed into one line; let labels wrap to two lines

Use lining numerals for prices and quantities (`fontVariant: ['lining-nums', 'tabular-nums']`), because the default numerals in this font are uneven in height.

Version 1 has a light theme only. Respect the phone's larger text setting and reduced motion.

### Approved screen designs

The designs are in "MaatuSanthai main screens". Export each screen as PNG with Share, then Export, and save them in `docs/design/` with these names:

| File | Screen | Phase |
| --- | --- | --- |
| `1-home.png`, `1-home-tamil.png` | Home, Buy view | 5 |
| `2-details.png` | Animal details | 5 |
| `3-add-animal.png` | Add animal, step 2 of 5 | 4 |
| `4-my-listings.png` | My listings, Sell view | 4 |
| `5-plans.png` | Seller and buyer plans | 7 |
| `6-admin-queue.png` | Admin approval queue | 3 |

The mobile files are replaced by `docs/design/mobile-2026-12-24.png`, approved on that date.

Add this line to the prompt of that phase: "Match the design in docs/design/. Ask before changing the layout." The other screens reuse the same parts.

The five steps of Add animal are: 1 type, 2 details and price, 3 photos and video, 4 location and map pin, 5 check, declaration and submit.
