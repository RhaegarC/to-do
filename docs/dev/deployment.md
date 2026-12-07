# Deployment and environments

ToDo runs on two Cloudflare Workers Builds projects with separate `dev` and `prod` resources. This
guide is the deployment runbook; it does not commit secrets or real resource IDs.

## Topology

| Resource | Dev | Prod |
|---|---|---|
| Pages project | `todo-dev` (branch `develop`) | `todo-prod` (branch `master`) |
| Worker | top-level `wrangler.toml` | `env.prod` |
| D1 | `todo-dev` | `todo-prod` |
| R2 | `todo-attachments-dev` | `todo-attachments-prod` |
| API origin | `https://dev-api.example.com` | `https://api.example.com` |
| Page origin | `https://dev-app.example.com` | `https://app.example.com` |

Replace every `example.com` name and every zero D1 ID in `src/wrangler.toml` with the real
resources. Do not commit Cloudflare API tokens.

## Cloudflare Pages

Create a Pages project with:

- **Root directory:** `src`
- **Build command:** `npm run ci:page`
- **Build output:** `dist/page`
- **Production branch:** `master`
- **Preview branch:** `develop`

`ci:page` runs the full offline test suite (unit, model, database, host) before `vite build`; a
failing test fails the build.

Set these environment variables per Pages environment:

| Variable | Purpose |
|---|---|
| `VITE_ENTRA_SPA_CLIENT_ID` | MSAL public client ID |
| `VITE_ENTRA_API_CLIENT_ID` | API scope audience |
| `VITE_API_BASE_URL` | Dev or prod Worker origin |

Do not put Worker secrets in Pages. The production Pages origin is `https://app.example.com`; the
stable dev alias is `https://dev-app.example.com`. Arbitrary preview URLs are not API origins; use
the dev alias for dev API traffic. The dev Worker's CORS pattern covers the Pages preview subdomain
so a preview build can still load assets from the dev alias.

## Worker

Create a Worker project with:

- **Root directory:** `src`
- **Build command:** `npm run ci:worker`
- **Deploy command (dev):** `npm run deploy:worker:dev`
- **Deploy command (prod):** `npm run deploy:worker:prod`

`ci:worker` runs the full test suite before the Wrangler dry-run bundle. If Workers Builds cannot run
the `workerd`-backed database tier, the build must install a documented pre-deploy gate and fail
until it passes; do not silently skip the database tier.

### Bindings

`src/wrangler.toml` declares D1 (`DB`) and R2 (`BUCKET`) for both environments. Replace:

- `database_id` values with the real D1 IDs.
- `database_name` values with the real database names.
- `bucket_name` values with the real R2 bucket names.

### Non-secret variables

| Variable | Dev | Prod |
|---|---|---|
| `ENTRA_API_CLIENT_ID` | API app client ID | API app client ID |
| `ENTRA_API_AUDIENCE` (optional) | defaults to `api://<api-client-id>` | defaults to `api://<api-client-id>` |
| `ALLOWED_ORIGINS` | `http://localhost:5173,https://dev-app.example.com,https://*.todo-dev.pages.dev` | `https://app.example.com,http://localhost:5173` |
| `RESEND_FROM_EMAIL` | verified sender | verified sender |
| `KILL_SWITCH` | `false` | `false` |

The production allowlist deliberately contains no preview wildcard. The dev allowlist contains the
`https://*.todo-dev.pages.dev` pattern; `src/worker/http/cors.ts` matches one subdomain level and
requires HTTPS.

### Secrets

Set these per environment with `wrangler secret put`; never put them in `wrangler.toml`, `.env`,
Pages variables, or the client bundle:

- `EXPORT_SIGNING_SECRET`
- `RESEND_API_KEY`

## Test gates

```text
cd src
npm run ci:page     # full test suite + Pages build
npm run ci:worker   # full test suite + Worker dry-run bundle
npm run typecheck
```

Both CI scripts fail the build when any tier fails. The database tier always runs against the real
local D1 through `@cloudflare/vitest-plugin`; it is not skipped.

## Migrations

```text
npm run db:migrate:local   # local D1 only
npm run db:migrate:dev     # remote dev D1; explicit operator action
npm run db:migrate:prod    # remote prod D1; guarded, explicit operator action
```

- Preview builds never apply migrations.
- Before a destructive migration, take a backup and confirm D1 Time Travel covers the window.
- Migrations must be backward-compatible for at least one Worker release.
- A destructive migration ships separately from the code that depends on it.

## Rollback

- Roll back the Worker to the previous version in Cloudflare.
- D1 Time Travel provides point-in-time restore; run a restore drill before launch.
- R2 objects survive Worker rollback; do not delete attachments as part of a code rollback.
- If a migration is not backward-compatible, restore the database before rolling back the Worker.

## Verification checklist

- [ ] Both projects build and deploy to dev through Workers Builds.
- [ ] The dev Page origin reaches `/health` and completes a sign-in smoke path.
- [ ] A deliberately failing test fails `ci:page` and `ci:worker`.
- [ ] Dev migration applied only through `db:migrate:dev`.
- [ ] Production resources exist but no production deployment has been made.
- [ ] Secrets are Worker secrets; the client bundle contains none.
- [ ] Dev CORS allows localhost, the dev alias, and the Pages preview pattern; prod allows only the
  production origin plus localhost.
- [ ] Rollback and migration steps are recorded and understood.

## Scope note

This change configures and documents the deployment gate. It does not create Cloudflare projects,
D1 databases, R2 buckets, or Entra registrations, and it does not perform a live deployment. Those
steps require account access and real resource IDs, and are recorded as manual verification for the
release.
