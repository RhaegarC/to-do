# Feature 05 — Deployment, environments, and test gates

**Status:** Archived (complete)

**Priority:** 5

**Depends on:** 01–04

**PRD:** §11.3, §11.4, §13.5, Appendix D, Appendix E

**Design:** None; this is platform configuration and a runbook.

## Summary

Wire the two Cloudflare Workers Builds projects (Pages and Worker), the dev/prod D1 and R2
resources, secrets, a test-gated build, and a guarded migration step. This feature is a launch gate
for the dev environment, not a production launch.

## Scope

- Create the Cloudflare Pages project for `/src/page` with `VITE_ENTRA_SPA_CLIENT_ID`,
  `VITE_ENTRA_API_CLIENT_ID`, and `VITE_API_BASE_URL`.
- Create the Worker project for `/src/worker/index.ts` with D1/R2 bindings, vars
  `ENTRA_API_CLIENT_ID`, `ENTRA_API_AUDIENCE`, `ALLOWED_ORIGINS`, `KILL_SWITCH`, `RESEND_FROM_EMAIL`,
  and secrets `EXPORT_SIGNING_SECRET` and `RESEND_API_KEY`.
- Configure `dev` and `prod` environments with separate D1 databases and R2 buckets.
- Make each build command run the test suite before building; if Workers Builds cannot run the
  `workerd`-backed database tier, add a documented pre-deploy gate instead of skipping it silently.
- Make `wrangler d1 migrations apply` an explicit, guarded production step; never run it on preview
  builds.
- Point preview deployments at the dev Worker; keep production CORS to the production origin plus
  localhost, and the dev Worker to the dev origin, localhost, and the dev Pages preview pattern.
- Write a rollback/runbook note: Worker version rollback, backward-compatible migrations, and
  destructive-migration backup requirement.
- Add `.env.example` entries and a short "Deploy" section in the README.

## Acceptance criteria

- [ ] Both projects build and deploy to the dev environment through Workers Builds.
- [ ] The Page app reaches the dev Worker and completes the sign-in smoke path.
- [ ] The build command fails when the test suite fails.
- [ ] A migration is applied to the dev D1 only through the documented guarded step; no preview
  build applies migrations.
- [ ] Production resources exist but no production deployment is made.
- [ ] Secrets are Worker secrets, not committed; the client bundle contains no secret.
- [ ] The dev Worker CORS allowlist covers the dev Page origin and localhost; the production Worker
  does not allow preview origins.
- [ ] The rollback and migration runbook is recorded.

## Tests (TDD) and verification

This is a **verification-only** feature: workflow files and deployment steps cannot be asserted by a
test that could fail for the right reason. Record what was run and observed in the PR's
`Verification:` line. Do not add a test that only asserts configuration text.

```text
# Build/deploy through Workers Builds, then observe:
# - the dev Pages app loads and signs in;
# - the dev Worker answers /health and /me;
# - the build fails when `npm test` fails;
# - `wrangler d1 migrations apply --env dev` succeeds;
# - no production deployment is present.
```

## Non-goals

- Production launch, custom domain, DNS, or brand/legal pages (Sprint 5).
- Monitoring and alerting (Sprint 5).
- A second staging environment (open question in PRD §16).
- Committing Cloudflare or Entra secrets.
