# Accessibility and performance audit — feature 24

**Date:** 2026-12-14

**Environment:** local Windows development build; no signed-in browser session, Lighthouse/axe
installation, screen reader, or deployed production environment was available.

This is the launch-evidence record. Items marked **Pending** are not claims of a pass.

## Changes made

- Task rows are focusable, selectable with Enter/Space, and reorderable with `Alt+Up`/`Alt+Down`.
- Step rows expose the same `Alt+Up`/`Alt+Down` reordering.
- A shared focus hook traps Tab inside dialogs, closes on Escape, focuses the first control, and
  restores focus to the opener on unmount. Applied to account, import, export, conflict, members,
  list-name, delete-task, and delete-list dialogs.
- The gap between a focused task row and its visible focus ring is removed with an explicit
  `focus-visible` outline.
- Dialog opening actions close competing overlays so two focus traps cannot be active at once.
- Existing import progress live regions, reduced-motion media query, responsive layouts, and
  icon-button labels were reviewed; no critical code-level issue was found in that review.

## Verification results

| Check | Result | Evidence / limitation |
|---|---|---|
| Keyboard create/complete/reorder/share/import/export/delete | **Partial** | Keyboard reorder and row activation implemented; full signed-in manual walkthrough not run |
| Dialog focus trap/restore | **Implemented, pending manual** | Shared `useDialogFocus` hook; no browser automation available |
| Icon-button accessible names | **Code review only** | New and existing controls use `aria-label`; axe not available |
| Import progress live region | **Pass by code review** | Progress containers use `aria-live="polite"` |
| Contrast | **Pending** | No Lighthouse/axe result available |
| Reduced motion | **Implemented** | Existing global `prefers-reduced-motion` CSS override |
| 200% zoom | **Pending** | No browser session available |
| Screen-reader sanity | **Pending** | No screen reader available |
| Empty/loading/error/offline/conflict/429/503 states | **Code review** | Kill-switch banner and error paths reviewed; manual pass pending |
| Initial JavaScript | **Pass: 188.22 KB gzipped** | `vite build`, single app chunk; budget <300 KB |
| Initial CSS | **7.70 KB gzipped** | `vite build` |
| LCP <2.5 s on simulated 4G | **Pending** | Lighthouse/WebPageTest unavailable |
| CLS <0.1 | **Pending** | Lighthouse unavailable |
| p95 list snapshot <300 ms | **Pending** | No deployed production environment or load harness |
| p95 task write <250 ms | **Pending** | No deployed production environment or load harness |

## Launch follow-up

Before launch, run the pending checks in a signed-in browser against the production deployment:

1. Keyboard-only walkthrough of create, complete, reorder, share, import, export, and delete.
2. axe/Lighthouse accessibility pass with no critical issues; record contrast and 200% zoom results.
3. Screen-reader pass over dialog labels and import progress announcements.
4. Lighthouse mobile run for LCP/CLS and a dev-environment measurement for snapshot/write p95.
5. Confirm the `/Figma` design parity checklist after any focus or layout change.

The only automated budget proven here is the initial JavaScript/CSS size; do not treat the pending
rows as passed.
