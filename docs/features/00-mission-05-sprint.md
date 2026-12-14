# Mission: Sprint 5 — Launch hardening

**Status:** In progress — features 21–24 complete; feature 25 planned.

**Sprint:** 5

**Design references:** [`/Figma`](../../Figma) is the visual source of truth; see the
[design parity contract](00-design-parity.md). Export, deletion, 429/503, empty/error, focus,
contrast, and reduced-motion states extend the prototype's visual system.

## Mission

Make the service safe and operable to open publicly. At the end of this sprint users can export
everything they can access, delete an account without silently destroying collaborators' lists,
abuse is bounded by published guardrails and a kill switch, the core flows meet WCAG 2.1 AA and the
performance budget, and observability, legal pages, publisher verification, a restore drill, and the
launch checklist are complete. This sprint adds no new product surface beyond the PRD.

## Subtask sequence

| Subtask | Scope | Depends on | Status |
|---|---|---|---|
| [21 — Export and attachment manifest](archive/sprint-5/21-export-and-attachment-manifest.md) | JSON export of everything accessible, expiring attachment links, rate limit, audit event. | 06, 07, 11, 12, 15 | Archived |
| [22 — Account deletion](archive/sprint-5/22-account-deletion.md) | Owned-list resolution, re-auth, hard delete, shared-content anonymization, backup disclosure. | 11, 12, 15 | Archived |
| [23 — Abuse guardrails and kill switch](archive/sprint-5/23-abuse-guardrails-and-kill-switch.md) | Published limits, rate limits, import concurrency, upload caps, spend alerts, kill switch. | 03, 05, 15, 16 | Archived |
| [24 — Accessibility and performance](archive/sprint-5/24-accessibility-and-performance.md) | WCAG 2.1 AA audit of core flows, keyboard/focus/contrast/reduced-motion, performance budget, empty/error states. | 06–23 | Archived |
| [25 — Observability, legal, and launch](25-observability-legal-and-launch.md) | Structured logs/redaction, alerts, uptime, legal pages, publisher verification, restore drill, launch checklist. | 21–24 | Planned |

## Out of scope

- Billing, subscriptions, paid tiers, or product quotas.
- Reminders, list groups, assignees, real-time collaboration, i18n, tenant features (backlog).
- Antivirus scanning or end-to-end encryption (accepted risk / future).
- A custom marketing site, custom domain, or brand clearance (PRD §16 open questions).
- Any new product feature not already recorded in the PRD.

## Sequencing caveat

**This sprint is a launch gate, not a feature sprint.** Do not launch while export, deletion, the kill
switch, accessibility/performance, legal pages, publisher verification, or the restore drill is
incomplete. A green test suite does not substitute for the launch checklist.

## Definition of Done

- [ ] Features 21–25 meet their acceptance criteria and are archived after merge.
- [ ] Export covers every accessible list, names shared lists before confirmation, rate-limits,
  audits, and issues 15-minute user-bound attachment links.
- [ ] Account deletion is blocked while owning a shared list; after transferring every shared list
  it removes the account's personal data and anonymizes shared-list attribution.
- [ ] Published limits are enforced server-side; the kill switch disables imports/uploads while
  reads continue; spend alerts are configured.
- [ ] Accessibility audit completed against WCAG 2.1 AA for core flows; performance budget met.
- [ ] Structured logs and alerts exclude tokens/task content; D1 Time Travel restore drill recorded.
- [ ] Terms of Service, Privacy Policy, and Microsoft publisher verification are complete.
- [ ] The Appendix D launch checklist in the PRD is signed off.
- [ ] No review comments remain open and every feature PR is merged to `develop`.
