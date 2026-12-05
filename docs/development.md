# Development setup

## Layout

```
src/page/        React + Vite application (Cloudflare Pages project)
src/worker/      Hono Worker API (Cloudflare Worker project)
src/shared/      Zod schemas, API types, constants used by both sides
src/migrations/  Drizzle-generated SQL applied by Wrangler
tests/unit/      Rules decided from input alone
tests/model/     Drizzle schema and generated SQL
tests/db/        Real local D1 through @cloudflare/vitest-plugin
tests/host/      Worker booted with test bindings via SELF.fetch
docs/PRD.md      Canonical product, data, API, security, and testing decisions
docs/features/   Sprint roadmap, feature specs, design parity, backlog
```

## Setup

```text
npm install
cp .env.example .env
```

Fill `.env` locally. Never commit `.env` or `.dev.vars`; Worker secrets belong in
`wrangler secret put`.

## Commands

```text
npm run dev:page          # Vite dev server for the Pages app
npm run build:page        # Production build of the Pages app
npm run build:worker      # Wrangler dry-run bundle of the Worker
npm test                  # unit + model + database + host tiers
npm run test:unit
npm run test:model
npm run test:db
npm run test:host
npm run typecheck
npm run db:generate       # Drizzle Kit -> src/migrations
npm run db:migrate:local  # apply migrations to local D1
```

D1 is embedded in `workerd`; there is no container to start. The database tier always runs against
the real local D1 through the Workers pool and is never skipped.

## Before deploying

Replace the placeholder D1 database IDs and R2 bucket names in `wrangler.toml` with the real
`dev` and `prod` resources. Apply migrations through the guarded deployment step described in the
PRD; do not let a preview build apply them.
