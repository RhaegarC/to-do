# ToDo v1 sprint roadmap

**Status:** Sprints 1–5 archived. External launch gates remain open: Cloudflare deployment,
live Graph/Resend verification, legal pages, publisher verification, restore drill, spend/uptime
alerts, and manual browser/accessibility verification.

**Product reference:** [`docs/PRD.md`](../PRD.md). The PRD is canonical for scope, decisions, data
model, API, security, and testing. A feature that disagrees with it is either wrong or is proposing
a decision change; raise the change explicitly.

**Design source:** [`/Figma`](../../Figma) — the Figma Make React prototype (`src/App.tsx`) and
`src/index.css`. The PRD is canonical for scope and behavior; `/Figma` is canonical for in-scope
visual layout, spacing, typography, color, components, responsive behavior, and states. Out-of-scope
controls are hidden per the [design parity contract](00-design-parity.md).

## Purpose

This roadmap turns the PRD into **five delivery-sized sprints**. Each sprint holds **five related
features** — enough to be a coherent delivery slice, small enough to finish and review. Sprints are
scope slices, not calendar commitments (PRD §15, hobby pace). Feature numbers are the global priority
order: `/next` selects the lowest-numbered feature file that is not started, in progress, or
archived.

## Sprint sequence

| Sprint | Mission | Main outcome | Features | Depends on |
|---|---|---|---|---|
| 1 | [Foundations](archive/sprint-1/00-mission-01-sprint.md) | Pages/Worker skeleton, canonical D1 schema, Entra sign-in, API host conventions, test tiers; Cloudflare production deployment deferred | 01–05 | — |
| 2 | [Personal core](archive/sprint-2/00-mission-02-sprint.md) | Lists, tasks, steps, search, smart views, installable PWA with offline reads | 06–10 | Sprint 1 |
| 3 | [Collaboration and task depth](archive/sprint-3/00-mission-03-sprint.md) | Sharing, invites, shared-list polling, recurrence, private attachments | 11–15 | Sprint 2 |
| 4 | [Migration and offline continuity](archive/sprint-4/00-mission-04-sprint.md) | Resumable Graph import with attachments/recurrence, offline write queue, conflict review | 16–20 | Sprint 3 |
| 5 | [Launch hardening](archive/sprint-5/00-mission-05-sprint.md) | Export, account deletion, abuse guardrails, accessibility/performance, observability/legal/launch | 21–25 | Sprint 4 |

Every sprint has five features. When a new feature appears, attach it to the themed sprint it belongs
to (or to `backlog.md`); do not create a two-feature sprint.

Sprint 1 is archived with one explicit deferral: the owner will create the Cloudflare projects and
run the production deployment later. That deployment is tracked in the archived mission, not as unfinished
product code.

## Planning decisions

- **Sprint 3 groups collaboration with task depth.** Sharing, invites, and polling sit beside
  recurrence and attachments because all five extend the same task/list surface and are independently
  reviewable. Recurrence and attachments land before import so Sprint 4 can import them into a
  working model.
- **Sprint 4 groups migration with offline continuity.** Import and offline replay are the two
  network-bound resilience paths: one brings data in, the other keeps work alive when the network is
  gone. Both depend on the collaboration boundary from Sprint 3.
- **Sprint 5 is a launch gate, not a feature sprint.** It adds no new product surface beyond the PRD:
  export, deletion, guardrails, accessibility/performance, and the observability/legal/launch
  checklist.
- **Recurrence/attachments precede import.** PRD §15 lists import (M3) before recurrence and
  attachments (M4). Importing attachments without R2 storage and importing recurrence without an
  occurrence engine would ship half-working data. The delivery order swaps M3/M4; product scope and
  decisions do not change.
- **`/Figma` is the visual source of truth; the PRD is the scope source.** Frontend work matches the
  in-scope `/Figma` surfaces and is verified manually end to end per the global testing standard. No
  frontend test-first claim is made. A UI feature is not complete until its flows match `/Figma` and
  the [design parity checklist](00-design-parity.md). Out-of-scope controls are hidden, not disabled.
- **Production is blocked until the Sprint 1 auth/API gate lands.** Until features 03 and 04 are
  merged and verified, the Worker must not be deployed to a public production environment. Dev
  deployment is allowed.
- **Feature numbers are global.** Do not renumber features when a sprint starts. A feature that
  moves sprint is re-scoped in its sprint mission, not renumbered.
- **No product quotas.** Abuse guardrails in PRD §12.6 are published and enforced; they are not a
  pricing surface.
- **The PRD's non-goals stay non-goals.** No reminders, list groups, assignees, real-time
  collaboration, billing, i18n, tenant admin, native apps, public links, or ZIP export in v1.
  Backlog items live in [`backlog.md`](backlog.md) and are not features.

## Shared constraints

- **Testing.** Follow `~/.claude/rules/testing-and-tdd.md` and PRD §13. Unit, model, database, and
  host tiers run offline; the database tier uses the real local D1 in `workerd` and is never
  skipped. Graph and Resend have no emulator and are verification-only, with recorded fixtures for
  mapping and live checks against development accounts. Frontend verification is manual.
- **Security hot spots are test-first.** Authorization and ownership, JWT validation, invite
  acceptance, boundary validation, and any caller string that reaches a query, path, header, or R2
  key. IDOR tests accompany every list/task/step/attachment route.
- **No fakes for the store.** Use the real local D1 and the real R2 binding. A recording double is
  allowed only to prove a request was rejected before a store operation.
- **Schema changes update the PRD.** If a feature changes the data model, update PRD §9 and the
  feature file in the same change.
- **Every feature cites its PRD requirements.** Feature files carry a `**PRD:**` line.
- **Design parity.** `/Figma` is the visual source of truth and the PRD is the scope source. UI
  features are compared at 1440/1024/390 px in light and dark; out-of-scope controls from the
  prototype are hidden. See the [design parity contract](00-design-parity.md).

## Global Definition of Done

A feature is done only when all of the following are true:

- [ ] Every acceptance criterion in its feature file is checked.
- [ ] Unit, model, database, and host tiers pass; the database tier ran, not skipped.
- [ ] Security hot spots for the feature have tests, including IDOR where a resource is addressable.
- [ ] Frontend flows, where the feature has UI, are verified manually against `/Figma` using the
  [design parity checklist](00-design-parity.md); intentional deviations are recorded.
- [ ] The PR is merged to `develop` with no open review comments.
- [ ] The feature file is archived after merge, and the live sprint mission's tracking is updated.
- [ ] PRD or sprint documentation is updated if a schema, decision, or scope changed.
- [ ] No behavior outside the PRD was added.

## Backlog

Deferred and post-v1 items are recorded in [`backlog.md`](backlog.md). They are not features and
must not be selected by `/next`.
