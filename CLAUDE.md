# MaatuSanthai: working rules

Cattle marketplace for Tamil Nadu: React Native app, React admin panel, Django API with Django Bolt. `PLAN.md` holds the business rules, phases and theme. Read it before starting work.

## How to work

- One developer builds and runs this project. Prefer simple solutions with few moving parts, and explain anything new.
- Match the screens in `docs/design/` when they exist.
- Do only the phase asked for. Show a short plan and wait for approval before large changes.
- If a rule in `PLAN.md` is unclear or two rules conflict, ask. Do not invent business rules.
- Write tests with the code. Before saying a phase is done, run `pnpm typecheck`, `pnpm lint` and `pnpm test`, then report the real results against its "Done when" list.
- Make small commits with clear messages. Do not push or deploy unless asked.
- Check official documentation before using a payment, push, maps or storage API.

## Code

- TypeScript `strict` in the apps. No `any`; use `unknown` and validate.
- Python is checked with mypy in strict mode and ruff. No `Any` in our own code.
- Validate every API input with msgspec structs. Apps use the TypeScript types generated from the API's OpenAPI document.
- Business rules live in the backend services, not in the apps or controllers.
- Change listing states only through the state machine.
- Change balances only through the credit service, in one transaction with a ledger row.
- Store money as whole paise and times in UTC. Show times in Asia/Kolkata.
- Change the database only through migrations. Never edit an applied migration.
- Jobs and webhooks must be safe to run twice.

## Apps

- Every visible text comes from the translation files, in Tamil and English.
- Colours, spacing and type come from `packages/shared/theme.ts`. No fixed colour values in components.
- Touch targets are at least 48 px. Each screen has loading, empty, error and offline states.
- Test on a small, low-cost Android screen and with Tamil text.

## Security

- Never write keys, tokens or passwords in code, tests, logs or prompts. Use `.env`; keep `.env.example` empty.
- Never ask the user to paste a key into the chat. Tell them which `.env` variable to fill.
- Never return a seller's phone number or exact location before the rules in `PLAN.md` allow it. Keep tests for this.
- Do not log phone numbers, OTPs or exact locations.
- Check the staff role on every admin API, not only in the panel.
- Health papers and originals stay in the private bucket.

## Ask first

- Running anything on a server or against production data
- Deleting data, files or git history
- Adding a paid service or a large dependency
- Changing a business rule, price or limit
