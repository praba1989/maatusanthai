# Security review (Phase 9), 2026-12-23

Scope: the API, the admin panel, the Android app, the deployment files. Found by reading the code
and adding tests; nothing was run against a server. Ordered by severity. "Fixed" items have a test.

## High

| # | Finding | Status |
| --- | --- | --- |
| H1 | The API did not require an alternate mobile number before a first post (PLAN.md, Accounts). Only the app checked it. | **Fixed**: `submit` refuses with `alternate_phone_required`; `test_submit_needs_an_alternate_number`. |
| H2 | The server image crashed at start: `config/env.py` assumed the repository layout. | **Fixed**: `.env` is read only when present; checked by building the image and calling `/health`. |

## Medium

| # | Finding | Status |
| --- | --- | --- |
| M1 | "Near me" search sent the buyer's GPS to 4 decimals (about 11 m), and the API access log records request paths. | **Fixed**: the app rounds to 2 decimals (about 1 km, enough for a 10 km radius); the access log keeps only warnings and errors outside development. |
| M2 | Staging uses `OTP_PROVIDER=dev` (fixed code). Anyone who knows a phone number can log in as it on staging. | **Open, by design until an SMS provider exists**: keep only test numbers and test data on staging; the API refuses `dev` in production. |
| M3 | The Google Maps key is inside the APK (Android needs it there). | **Open, configuration**: restrict the key in Google Cloud to the Maps SDK for Android, the app's package name and its signing certificate. |
| M4 | No API test checked every admin route for the staff role. | **Fixed**: `tests/test_admin_guard.py` calls each `/admin/*` route without a token and with a normal user's token; all are refused. |

## Low

| # | Finding | Status |
| --- | --- | --- |
| L1 | Django Bolt rate limits are counted per server process, so 2 processes allow about twice the burst. OTP also has database limits per phone, per day and per IP, which are shared. | Accepted; revisit if abuse appears. |
| L2 | Enquiry, report and upload-link routes have no rate limit. Database rules already stop repeats (one pending visit, one open report per buyer and post; file count limits per post). | Accepted. |
| L3 | The admin refresh token is kept in `sessionStorage`. An XSS bug could read it. | Mitigated by the panel's Content-Security-Policy in `deploy/Caddyfile` (no inline or outside scripts) and 7-day staff refresh tokens. |
| L4 | Error alerts could leak data if they sent log text. | **Prevented**: `core/alerts.py` sends only the logger name and error type; tested. |

## Checked and fine

* A seller's phone number appears only in `ContactOut` (after unlock); tests in `test_marketplace.py` and the app test "never shows the seller's phone before the buyer unlocks it".
* An exact animal location appears only to its seller, to staff, and to a buyer whose visit was accepted (`/enquiries/{id}/location`). Buyers otherwise get a point on a 0.02° grid.
* Health papers and originals stay in the private bucket and open only through short-lived signed links. `manage.py check_storage` proves a plain link is refused; it passed on the development R2 buckets on 2026-12-23; run it again on staging and production.
* Webhooks: Google Play notifications are checked with Google's OIDC token; the fake providers are refused in production.
* Logs: no phone numbers, OTPs or exact locations are logged (searched all logger calls).
* Secrets: no keys in code or tests; `.env`, `deploy/.env`, `deploy/app.env`, `google-services.json` and keystores are git-ignored; there are no commits yet.
* Backups go only to the private bucket; restore refuses the live database.
