# Mission: Sprint 1 — Foundations

**Status:** Archived — local development and sign-in verified; Cloudflare dev deployment deferred.

**Sprint:** 1

**Design references:** [`/Figma`](../../../../Figma) is the visual source of truth; see the
[design parity contract](../../00-design-parity.md). The sign-in screen and empty app shell are the only
UI surfaces in this sprint; sign-in is not in the prototype, so extend its type/color system.

## Mission

Establish a safe, tested foundation for the whole product: the Pages/Worker split, the canonical D1
schema, Entra sign-in with Worker-side token validation, the API host conventions every later
feature depends on, and the deployment/test gates. At the end of this sprint the system can sign a
work or personal Microsoft account in, create its user row, answer `/me`, deny anonymous callers,
serve a health check, and run the full offline test suite against the real local D1.

## Subtask sequence

| Subtask | Scope | Depends on | Status |
|---|---|---|---|
| [01 — Repository, runtime, and test foundation](01-repository-and-test-foundation.md) | Scaffold `/src/page`, `/src/worker`, `/src/shared`, `/src/migrations`, `/src/tests` and all project tooling under `/src`; Vite, Hono, Drizzle, Zod, Vitest, Cloudflare test plugin; build/test commands. | None | Archived |
| [02 — Canonical D1 schema and migrations](02-canonical-d1-schema.md) | Implement PRD §9 tables, constraints, indexes, cascades, defaults, and the reviewed Drizzle migration; model/database tests. | 01 | Archived |
| [03 — API host and conventions](03-api-host-and-conventions.md) | Hono composition, error envelope, request IDs, CORS, body limit, validation, pagination, `/health`, `/api/v1` prefix. | 01 | Archived |
| [04 — Entra sign-in and JWT validation](04-entra-sign-in-and-jwt.md) | MSAL SPA sign-in, single Entra app registration, Worker JWT validation, auth middleware, JIT user/settings, `/me`, admin-consent fallback. | 01, 02, 03 | Archived |
| [05 — Deployment, environments, and test gates](05-deployment-and-test-gates.md) | Pages + Worker Workers Builds, dev/prod D1/R2, secrets, CI test gates, preview CORS, guarded migrations, deployment/rollback runbook. | 01–04 | Archived |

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

- [x] Features 01–05 specs are archived; their local acceptance criteria are met.
- [x] Anonymous calls to every non-public API route return 401; an authenticated `/me` returns the
  provisioned user.
- [x] Local Microsoft sign-in works; the admin-consent fallback is implemented. Work/personal
  account coverage in a deployed dev environment is part of the deferred Cloudflare work.
- [x] The migration set applies to a fresh local D1, and the schema matches PRD §9. Foreign keys,
  cascades, partial unique indexes, and defaults are asserted.
- [x] Unit, model, database, and host tiers run; the database tier ran against the real local D1, not
  skipped.
- [x] No review comments remain open and every feature PR is merged to `develop`.
- [x] The PRD is updated in the same change if any schema or host convention changed.
- [ ] **Deferred:** Pages/Worker dev deployment through Workers Builds, remote dev D1 migration, and
  deployed sign-in verification.

## Deferred to Cloudflare work

The owner will complete these later:

- Create the Pages and Worker projects, D1 databases, R2 buckets, and real resource IDs.
- Apply migrations to the remote dev D1.
- Deploy to dev through Workers Builds and verify work/school + personal sign-in there.
- Production remains untouched.
