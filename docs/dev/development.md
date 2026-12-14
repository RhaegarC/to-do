# Development setup

## Layout

The repository root holds only project-level material:

```text
docs/       PRD, sprint docs, development guide
Figma/      Figma Make design prototype
src/        all source, tests, and project tooling
.gitignore
LICENSE
README.md
```

Everything needed to build, test, and run the app lives under `src/`:

```text
src/package.json        npm scripts and dependencies
src/wrangler.toml       Worker, D1, and R2 configuration
src/vite.config.ts      Pages build configuration
src/vitest.*.config.ts  unit, model, database, and host tiers
src/tsconfig*.json      TypeScript projects
src/drizzle.config.ts   Drizzle Kit configuration
src/components.json     shadcn/ui configuration
src/.env.example        local configuration template
src/page/               React + Vite application (Pages project)
src/worker/             Hono Worker API (Worker project)
src/shared/             Zod schemas, API types, constants
src/migrations/         Drizzle-generated SQL applied by Wrangler
src/page/test/          Page-module tests
src/shared/test/        Shared-module tests
src/worker/test/unit/   Worker rules decided from input alone
src/worker/test/model/  Drizzle schema and generated SQL
src/worker/test/db/     Real local D1 through @cloudflare/vitest-plugin
src/worker/test/host/   Worker booted with test bindings via SELF.fetch
```

Tests live with the module they exercise. The GitHub PR workflow targets `develop` and runs only the
modules changed in the PR (`page`, `shared`, or `worker`); changes to test/build infrastructure run
all modules. A PR targeting `master` runs the full suite.

## Setup

Run project commands from `src/`:

```text
cd src
npm install
cp .env.example .env
```

Fill `.env` locally. Worker values go in `.dev.vars` (copy `.dev.vars.example`). Never commit
`.env` or `.dev.vars`; Worker secrets belong in `wrangler secret put`. See
[Microsoft Entra ID setup](entra-setup.md) for the single app registration, scopes, redirect URIs,
and the values each file needs.

## Commands

Run these from `src/`:

```text
npm run dev:page          # Vite dev server for the Pages app
npm run build:page        # Production build of the Pages app
npm run build:worker      # Wrangler dry-run bundle of the Worker
npm run ci:page           # Full test suite + Pages build
npm run ci:worker         # Full test suite + Worker dry-run bundle
npm run deploy:worker:dev # Deploy the Worker to the dev environment
npm run deploy:worker:prod # Deploy the Worker to production
npm test                  # unit + model + database + host tiers
npm run test:unit
npm run test:model
npm run test:db
npm run test:host
npm run test:page         # page-module tests
npm run test:shared       # shared-module tests
npm run test:worker       # worker unit + model + database + host
npm run typecheck
npm run db:generate       # Drizzle Kit -> migrations
npm run db:migrate:local  # apply migrations to local D1
npm run db:migrate:dev    # apply migrations to the remote dev D1
npm run db:migrate:prod   # apply migrations to production; guarded and manual
```

See [Deployment and environments](deployment.md) for Workers Builds, CORS, secrets, rollback, and
the release checklist.

D1 is embedded in `workerd`; there is no container to start. The database tier always runs against
the real local D1 through the Workers pool and is never skipped.

## Before deploying

Replace the placeholder D1 database IDs and R2 bucket names in `wrangler.toml` with the real
`dev` and `prod` resources. Apply migrations through the guarded deployment step described in the
PRD; do not let a preview build apply them.
