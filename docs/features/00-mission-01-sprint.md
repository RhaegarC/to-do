# Mission: Sprint 1 — Foundations

**Status:** In progress — feature specs archived; live Entra sign-in and dev Workers Builds
deployment verification pending.

**Sprint:** 1

**Design references:** [`/Figma`](../../Figma) is the visual source of truth; see the
[design parity contract](00-design-parity.md). The sign-in screen and empty app shell are the only UI
surfaces in this sprint; sign-in is not in the prototype, so extend its type/color system.

## Mission

Establish a safe, tested foundation for the whole product: the Pages/Worker split, the canonical D1
schema, Entra sign-in with Worker-side token validation, the API host conventions every later
feature depends on, and the deployment/test gates. At the end of this sprint the system can sign a
work or personal Microsoft account in, create its user row, answer `/me`, deny anonymous callers,
serve a health check, and run the full offline test suite against the real local D1.

## Subtask sequence

| Subtask | Scope | Depends on | Status |
|---|---|---|---|
| [01 — Repository, runtime, and test foundation](archive/01-repository-and-test-foundation.md) | Scaffold `/src/page`, `/src/worker`, `/src/shared`, `/src/migrations`, `/src/tests` and all project tooling under `/src`; Vite, Hono, Drizzle, Zod, Vitest, Cloudflare test plugin; build/test commands. | None | Archived |
| [02 — Canonical D1 schema and migrations](archive/02-canonical-d1-schema.md) | Implement PRD §9 tables, constraints, indexes, cascades, defaults, and the reviewed Drizzle migration; model/database tests. | 01 | Archived |
| [03 — API host and conventions](archive/03-api-host-and-conventions.md) | Hono composition, error envelope, request IDs, CORS, body limit, validation, pagination, `/health`, `/api/v1` prefix. | 01 | Archived |
| [04 — Entra sign-in and JWT validation](archive/04-entra-sign-in-and-jwt.md) | MSAL SPA sign-in, single Entra app registration, Worker JWT validation, auth middleware, JIT user/settings, `/me`, admin-consent fallback. | 01, 02, 03 | Archived |
| [05 — Deployment, environments, and test gates](archive/05-deployment-and-test-gates.md) | Pages + Worker Workers Builds, dev/prod D1/R2, secrets, CI test gates, preview CORS, guarded migrations, deployment/rollback runbook. | 01–04 | Archived |

## Out of scope

- List/task/step behavior, smart views, search, and the designed application screens (Sprint 2).
- Sharing, invitations, polling, recurrence, and attachments (Sprint 3).
- Graph import, offline writes, and conflict review (Sprint 4).
- Export, account deletion, abuse guardrails beyond the host limits, accessibility/performance,
  observability/legal, and production launch (Sprint 5).

## Sequencing caveat

**Do not deploy the Worker to a public production environment until features 03 and 04 are merged
and verified.** Before the auth and API conventions land, the Worker has no safe public surface.
Dev deployment through Workers Builds is allowed.

## Definition of Done

- [ ] Features 01–05 meet their acceptance criteria and are archived after merge.
- [ ] Anonymous calls to every non-public API route return 401; an authenticated `/me` returns the
  provisioned user.
- [ ] Both a work/school account and a personal Microsoft account can sign in in the dev
  environment; the admin-consent fallback is visible when consent is blocked.
- [ ] The migration set applies to a fresh local D1 and to the dev D1, and the schema matches PRD
  §9. Foreign keys, cascades, partial unique indexes, and defaults are asserted.
- [ ] Unit, model, database, and host tiers run; the database tier ran against the real local D1, not
  skipped.
- [ ] The Pages app and Worker deploy to the dev environment through Workers Builds; production is
  untouched.
- [ ] No review comments remain open and every feature PR is merged to `develop`.
- [ ] The PRD is updated in the same change if any schema or host convention changed.
