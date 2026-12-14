# Feature 23 — Abuse guardrails and kill switch

**Status:** Archived (complete)

**Priority:** 23

**Depends on:** 03, 05, 15, 16

**PRD:** §12.6, §14.6, §12.7

**Design:** [`/Figma`](../../../../Figma); see the
[design parity contract](../../00-design-parity.md).
429/503 and kill-switch notices are UI-bearing and extend the prototype's error/status patterns.

## Summary

Make free public access survivable: publish and enforce the PRD abuse limits, add per-user/IP rate
limits, cap import concurrency and uploads, configure spend alerts, and ship a kill switch that
disables imports/uploads while reads continue. These are abuse limits, not product quotas.

## Scope

- Enforce the published limits: 25 MiB/file, 5 attachments/task, 200 steps/task, title/notes/list
  name caps, 1 running import/user, 120 import ticks/min, 120 API requests/min, 30 uploads/min,
  20 invites/hour, 1 export/hour, 30 invite previews/min/IP.
- Implement rate limiting with Cloudflare rules/bindings where possible; use D1 counters for
  stateful limits (import ticks, uploads, exports).
- Add a `KILL_SWITCH` Worker var that disables imports and uploads (reads remain available) and
  returns a clear 503/429 envelope.
- Configure R2/D1/Workers/Resend spend alerts; document the alert thresholds.
- Test boundary enforcement (413/429), kill-switch behavior, and that reads continue.
- Add UI states for 429/503 and the kill switch; never expose internal thresholds as a pricing page.

## Acceptance criteria

- [ ] Every published limit is enforced server-side and returns the documented status.
- [ ] The kill switch disables imports/uploads and keeps reads working.
- [ ] Rate limits are per user/IP as specified and include `Retry-After`.
- [ ] Spend alerts are configured for Workers, D1, R2, and Resend.
- [ ] No product quota, paywall, or billing surface is introduced.
- [ ] Unit and host tiers cover limits and the kill switch; spend alerts are verification-only.
- [ ] UI 429/503 states match the in-scope `/Figma` design and are verified manually.

## Tests (TDD) and verification

- **Unit tier:** limit configuration, rate-limit keying, kill-switch decision, error mapping.
- **Host tier:** 413 at the boundary, 429 with `Retry-After`, kill switch on/off, reads still 200.
- **Verification-only:** Cloudflare spend alerts and dashboard configuration; record what was
  observed. Do not add a test that only asserts a dashboard value.
- **Frontend:** manual 429/503/kill-switch states against `/Figma`.

## Non-goals

- Product quotas or billing (PRD non-goals).
- A WAF ruleset beyond the documented limits.
- Antivirus scanning (accepted risk).
- A public status page (feature 24 may add a liveness endpoint only).
