# Deployment

ToDo runs on one Cloudflare production environment: one Pages project and one Worker. Local
development uses Wrangler's local D1/R2 emulation.

This runbook does not commit secrets.

## Topology

| Resource | Production |
|---|---|
| Pages project | `todo-prod` (branch `master`) |
| Worker | `todo-prod` |
| D1 | `todo-prod` |
| R2 | `todo-attr-prod` |
| Page origin | `https://todo.nioh.uk` |
| API origin | The deployed Worker URL configured in Pages as `VITE_API_BASE_URL` |

The D1 ID and R2 bucket name are committed in `src/wrangler.toml`; they are identifiers, not
credentials. Do not commit Cloudflare API tokens or Worker secrets.

## Cloudflare Pages

Create one Pages project with:

- **Root directory:** `src`
- **Build command:** `npm run ci:page`
- **Build output:** `dist/page`
- **Production branch:** `master`

`ci:page` runs the full test suite before `vite build`; a failing test fails the build.

Set these production Pages variables:

| Variable | Purpose |
|---|---|
| `VITE_ENTRA_SPA_CLIENT_ID` | The app registration client ID |
| `VITE_API_BASE_URL` | The deployed Worker origin |

Do not add preview origins to the Worker CORS allowlist. Preview builds are not API clients.

## Worker

Create one Worker project with:

- **Root directory:** `src`
- **Build command:** `npm run ci:worker`
- **Deploy command:** `npm run deploy:worker`

`ci:worker` runs the full test suite before the Wrangler dry-run bundle. If Workers Builds cannot run
the `workerd`-backed database tier, the build must fail rather than silently skip it.

Cloudflare automatically builds and deploys after merge; no manual build or deployment is required.

### Bindings

`src/wrangler.toml` declares the production D1 (`DB`) and R2 (`BUCKET`) bindings. Keep the actual
`database_id` and `bucket_name` in the file; they are not secrets. The R2 bucket must be private.

### Non-secret variables

| Variable | Value |
|---|---|
| `ENTRA_API_CLIENT_ID` | Registration client ID / API audience |
| `ALLOWED_ORIGINS` | `https://todo.nioh.uk,http://localhost:5173` |
| `RESEND_FROM_EMAIL` | Verified Resend sender |
| `KILL_SWITCH` | `false` normally; `true` during incident isolation |
| `LOG_REQUESTS` | Unset/true normally; `false` only for test or incident isolation |

The allowlist deliberately contains no preview wildcard.

### Secrets

Set these with `wrangler secret put`; never put them in `wrangler.toml`, `.env`, Pages variables, or
the client bundle:

```text
cd src
npx wrangler secret put EXPORT_SIGNING_SECRET
npx wrangler secret put RESEND_API_KEY
```

Use `src/.dev.vars` for local-only values.

## Test gates

```text
cd src
npm run ci:page     # full test suite + Pages build
npm run ci:worker   # full test suite + Worker dry-run bundle
npm run typecheck
```

Both CI scripts fail the build when any tier fails. The database tier always runs against real local
D1 through `@cloudflare/vitest-plugin`; it is not skipped.

## Migrations

```text
npm run db:migrate:local   # local D1 only
npm run db:migrate:prod    # remote production D1; guarded, explicit operator action
```

- Workers Builds never applies migrations.
- Before a destructive migration, take a backup and confirm D1 Time Travel covers the window.
- Migrations must be backward-compatible for at least one Worker release.
- A destructive migration ships separately from the code that depends on it.

## Rollback

- Roll back the Worker and Pages deployments to the previous Cloudflare versions.
- Set `KILL_SWITCH=true` first if writes or imports are causing damage.
- D1 Time Travel provides point-in-time restore; run a restore drill before launch.
- R2 objects survive Worker rollback; do not delete attachments as part of a code rollback.
- If a migration is not backward-compatible, restore the database before rolling back the Worker.

## Verification checklist

- [ ] Pages and Worker build from `master` through Workers Builds.
- [ ] The production Page origin reaches `/health` and completes a sign-in smoke path.
- [ ] A deliberately failing test fails `ci:page` and `ci:worker`.
- [ ] Production migrations were applied only through the guarded command.
- [ ] Secrets are Worker secrets; the client bundle contains none.
- [ ] CORS allows only the production origin plus localhost.
- [ ] Rollback and migration steps are recorded and understood.
