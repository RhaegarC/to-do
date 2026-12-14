# Abuse guardrails and kill switch

These are abuse limits, not product quotas or a pricing surface.

## Published limits

| Limit | Value | Enforcement |
|---|---|---|
| Attachment size | 25 MiB | Zod-independent route check and DB constraint |
| Attachments per task | 5 | DB count before upload |
| Steps per task | 200 | Service check |
| Title / notes / list name | 1,000 / 100,000 / 200 characters | Zod and DB constraints |
| Import jobs | 1 running per user | Partial unique index |
| Import ticks | 120/minute/user | D1 `rate_limit_counters` |
| General API | 120/minute/user | Worker sliding window; add a Cloudflare rate-limiting rule in production where plan support allows |
| Uploads | 30/minute/user | D1 `rate_limit_counters` |
| Invites | 20/hour/user and per list | D1 invite rows |
| Exports | 1/hour/user | D1 `export_events` |
| Invite previews | 30/minute/IP | Worker sliding window |

The in-memory general-API and preview windows are per Worker isolate. They are the fallback when a
Cloudflare rate-limiting rule is not available; the D1-backed limits remain shared across isolates.
Every rate-limit response includes `Retry-After`.

## Kill switch

Set the Worker variable:

```text
KILL_SWITCH=true
```

While enabled:

- Starting an import and every import tick return `503 service_unavailable` with `Retry-After`.
- Attachment uploads return the same response.
- Reads, task edits, downloads, export, cancellation, and account deletion remain available.
- `/api/v1/me` returns `killSwitch: true`, and the SPA shows a banner and disables import/upload
  controls.

`true`, `TRUE`, and `1` enable the switch; anything else, including an empty value, leaves it off.

## Spend alerts

Configure these in the Cloudflare dashboard and Resend dashboard. They are verification-only; the
repository cannot assert a dashboard value.

| Service | Suggested alert |
|---|---|
| Workers Paid | $5 and $10 monthly spend |
| D1 | 7 GB database size; daily read/write anomaly |
| R2 | $5 storage/operation spend; object count anomaly |
| Resend | 80% of the plan's daily send allowance |

Record the configured thresholds and a test alert in the release checklist. The kill switch is the
backstop for unexpected import/upload cost, not a billing feature.
