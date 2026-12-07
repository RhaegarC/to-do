# Config and Run the Application in Local for Dev & Test

Run every command from `src/`. One-time setup:

```text
cd src
npm install
```

Local sign-in uses Microsoft Entra ID. See [Microsoft Entra ID setup](../entra-setup.md); for local
development, Option B describes the single-registration shortcut. You will run the Worker and the
Pages app in two terminals.

## Migration

### Apply D1 to local database

Local D1 is the real SQLite engine inside `workerd`. There is no container to start.

```text
cd src
npm run db:migrate:local
```

This applies every SQL file in `src/migrations/` to the local D1 database bound as `DB` (logical
name `todo-dev`). The placeholder `database_id` in `wrangler.toml` is fine for local use. A second
run reports `No migrations to apply`.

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

### Apply R2 to local storage

**There is no R2 migration to apply.** R2 has no schema. Wrangler's local R2 emulation creates the
`BUCKET` binding's data on first read or write and persists it under
`src/.wrangler/state/v3/r2`.

Starting the Worker is enough; no credentials or remote bucket are involved. The attachment upload
feature will create objects when it is added. To reset local objects, stop the Worker and delete the
local R2 state:

```text
rm -rf src/.wrangler/state/v3/r2
```

This affects only local data; it never touches a deployed R2 bucket.

## Front-end Page

### Required Configuration

Create `src/.env` from `src/.env.example`. Vite is configured to load environment files from
`src/`, beside `package.json`.

For a local single registration:

```text
VITE_ENTRA_SPA_CLIENT_ID=<client-id>
VITE_API_BASE_URL=http://localhost:8787
```

For separate SPA and API registrations, also set:

```text
VITE_ENTRA_API_CLIENT_ID=<api-client-id>
```

`VITE_ENTRA_API_CLIENT_ID` may be omitted when both roles use the same registration; the SPA falls
back to the SPA client ID.

`src/.env` is for the browser and only `VITE_*` values are exposed. Do not put Worker secrets in it.
The file is gitignored. The SPA registration must redirect to `http://localhost:5173`; see
[Entra setup](../entra-setup.md).

### Start up command

Keep the Worker running, then start Vite:

```text
cd src
npm run dev:page
```

Open `http://localhost:5173`. If Vite chooses a different port, update `ALLOWED_ORIGINS` in
`src/.dev.vars` and the SPA redirect URI in Entra.

## Back-end Worker

### Required Configuration

Create `src/.dev.vars` from `src/.dev.vars.example`. Wrangler loads it for local Worker runs, and it
is gitignored.

For a local single registration:

```text
ENTRA_API_CLIENT_ID=<client-id>
ALLOWED_ORIGINS=http://localhost:5173
```

Use the same client ID as the SPA. `ENTRA_API_AUDIENCE` is optional and defaults to
`api://<ENTRA_API_CLIENT_ID>`; set it only when the API uses a custom Application ID URI.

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
cd src
npx wrangler dev --env="" --port 8787
```

This starts the top-level dev environment at `http://localhost:8787`, with local D1 and R2 bindings.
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

## Run Order

```text
# Terminal 1
cd src
npm run db:migrate:local
npx wrangler dev --env="" --port 8787

# Terminal 2
cd src
npm run dev:page
```

Then open `http://localhost:5173` and sign in.
