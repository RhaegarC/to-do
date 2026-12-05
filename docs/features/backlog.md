# Backlog

**Status:** Deferred. These are **not** features. `/next`, `/list-features`, and the TDD agent must
not select them. Each item stays here until it is promoted into a numbered feature file with its own
scope and acceptance criteria.

| Item | PRD reference | Why deferred | Promote when |
|---|---|---|---|
| Reminders, push, and reminder email | §4.3, §4.4, FR-LT-02 | Needs Cron Triggers, timezone/DST scheduling, Web Push VAPID and/or email, retry state; v1 stores `reminder_at` only | After launch, when notification delivery is staffed and testable |
| List groups/folders | §4.3, PRD non-goals | Adds hierarchy, group ordering, drag/drop, and share semantics | When users report list sprawl; needs a schema decision |
| Per-task assignees | §4.3, PRD non-goals | Different from To Do list-level sharing; changes completion and views | When shared-list usage shows team assignment demand |
| Real-time collaboration (Durable Objects/WebSockets) | §4.3, PRD non-goals | Polling is the v1 freshness model; DO adds a stateful subsystem | When p95 polling staleness is a measured complaint |
| Billing and paid tiers | §4.3, PRD non-goals | v1 is free with abuse guardrails, not a pricing surface | If cost per active user exceeds the alert threshold |
| Internationalization | §4.3, §14.7 | v1 is English-only; timezones and locale date formatting are supported | When a non-English audience is targeted |
| Tenant admin console, directory search, data residency | §4.3, PRD non-goals | Public consumer app, not an enterprise admin product | If an enterprise plan is introduced |
| FTS5 search | FR-SE-02, §16 open question | `LIKE` is the v1 path; FTS5 must be validated in D1 first | If M0 proves it stable and search latency degrades |
| Antivirus scanning of attachments | §4.3, §12.7 | Accepted risk; mitigations are private access, forced download, no inline rendering, rate limits | Before accepting high-risk file types or public sharing |
| ZIP export | FR-EX-03, decision 21 | JSON + per-attachment links is portable without streaming ZIP in a Worker | If users need a single archive file |
| Offline writes on shared lists | FR-OF-04 | Cross-user conflict resolution and membership changes make this unsafe without a sync engine | If a real-time/offline sync engine is built |
| Planner/calendar/Teams integration, email-to-task | §4.3, PRD non-goals | Out of the standalone personal-list product | Only with a new product decision |
| Account linking (work + personal identities) | FR-ID-04 | v1 keeps identities separate; linking requires a verified-email merge flow | If users report duplicate-account friction |
| Native iOS/Android/desktop apps | §4.3, PRD non-goals | PWA is the only client for now | If PWA limitations block core use |
| Public/anonymous share links | FR-SH-07, PRD non-goals | Security decision; every access is membership-checked | Not planned; requires a security decision change |
| Bulk multi-select actions | §4.3, PRD non-goals | Individual actions cover v1; bulk changes complicate offline/conflict handling | After offline writes are stable |
| Custom themes/list colors | §4.3, PRD non-goals | Light/dark only in v1 | If design asks for it |
| Moving recurring tasks between lists | FR-LT-06 | Series ownership and sort keys across lists need a design | When recurrence usage justifies it |
| Copying attachments to the next occurrence | FR-RC-03 | Avoids duplicating R2 objects and storage growth | If users ask for it; needs an R2 reference strategy |
| Microsoft export-file import | §3.1, §16 risk | Format is unpublished; Graph is the primary path | If Graph retires before the user migrates and Microsoft publishes a usable export |
