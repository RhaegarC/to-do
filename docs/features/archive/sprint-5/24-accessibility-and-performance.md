# Feature 24 — Accessibility and performance

**Status:** Archived (complete)

**Priority:** 24

**Depends on:** 06–23

**PRD:** §8.4, §14.1, §14.7

**Design:** [`/Figma`](../../../../Figma); see the
[design parity contract](../../00-design-parity.md). Empty,
error, loading, focus, contrast, and reduced-motion states are UI-bearing.

## Summary

Make the core flows usable by keyboard and assistive technology and fast enough for the PRD's
performance budget. Audit create/complete/reorder/share/import/export/delete against WCAG 2.1 AA,
fix the defects found, and measure the list snapshot, task write, LCP, CLS, and initial bundle
against PRD §14.1. This feature is a hardening pass, not a new surface.

## Scope

- Audit and fix keyboard-only operation for create, complete, reorder (including keyboard drag),
  share, import, export, and delete.
- Audit and fix focus visibility, dialog/sheet focus trapping and restoration, icon-button labels,
  live regions for import/progress, contrast, reduced motion, 200% zoom, and screen-reader labels.
- Verify the UI remains English-only; timezone and locale date/number formatting still work.
- Measure and fix p95 list snapshot (<300 ms), p95 task write (<250 ms), LCP (<2.5 s on simulated
  4G), CLS (<0.1), and initial JS (<300 KB gzipped).
- Review empty, loading, error, offline, conflict, 429/503, and kill-switch states for clarity.
- Record the audit results and performance measurements as launch evidence.

## Acceptance criteria

- [ ] Core flows are fully keyboard-operable, including reordering without a pointer.
- [ ] Dialogs/sheets trap and restore focus; icon buttons have accessible names; live regions
  announce import progress.
- [ ] Contrast, reduced-motion, 200% zoom, and screen-reader checks pass with no critical issues.
- [ ] p95 list snapshot <300 ms, p95 task write <250 ms, LCP <2.5 s, CLS <0.1, initial JS <300 KB
  gzipped in the recorded environment.
- [ ] Empty/loading/error/offline/conflict/429/503 states are reviewed and consistent.
- [ ] Layout, spacing, typography, color, and responsive behavior still match the in-scope `/Figma`
  design after accessibility/performance changes.
- [ ] No new product feature, quota, or non-PRD behavior is added.
- [ ] The audit and measurements are recorded as launch evidence.

## Tests (TDD) and verification

This feature is **frontend-manual** and **measurement verification** per the global standard. Do not
invent a unit test for contrast, focus, or LCP. Record the audit notes, the measured numbers, and the
environment in the PR and the launch checklist.

```text
# Manual:
# - keyboard-only walkthrough of each core flow;
# - screen-reader sanity on create/complete/reorder/share/import/export/delete;
# - axe/Lighthouse accessibility pass with no critical issues;
# - 200% zoom and reduced-motion checks;
# - Lighthouse/WebPageTest numbers for LCP, CLS, and JS size;
# - p95 snapshot/write measurements from the dev environment.
```

## Non-goals

- New features, redesigns, or i18n beyond English.
- Observability, legal pages, publisher verification, restore drill, and final launch sign-off
  (feature 25).
- Native apps or a second design system.
- Performance work outside the PRD budget.
