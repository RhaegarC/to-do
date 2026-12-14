# Config and Run the Application in Local for Dev & Test

Run every command from `src/`. One-time setup:

```text
npm install
```

## Migration

### Apply D1 to local database

Local D1 is the real SQLite engine inside `workerd`. There is no container to start.

```text
npm run db:migrate:local
```

This applies every SQL file in `src/migrations/` to the local D1 database bound as `DB` (logical
name `todo-prod`). Wrangler uses its local D1/R2 emulation, so the committed production resource IDs are
not modified by local commands. A second run reports `No migrations to apply`.

Local data is stored under `src/.wrangler/state/v3/d1`. To reset the local database, stop the
Worker and delete that directory, then run the migration again:

```text
rm -rf src/.wrangler/state/v3/d1
npm run db:migrate:local
```

If the schema changes, generate a new migration first, then apply it:

```text
npm run db:generate
npm run db:migrate:local
```

## Back-end Worker

### Required Configuration

Create `src/.dev.vars` from `src/.dev.vars.example`. Wrangler loads it for local Worker runs, and it
is gitignored.

For the single app registration:

```text
ENTRA_API_CLIENT_ID=<client-id>
ALLOWED_ORIGINS=http://localhost:5173
```

Use the same client ID as the SPA. The Worker derives the expected audience `api://<client-id>`;
there is no separate API client ID or audience setting.

The D1 and R2 bindings come from `src/wrangler.toml`. The placeholder resource IDs are sufficient for
local emulation, but D1 must be migrated first (see [Migration](#migration)).

The email and export settings in `.env.example` are placeholders for later features and are not
needed for local sign-in:

- `RESEND_FROM_EMAIL`, `RESEND_API_KEY` — invitations/email
- `EXPORT_SIGNING_SECRET` — export attachment links
- `KILL_SWITCH` — abuse guardrail

Keep secrets out of `.env`. For local runs they belong in `.dev.vars`; for deployed Workers use
`wrangler secret put`.

### Start up command

```text
npx wrangler dev --port 8787
```

This starts the Worker locally at `http://localhost:8787`, with emulated D1 and R2 bindings.
`.dev.vars` overrides the local values in `wrangler.toml`.

Check liveness:

```text
curl http://localhost:8787/health
```

Expected response:

```json
{"status":"ok"}
```

Anonymous `GET http://localhost:8787/api/v1/me` returns `401`; after signing in through the Pages
app, `/me` returns the provisioned user and settings.

## Front-end Page

### Required Configuration

Create `src/.env` from `src/.env.example`. Vite is configured to load environment files from
`src/`, beside `package.json`.

For the single app registration:

```text
VITE_ENTRA_SPA_CLIENT_ID=<client-id>
VITE_API_BASE_URL=http://localhost:8787
```

`src/.env` is for the browser and only `VITE_*` values are exposed. Do not put Worker secrets in it.
The file is gitignored. The app registration must redirect to `http://localhost:5173`; see
[Entra setup](entra-setup.md).

### Start up command

Keep the Worker running, then start Vite:

```text
npm run dev:page
```

Open `http://localhost:5173`. If Vite chooses a different port, update `ALLOWED_ORIGINS` in
`src/.dev.vars` and the SPA redirect URI in Entra.

## Run Order

```text
# Terminal 1
npm run db:migrate:local
npx wrangler dev --port 8787

# Terminal 2
npm run dev:page
```

Then open `http://localhost:5173` and sign in.
