# Feature 04 — Entra sign-in and JWT validation

**Status:** Archived (complete)

**Priority:** 4

**Depends on:** 01, 02, 03

**PRD:** FR-ID-01–FR-ID-08, §12.2, §12.3, §12.4

**Design:** [`/Figma`](../../../Figma); see the [design parity contract](../00-design-parity.md). The sign-in
screen and consent/error states are UI-bearing.

## Summary

Sign users in with Microsoft Entra ID from the SPA and make the Worker the authority on identity:
validate the API access token, provision or update the user, answer `/me`, and deny anonymous
callers everywhere except `/health` and the invite preview (the latter arrives in Sprint 3).

## Scope

- Document and configure two Entra registrations: a public SPA client (no secret; SPA redirect URIs
  for production and localhost) and an API exposing `api://<api-client-id>/access_as_user`, with the
  SPA pre-authorized; both multi-tenant and personal-account enabled.
- Configure MSAL.js in the SPA with authorization code + PKCE through the `common` authority;
  acquire the API token; request the Graph `Tasks.Read` token only when the import feature needs it.
- Implement Worker JWT validation with `jose`: signature via the common JWKS (bounded cache),
  issuer bound to `tid`, audience equal to the API client/Application ID URI, `scp` contains
  `access_as_user`, `exp`/`nbf`, RS256 only, and the consumer tenant for personal accounts.
- Provision/update `users` just-in-time from `oid`, `tid`, `name`, `preferred_username`, and the
  optional `email` claim; identity is `(entra_tid, entra_oid)`.
- Add `GET /me` returning the current user, settings, and a pending-invite count (count starts at
  zero until Sprint 3).
- Enforce 401 for every non-public route through a single auth middleware; keep `/health` public.
- Add the admin-consent fallback URL and UI copy for tenants that block user consent.
- Clear the MSAL cache and purge persisted query/data caches on sign-out.
- Ensure tokens are never written to D1/R2, logs, analytics, or client-visible errors.

## Acceptance criteria

- [ ] A work/school account and a personal Microsoft account can both sign in in the dev environment
  and reach `/me`.
- [ ] A first authenticated call creates exactly one user row; a second call updates `last_seen_at`
  without duplicating; a different `tid` or `oid` creates a separate account.
- [ ] Anonymous, expired, malformed, wrong-audience, wrong-issuer, wrong-scope, and non-RS256 tokens
  all return 401 with no internal detail.
- [ ] `GET /health` remains public; every other current route returns 401 anonymously.
- [ ] A consent/interaction-required error renders the admin-approval fallback instead of a dead end.
- [ ] Sign-out clears MSAL state and leaves no task data readable offline after reload.
- [ ] Log review and a code-level test assert that no access token or Graph token is logged or
  persisted.
- [ ] Frontend sign-in/error states follow the `/Figma` visual system (sign-in is not in the
  prototype) and are verified manually for both account types.

## Tests (TDD) and verification

- **Unit tier:** claim validation matrix (issuer/`tid` binding, audience, scope, expiry, algorithm,
  consumer tenant), JIT claim extraction, email fallback.
- **Host tier:** `/me` with a valid test token, 401 for every non-public route, missing configuration
  fails fast, and no token appears in the response.
- **Database tier:** user upsert by `(tid, oid)`, `last_seen_at` update, and separate-identity rows.
- **Verification:** live sign-in with a work account and a personal account in dev; record the
  result. Do not put live tenant credentials in the automated suite.
- **Frontend:** manual per the standard.

## Non-goals

- Role authorization, list membership, or share permissions (Sprint 3).
- Server-side sessions or cookies for API auth.
- Account linking between work and personal identities (PRD FR-ID-04).
- Token refresh design beyond MSAL's browser behavior; the 24-hour SPA refresh consequence is
  documented in PRD §12.7 and the import feature.
