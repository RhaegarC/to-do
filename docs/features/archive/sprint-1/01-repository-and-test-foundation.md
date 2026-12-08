# Feature 01 — Repository, runtime, and test foundation

**Status:** Archived (complete)

**Priority:** 1

**Depends on:** None

**PRD:** §11.2, §13.1, §13.5, Appendix E

**Design:** [`/Figma`](../../../../Figma); see the [design parity contract](../../00-design-parity.md). Only the
empty app shell and sign-in surface are relevant; this feature does not implement screens.

## Summary

Create the project layout and toolchain that every later feature builds on: the Pages app under
`/src/page`, the Worker API under `/src/worker`, shared Zod/TypeScript contracts under
`/src/shared`, Drizzle SQL under `/src/migrations`, and the unit/model/database/host test harness
under `/src/tests`. This feature creates no product behavior.

## Scope

- Create `/src/package.json`, TypeScript configs, and scripts for `build:page`, `build:worker`,
  `test`, `test:unit`, `test:model`, `test:db`, and `test:host`. Keep all tooling and dependency
  manifests under `/src`.
- Create the Vite + React + TypeScript app under `/src/page` with Tailwind and the shadcn/ui setup;
  render an empty shell only.
- Create the Hono Worker entry under `/src/worker/index.ts` with a minimal fetch handler; no routes
  beyond what the host feature adds.
- Create `/src/shared` for Zod schemas, API types, and constants imported by both sides.
- Create `/src/migrations` and configure Drizzle Kit to emit SQL there; configure Wrangler's D1
  migrations directory to the same path.
- Create `/src/tests/{unit,model,db,host}` for the four tiers; keep all test source under `/src`.
- Add Vitest and `@cloudflare/vitest-plugin`; configure a local D1 binding for the database
  tier and a Worker `SELF.fetch` harness for the host tier.
- Add `/src/wrangler.toml` with the D1/R2 binding declarations and dev/prod environment names.
- Add `/src/.env.example` with the PRD Appendix E names; keep `.env` gitignored.
- Add a short development guide at `docs/dev/development.md` describing the layout, commands, and where
  the PRD and sprint docs live; link it from the README's Docs section so the user-facing README
  stays feature-only.

## Acceptance criteria

- [ ] `/src/page`, `/src/worker`, `/src/shared`, `/src/migrations`, and `/src/tests` exist with the
  intended responsibilities.
- [ ] The repository root contains only `docs/`, `src/`, `Figma/`, `.gitignore`, `LICENSE`, and
  `README.md`; all source, tests, dependency manifests, and tooling config live under `/src`.
- [ ] `npm run build:page` and `npm run build:worker` succeed from `/src`.
- [ ] `npm test` from `/src` runs the configured tiers; the scaffold is allowed to run with no
  behavior tests (`--passWithNoTests` only until feature 02 adds the first model/database tests).
- [ ] `npm run test:db` from `/src` can reach the real local D1 binding through the Workers pool.
- [ ] `npm run test:host` from `/src` can boot the Worker with test bindings; no external service is
  required.
- [ ] `/src/.env.example` is tracked and `.env` is ignored.
- [ ] Drizzle Kit output and Wrangler's migrations directory both resolve to `/src/migrations`.
- [ ] No placeholder assertion is added merely to create a test count.

## Tests (TDD) and verification

This is scaffolding, not behavior. Follow the standard's `verification-only` shape for this feature:
record the build/test commands and their output in the PR; do not invent a test that cannot fail.
The first behavior tests arrive with the schema (02) and host (03).

```text
npm run build:page
npm run build:worker
npm test
npm run test:db
npm run test:host
```

## Non-goals

- Implementing schema tables, auth, endpoints, lists, tasks, or UI screens.
- Adding a second framework, a state library other than TanStack Query, or a UI kit other than
  Tailwind/shadcn.
- Creating a `docs/sprints/` tree; the established convention is `docs/features/`.
- Adding container infrastructure; D1 is embedded in `workerd`.
