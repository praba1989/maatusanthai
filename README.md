# MaatuSanthai

Cattle marketplace for Tamil Nadu. Read `PLAN.md` (rules and phases) and `CLAUDE.md` (working rules).

| Part | Folder | Stack |
| --- | --- | --- |
| API and job worker | `apps/api` | Django + Django Bolt, Celery, PostgreSQL/PostGIS, Redis |
| Admin panel | `apps/admin` | React, Vite, React Router, TanStack Query |
| Public website | `apps/web` | Astro (HTML pages, no browser scripts), reads live animals from the API |
| Mobile app | `apps/mobile` | React Native CLI, React Navigation, TanStack Query |
| Shared | `packages/shared` | Theme, Tamil and English text |

## Tools on this Mac

- Node 24 through nvm, pnpm through corepack
- `uv` (Python), `docker`, `limactl` in `~/bin`. Add this line to `~/.zshrc`:
  `export PATH="$HOME/bin:$PATH"`
- Docker runs in a Lima VM. After a restart: `limactl start docker`

## First run

```sh
cp .env.example .env        # then fill it in (a local .env already exists on this machine)
pnpm setup                  # install, start Postgres/Redis/storage, migrate, create buckets
pnpm dev                    # API :3000, worker, admin panel :5173, website :4321
```

- API health: http://localhost:3000/health
- API docs: http://localhost:3000/docs
- Admin panel: http://localhost:5173
- Website: http://localhost:4321 (Tamil) and http://localhost:4321/en/ (English)

Create the first admin login (the password is typed at the prompt):

```sh
cd apps/api && uv run python manage.py create_super_admin you@example.com "Your Name"
```

In development every OTP is `123456` (`OTP_PROVIDER=dev`). This provider refuses to run in production.

After changing an API route, regenerate the app types: `pnpm --filter @maatusanthai/api openapi`.

Postgres for this project listens on port **5433**, because another Postgres already uses 5432 on this Mac.

## Mobile (Android)

```sh
pnpm dev:mobile             # Metro bundler
pnpm android                # adb reverse + build and install on the emulator or phone
```

## Checks

```sh
pnpm typecheck && pnpm lint && pnpm test
```
