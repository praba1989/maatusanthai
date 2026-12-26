# MaatuSanthai runbook: staging on Linode

Everything runs on one Linode server with Docker: Postgres with PostGIS, Redis, the API,
the Celery worker and beat, the public website, and Caddy, which serves the admin panel and gives HTTPS.
Files live in Cloudflare R2. Nothing in this file has been run on a server yet.

**Keys never go in git, a chat or a prompt.** You type them into files on the server yourself.

## 1. What you need first

| Item | Where |
| --- | --- |
| A Linode server, Ubuntu 24.04 LTS, at least 4 GB RAM, Chennai region | Linode Cloud Manager |
| Two buckets per environment, for example `maatusanthai-staging-media-public` and `maatusanthai-staging-media-private` | Cloudflare → R2 → Create bucket, location Asia-Pacific |
| One API token, *Object Read & Write*, limited to those two buckets | R2 → Manage API Tokens |
| A domain for photos, for example `media.staging.maatusanthai.com`, managed in the same Cloudflare account | Public bucket → Settings → Custom Domains |
| Three DNS names pointing at the server's IP, for example `api.staging.maatusanthai.com`, `admin.staging.maatusanthai.com` and `staging.maatusanthai.com` for the website. Production uses `api.`, `admin.` and `maatusanthai.com` itself | Your domain's DNS (A records) |

Public access: connect the media domain to the **public** bucket only, and leave the `r2.dev` address off on
staging and production (Cloudflare offers it for development only). The private bucket must have no
public address at all: it holds originals, health papers and database backups.
R2 does not support object ACLs or bucket policies, so do not run `manage.py storage_policy`; that command is
only for other S3 providers. Source: Cloudflare R2 documentation, "S3 API compatibility" and "Public buckets".

## 2. Prepare the server (once)

Log in as root once, create a user, and turn on the firewall:

```bash
adduser deploy && usermod -aG sudo deploy        # a normal user for daily work
rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy   # same SSH key for the new user
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw enable   # only SSH and web are open
```

Then, as `deploy`, install Docker from Docker's own repository (https://docs.docker.com/engine/install/ubuntu/)
and let the user run it: `sudo usermod -aG docker deploy`, then log out and in again.

Turn on automatic security updates: `sudo apt install unattended-upgrades`.

## 3. Get the code and write the settings

```bash
git clone <your repository URL> maatusanthai && cd maatusanthai
cp deploy/.env.example deploy/.env           # domains, database user/password, ACME email
cp deploy/app.env.example deploy/app.env     # the app settings
chmod 600 deploy/.env deploy/app.env         # only you can read them
nano deploy/.env deploy/app.env              # type the values here, on the server
```

Values to fill in `deploy/app.env`:

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `staging` (later `production`) |
| `DJANGO_SECRET_KEY`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `PHONE_HASH_KEY` | Each a new random value: `openssl rand -base64 48` |
| `ALLOWED_HOSTS` | the API domain |
| `CORS_ORIGINS` | `https://` + the admin domain |
| `DATABASE_URL` | `postgres://USER:PASSWORD@postgres:5432/DB`, same values as `deploy/.env` |
| `REDIS_URL` | `redis://redis:6379/0` |
| `S3_ENDPOINT` | `https://<account ID>.r2.cloudflarestorage.com`, without the bucket name |
| `S3_REGION` | `auto` |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | *Access Key ID* (32 characters) and *Secret Access Key* (64 characters), shown once. Not the *Token value* (`cfat_…`) |
| `S3_BUCKET_PUBLIC`, `S3_BUCKET_PRIVATE` | the two bucket names |
| `S3_FORCE_PATH_STYLE` | `true` |
| `S3_PUBLIC_OBJECT_ACL` | `false` (R2 has no object ACLs) |
| `MEDIA_PUBLIC_BASE_URL` | `https://` + the media domain of the public bucket |
| `OTP_PROVIDER` | `whatsapp`; `dev` never in production (the API refuses it there) |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID` | section 11 |
| `PUSH_PROVIDER`, `PAYMENT_PROVIDER` | `fake` until Firebase and Play are set up |
| `ALERT_WEBHOOK_URL` | optional chat webhook for error alerts |

The Firebase and Play service-account JSON files go in `deploy/secrets/` on the server (ignored by git).
The containers see that folder, read-only, as `/run/secrets`. For Firebase (project `newagent-5d277`),
save the key as `deploy/secrets/firebase.json`, run `chmod 644` on it (the app runs as another user in
the container) and set in `deploy/app.env`:

```
PUSH_PROVIDER=fcm
FCM_PROJECT_ID=newagent-5d277
FCM_SERVICE_ACCOUNT_FILE=/run/secrets/firebase.json
```

## 4. First deploy

```bash
deploy/deploy.sh                       # builds images, migrates, starts everything, waits for /health
C="docker compose -f deploy/docker-compose.yml --env-file deploy/.env"
$C exec api python manage.py seed                       # animal types, breeds, plans, sample places
$C exec api python manage.py create_super_admin you@example.com "Your Name"  # asks for the password
$C exec api python manage.py check_storage              # must say "Storage is correct"
```

`check_storage` uploads a test file and proves that a private file does **not** open with a plain link,
that a signed link works, and that published files open. Run it after every storage change.

Caddy gets the HTTPS certificates by itself on first start; the DNS names must already point at the server.

### Demo account for Google Play

Google's reviewers cannot receive our login code, so they need an account that already has a PIN:

```bash
$C exec api python manage.py create_demo_account       # asks for a mobile number and a PIN
```

It also makes seven sample posts that only the demo account sees. The account never sees real posts.

Use a number that you own and that has no account yet. Five wrong PINs lock the account; run the
command again with the same number to unlock it. Do the same if a reviewer deletes the account.
Put the number and the PIN in Play Console under App access, and nowhere else.

## 5. Daily work

| Task | Command (from the repository folder) |
| --- | --- |
| Deploy the latest `main` | `deploy/deploy.sh` |
| Deploy a specific commit | `deploy/deploy.sh <commit>` |
| Go back to the previous release | `deploy/rollback.sh` |
| See what runs | `$C ps` |
| Follow logs | `$C logs -f api worker` (logs rotate at 5 × 20 MB per service) |
| Open a Django shell | `$C exec api python manage.py shell` |

`deploy.sh` takes a database backup before running migrations. Our migrations only add tables and
columns, so a rollback can run the older code against the newer database. If a migration ever
damages data, restore the backup taken just before it (section 7).

## 6. Backups

Add a daily cron job for `deploy` (`crontab -e`), at 02:30 India time (21:00 UTC):

```cron
0 21 * * * cd /home/deploy/maatusanthai && docker compose -f deploy/docker-compose.yml --env-file deploy/.env exec -T api python manage.py backup_database >> /home/deploy/backup.log 2>&1
```

Backups are `pg_dump` files in the **private** bucket under `backups/db/`, kept 30 days. They are
never in the public bucket. For a second copy, copy the folder to
another storage account now and then.

## 7. Restore

Practise this once a month, and always before trusting backups.

```bash
# 1. Make an empty database next to the live one
$C exec postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "CREATE DATABASE restore_drill"
$C exec postgres psql -U "$POSTGRES_USER" -d restore_drill -c "CREATE EXTENSION postgis"
# 2. Restore the latest backup into it (the command refuses the live database)
$C exec api python manage.py restore_database --target-url "postgres://USER:PASSWORD@postgres:5432/restore_drill"
# 3. Compare a few counts with the live database
$C exec postgres psql -U "$POSTGRES_USER" -d restore_drill -c "select count(*) from listings"
```

To really replace the live data: stop `api worker beat`, restore into a new database, change the
database name in `DATABASE_URL`, and start them again. This was tested locally on 2026-12-23:
backup to the private bucket and restore into `restore_drill` gave identical counts.

## 8. Alerts and uptime

* **Errors**: set `ALERT_WEBHOOK_URL`. Each logger sends at most one message a minute, with only the
  logger name and the error type: never the log text, so no phone number or place leaves the server.
* **Uptime**: add a free external monitor (for example UptimeRobot or Better Stack free plan) that
  calls `https://<api domain>/health` every 5 minutes and alerts you by email. `/health` checks the
  database, Redis and storage. This is an outside account, so you choose and create it.
* **Disk**: `df -h` weekly; Docker images pile up, clean with `docker image prune -a --filter "until=720h"`.

## 9. Moving to production

Repeat this file with a new server, new buckets, a new access key and new random secrets.
Never share keys or buckets between staging and production. Set `NODE_ENV=production`,
connect WhatsApp for login codes (section 11), and keep `ALLOW_REAL_PURCHASES=false` until the business
decides to take payments (PLAN.md section 8).

## 10. Phase 8 checks still to do on the server

- [ ] Upload, processing, approval and viewing work with Cloudflare R2 storage (post an animal from the app, approve it in the panel, open it as a buyer)
- [ ] `check_storage` passes on the staging buckets: health papers cannot be opened with a plain link
- [ ] A backup restored on the server into `restore_drill`
- [ ] `git log -p | grep -iE "secret|password|key="` and the built APK show no keys (`unzip -p app-release.apk | strings | grep -i ...`). The Maps key is meant to be in the APK; restrict it to the app's package and signing certificate in Google Cloud.

## Public website and search engines

The website (`apps/web`) runs as the `site` service; Caddy sends `WEB_DOMAIN` to it. It asks the API for live
animals and keeps each answer for a minute.

Search engines are blocked by default, so staging never shows up in Google. To open production:

1. Fill in `apps/web/src/business.ts` (name, address, email, grievance officer) and commit it. The legal pages stay out of search results until `legalCheckedOn` has the date of the lawyer's check.
2. Set `WEB_ALLOW_INDEXING=true` in `deploy/.env` on the production server only, then deploy. The build stops if a detail is missing.
3. Add the domain in Google Search Console and send it `https://<domain>/sitemap.xml`.
4. When the app is on the Play Store, set `playStoreUrl` in the same file: the "coming soon" text becomes a button.

## 11. Login codes by WhatsApp

Codes are sent only to register and after a forgotten PIN. In Meta's pages (menu names can change):

1. Create a Meta business portfolio at business.facebook.com with the exact name and address of your
   certificate (Udyam). A new portfolio can message 250 people a day; verify the business to get 2,000.
2. At developers.facebook.com create an app with WhatsApp, and connect it to that portfolio.
3. Add the phone number the codes are sent from. Use a new SIM: a number already used in the
   normal WhatsApp app has to be removed from it first. Add a payment method to the WhatsApp account.
4. In Business settings create a *system user*. Give it full access to the app and the WhatsApp account, and
   make a token with `whatsapp_business_messaging` and `whatsapp_business_management`. Choose no expiry if
   offered; if it expires, codes stop on that day.
5. Fill `deploy/app.env`: the token, the *Phone number ID* and the *WhatsApp Business Account ID* (both on
   the app's WhatsApp page; the phone number ID is not the phone number).
6. Load the values with `$C up -d api worker beat`, then create the message in Tamil and English:
   `$C exec api python manage.py whatsapp_setup`. Run it again until both lines say `APPROVED`.
7. Set `OTP_PROVIDER=whatsapp`, run `$C up -d api worker beat` again and register with your own number.

If codes do not arrive, look for "WhatsApp refused a login code" in the API log:

| Error | Meaning |
| --- | --- |
| 10 | No permission. In `whatsapp_setup` on an account whose business is not verified: most likely Meta wants business verification first (seen 2026-12-24 with a correct token) |
| 190 | The token is wrong or has expired |
| 131042 | Payment method missing or refused |
| 132001 | The message is not approved in that language: run `whatsapp_setup` |
| 133010 | The phone number is not registered on the WhatsApp platform |
| 130429, 131056 | Too many messages in a short time |

Meta may accept a message and fail to deliver it later, for example when the number has no WhatsApp or the
payment fails. That does not reach the API log: check the message insights in WhatsApp Manager.
