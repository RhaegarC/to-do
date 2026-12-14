# Feature 25 — Observability, legal, and launch

**Status:** Archived — code complete; external launch gates remain open.

**Priority:** 25

**Depends on:** 21–24

**PRD:** §14.3, §14.8, Appendix D, §16

**Design:** None; this feature is operational and legal evidence, not a UI surface.

## Summary

Close the launch gates that are not product features: structured logs with redaction, alerts and
uptime checks, Terms of Service and Privacy Policy, Microsoft publisher verification, a D1 Time
Travel restore drill, R2 orphan reconciliation evidence, and a signed PRD Appendix D launch
checklist. No new product behavior is added.

## Scope

- Structured JSON logs with request ID, route, status, latency, user ID (never email/task content),
  and redaction of Authorization/Graph/invite/export tokens.
- Alerts for 5xx rate, import failure/pause, D1 size, R2 spend, and Resend failures; uptime checks
  for the API and Pages app.
- Publish Terms of Service and Privacy Policy; complete Microsoft publisher verification.
- Run the D1 Time Travel restore drill and record the result; test R2 orphan reconciliation.
- Walk PRD Appendix D with evidence for every item.
- Record the final launch decision and any accepted residual risks.

## Acceptance criteria

- [ ] Logs carry request IDs and never contain tokens, emails, or task content; redaction is
  verified with a sample.
- [ ] Alerts and uptime checks are configured for the API and Pages app.
- [ ] Terms of Service and Privacy Policy are published; Microsoft publisher verification is
  complete.
- [ ] A D1 Time Travel restore drill is recorded; R2 orphan reconciliation is tested.
- [ ] Every Appendix D launch-checklist item has evidence and is signed off.
- [ ] No new product surface, quota, or feature outside the PRD is added.
- [ ] The launch-gate caveat is respected: no launch while any gate is incomplete.

## Tests (TDD) and verification

This is a **verification-only** feature. Do not invent tests for legal pages, dashboards, or a
restore drill. Record commands, observations, and links in the PR and the checklist.

```text
# Verification:
# - log sample showing request ID and redaction;
# - alert/uptime configuration links or screenshots;
# - legal pages live URLs;
# - publisher verification status;
# - D1 Time Travel restore drill record;
# - R2 reconciliation run record;
# - Appendix D checklist with evidence.
```

## Non-goals

- New product features, billing, i18n, reminders, list groups, assignees, real-time collaboration, or
  tenant admin.
- A custom marketing site, custom domain, or brand clearance (PRD §16 open questions).
- Antivirus scanning or end-to-end encryption.
- A public status page beyond the liveness endpoint.
