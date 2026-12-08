# Feature 03 — API host and conventions

**Status:** Archived (complete)

**Priority:** 3

**Depends on:** 01

**PRD:** §10.1, §11.5

**Design:** None; this feature has no user-facing screen.

## Summary

Establish the API host every feature uses: Hono composition, the JSON error envelope, request IDs,
the CORS allowlist, Zod validation, pagination and versioning helpers, and a public liveness
endpoint. This feature does not add domain endpoints or authentication; it makes the conventions
that auth and later routes consume.

## Scope

- Compose the Hono app with a request-ID middleware and a single error handler that emits
  `{ error: { code, message, details, requestId } }`.
- Map 400/401/403/404/409/413/422/429/500 consistently and ensure no stack traces or internals reach
  the client.
- Add the CORS middleware with the production Pages origin and localhost; allow the documented
  headers (`Authorization`, `Content-Type`, `X-Graph-Access-Token`, `If-None-Match`,
  `Idempotency-Key`) and preflight caching; no credentials.
- Add a Zod validation helper for JSON bodies, query strings, and params; malformed input returns
  422 without leaking the schema.
- Add opaque cursor pagination helpers (`limit` max 100, `nextCursor`) and the `/api/v1` version
  prefix.
- Add `GET /health` returning liveness only, with no bindings, versions, or user data.
- Add a 404 fallback and a method-not-allowed response where appropriate.
- Add host tests that boot the Worker with test bindings and assert the envelope, request ID, CORS
  preflight, health, 404, and validation behaviour.
- Add unit tests for error mapping and cursor encoding/decoding.

## Acceptance criteria

- [ ] `GET /health` returns 200 and no data beyond a liveness marker.
- [ ] Every handled error uses the PRD envelope and echoes a request ID in both body and header.
- [ ] Unknown routes return 404 in the envelope; unsupported methods do not return a stack trace.
- [ ] CORS preflight succeeds for the allowed origin and fails for an arbitrary origin; no
  `Access-Control-Allow-Credentials` is present.
- [ ] A malformed body/query/param returns 422; a body over the JSON limit returns 413.
- [ ] Pagination clamps to 100, round-trips an opaque cursor, and rejects a malformed cursor.
- [ ] Unit and host tiers pass; no database is required for this feature.
- [ ] No auth, list, task, or import route is added.

## Tests (TDD) and verification

- **Unit tier:** error-code mapping, cursor encode/decode, limit clamping, header allowlist parsing.
- **Host tier:** `SELF.fetch` for health, 404, method mismatch, CORS preflight, request-ID echo,
  validation failure, and payload-too-large.
- **Verification:** no external service or database is used.

## Non-goals

- MSAL, JWT validation, `/me`, or any 401 policy (feature 04).
- Domain routes or database queries.
- Rate limiting and the kill switch (feature 23).
- Metrics or alerting (feature 24).
