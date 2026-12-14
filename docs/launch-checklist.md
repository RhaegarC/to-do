# Launch evidence — PRD Appendix D

**Date:** 2026-12-14

**Decision:** **Not ready to launch.** External legal, dashboard, publisher-verification, live
provider, restore-drill, and manual browser gates remain open. This document records evidence; it
does not waive a gate.

| Gate | Status | Evidence |
|---|---|---|
| Terms of Service and Privacy Policy published | **Open** | Legal text/jurisdiction is unresolved in PRD §16; no live URLs |
| Microsoft publisher verification | **Open** | Requires Partner Center and verified publisher identity |
| Entra app registration / no localhost in production redirects | **Open** | Requires production domain and registration review |
| Security review: JWT, IDOR, invites, attachments, CORS, CSP | **Partial** | Automated unit/model/database/host tests cover JWT validation, IDOR, invite hashing, attachment access, CORS; manual review/CSP verification pending |
| Accessibility audit WCAG 2.1 AA | **Partial** | Keyboard reorder, dialog focus management, and bundle budget recorded in [accessibility-performance-audit.md](dev/accessibility-performance-audit.md); axe/Lighthouse/screen-reader/zoom results pending |
| D1 Time Travel restore drill | **Open** | No deployed database or drill was available |
| R2 orphan reconciliation tested | **Open** | No reconciliation job or deployed bucket was available |
| Import verified with work + personal account, resume, 429 | **Open** | Fixture/automated coverage only; live accounts unavailable |
| Resend domain verified and invite delivery/failure fallback | **Open** | Requires Resend domain/API key and live send |
| Spend alerts for Workers, D1, R2, Resend | **Open** | Thresholds documented in [abuse-guardrails.md](dev/abuse-guardrails.md); dashboards not configured |
| Uptime checks for API and Pages | **Open** | Requires deployed URLs and Cloudflare dashboard access |
| Kill switch tested | **Verified in code tests** | Host tests assert imports/uploads 503 with `Retry-After` and reads 200; live deployment toggle pending |
| Export tested for owned + shared lists; links expire/access-bound | **Verified in code tests** | Database/host tests cover membership scope, rate limit, signed expiry, user binding; manual browser download pending |
| Account deletion tested for shared-list owner + member | **Verified in code tests** | Database/host tests cover blockers, transfer requirement, hard delete, R2 cleanup, attribution, anonymization; manual browser flow pending |
| PWA install and offline read/replay on Chromium and iOS Safari | **Open** | Manual device/browser verification not run |
| Error, 404, offline, conflict, rate-limit states reviewed | **Partial** | Code paths and banners reviewed; manual visual review pending |

## Observability added

- JSON request logs include `requestId`, method, redacted path, status, duration, and the caller's
  object ID when authenticated.
- Logs never include request bodies, email claims, Authorization headers, Graph tokens, invite
  tokens, or export tokens. Invite and export capability path segments are redacted.
- `LOG_REQUESTS=false` disables request logs for tests or incident isolation.

## Residual risks

- No antivirus scanning, no end-to-end encryption, and browser-held MSAL tokens remain accepted
  risks.
- Cloudflare Workers Paid, D1 size limits, R2/Resend spend, and Graph API retirement remain launch
  considerations.
- A public launch must not proceed until every **Open** row is closed with a live URL, dashboard
  setting, or recorded drill.
