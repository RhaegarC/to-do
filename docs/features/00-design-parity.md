# Design parity contract — `/Figma` to implementation

**Status:** Active for all UI-bearing features.

**Design source:** [`/Figma`](../../Figma) — the Figma Make React prototype
(`Figma/src/App.tsx`) and its visual system (`Figma/src/index.css`).

**Product source:** [`docs/PRD.md`](../PRD.md). The PRD is canonical for **scope and behavior**;
`/Figma` is canonical for **in-scope visual layout, spacing, typography, color, components, responsive
behavior, and states**.

Every UI-bearing feature is verified against this contract before it is archived. A UI feature is not
done because its tests pass; it is done when its in-scope surfaces match `/Figma` and every
deviation is recorded here or in the pull request.

## 1. What “parity” means

For every in-scope surface, the implementation must match:

- **Layout and structure** — sidebar width, task-pane composition, detail-pane width and placement,
  grouping, completed section, empty states.
- **Spacing and sizing** — paddings, gaps, row heights, control sizes, border radii, shadows.
- **Typography** — font family/stack, sizes, weights, line heights, truncation/ellipsis.
- **Color and theme** — light and dark tokens, selected/active/hover states, due-date tones,
  importance, completed treatment.
- **Components** — sidebar nav item, profile row, add-task composer, task row, check control, star,
  completed toggle, detail cards, steps, notes, action cards, footer.
- **Responsive behavior** — desktop three-pane, the 1100 px detail overlay, the 767 px mobile drawer
  and safe-area handling, touch target sizes.
- **States** — selected, completed, important, shared, viewer/editor/owner, empty, loading, error,
  offline, conflict, import progress, 429/503, kill switch.
- **Motion** — transitions and the `prefers-reduced-motion` override.
- **Accessibility** — visible focus, labels, contrast, keyboard operation. Where the design and
  WCAG 2.1 AA conflict, accessibility wins and the deviation is recorded.

## 2. Deliberate v1 deviations (hide, do not implement)

The prototype shows controls for features outside PRD v1. They are **hidden in v1**, not rendered as
disabled placeholders, to avoid implying unavailable behavior. These are recorded deviations, not
missed work:

| Design surface | Where | v1 treatment | Reason |
|---|---|---|---|
| Assignee avatar on task rows | `.row-assignee`, task rows | Hidden | PRD non-goal: per-task assignees |
| Assignee card in task detail | `.assignee-card`, "Nioh Cheng" | Hidden | PRD non-goal: per-task assignees |
| "Assigned to me" smart view | sidebar `smartViews` | Hidden | Depends on assignees; PRD non-goal |
| "Remind me" action | task detail `.schedule-card` | Hidden | PRD defers reminder delivery; `reminder_at` is imported only |
| "Flagged email" smart view | sidebar `smartViews` | Hidden | Not a v1 smart view; flagged-email lists import as normal lists |
| Smart-view order | sidebar `smartViews` | Use PRD order: My Day, Planned, Important, Tasks, Completed | Hiding out-of-scope views changes the prototype's order; PRD §8.1 is canonical |
| Static profile name/avatar as content | `.profile`, `.avatar` | Replaced by real signed-in user | Identity comes from the Worker, not mock data |
| Static seeded tasks/lists | `seedTasks`, `["Work","Personal","Home"]` | Replaced by API data | No mock business logic in production |

Do not delete these from `/Figma`; the design remains the reference for a later version. Hide them in
the implementation and record the omission in the PR.

## 3. Design coverage gaps (extend, do not invent a new style)

The prototype does not show every v1 surface. For missing screens, use the same tokens, typography,
spacing, component shapes, and interaction patterns as `/Figma`; do not invent a second visual
system.

| Surface | Feature | Handling |
|---|---|---|
| Sign-in / consent / admin-approval | 04 | Not in prototype; use the `/Figma` type/color system and PRD §8 |
| Share dialog, member list, role badges, transfer/leave | 11 | Shared indicator exists; the `.role-badge` style exists but is not rendered; extend both |
| Invite form, invite preview/accept, account switch | 12 | Extend the same patterns |
| Import wizard, progress, summary | 18 | Extend the detail-card and action-card patterns |
| Search input and results | 09 | Prototype renders a search trigger but no results UI; extend `.search-box` and task-row patterns |
| Mobile bottom bar | 08, 10 | The CSS defines `.mobile-bottom`, but the JSX does not render it; implement per PRD §8.1 using the same styling |
| Export confirmation and download | 21 | Extend the detail/action card patterns |
| Account deletion preconditions and confirmation | 22 | Extend the destructive-action and confirmation patterns |
| Offline, queued, conflict review, cache-purge notices | 19, 20 | Extend the banner/status patterns; no prototype state exists |
| 429/503 and kill-switch notices | 23 | Extend the empty/error state patterns |
| Completed smart view | 08 | Prototype shows a completed section, not a smart view; use the same row/group styling |
| Dark mode for missing screens | All UI | Derive from the prototype's `prefers-color-scheme: dark` tokens |

## 4. Prototype facts to reproduce

These are the concrete values the current `/Figma` prototype uses. They are the baseline; if the
design changes, update this table and the implementation together.

- **Shell:** sidebar `280px`, task pane `minmax(420px, 1fr)`, detail pane `450px` when active.
- **Breakpoints:** `1100px` turns the detail pane into a fixed overlay; `767px` turns the sidebar into
  a drawer and switches the task pane to the mobile layout.
- **Primary color:** `#2564cf`; dark `#1d4f9f`; soft `#e5efff`.
- **Ink / muted / line:** `#323130` / `#797775` / `#e1dfdd`.
- **App background:** `#f3f2f1`; sidebar `#f7f7f7`; cards `#fff`.
- **Dark mode:** app `#1b1a19`, sidebar `#202020`, cards `#292929`, line `#3b3a39`, accent `#69a7ff`.
- **Type:** `'Segoe UI', SegoeUI, system-ui, -apple-system, BlinkMacSystemFont, sans-serif`; base
  13–14px, headings 24px/34px mobile, detail title 18–20px.
- **Controls:** task row 50px, check control 21px, add-task 46px, detail cards 56–61px, radius 2–3px,
  subtle shadows.
- **Motion:** 0.15–0.24s ease; reduced motion disables transitions.
- **Background:** the task pane uses `default-task-background.jpeg` with a dark gradient; reproduce
  the asset and treatment, not a flat color.

## 5. Verification protocol

Run this for every UI-bearing feature before archiving:

1. Start the prototype: `cd Figma && npm run dev` (or use the Figma Make preview panel).
2. Capture reference screenshots at **1440 px**, **1024 px**, and **390 px** in light and dark.
3. Implement the feature in `/src/page` using the PRD behavior and the `/Figma` visual system.
4. Capture the same screens in the implementation at the same widths and themes.
5. Compare side by side: structure, spacing, type, color, component states, responsive behavior.
6. Check the feature's states: empty, loading, populated, completed, shared/role, error, offline,
   conflict, import, 429/503.
7. Keyboard-check the flow and confirm focus, labels, contrast, and reduced motion.
8. Record the evidence and any deviation in the PR. If a deviation is intentional, add it to §2 or
   §3 of this document.

**No screenshot, no parity claim.** A manual “looks right” note is not evidence.

## 6. Per-feature parity checklist

- [ ] Layout and pane widths match at 1440/1024/390.
- [ ] Mobile drawer, overlay, and safe-area behavior match at 767 px and below.
- [ ] Typography, spacing, color, radius, and shadow match the token table.
- [ ] Light and dark themes both match.
- [ ] Selected/active/hover/completed/important/due states match.
- [ ] Shared indicator and role badge match; viewer/editor/owner states are clear.
- [ ] Empty, loading, error, offline, conflict, import, 429/503 states use the same visual language.
- [ ] Out-of-scope controls from §2 are not rendered.
- [ ] Keyboard, focus, labels, contrast, and reduced motion pass.
- [ ] Screenshots and deviations are recorded in the PR.

## 7. Implementation rules

- Do not copy the prototype's mock state, seed data, or business logic into production. It is a
  visual reference; data comes from the Worker API.
- Do not copy the prototype's custom CSS class names wholesale. Map the tokens and patterns into the
  project's Tailwind/shadcn setup; the rendered result must match.
- The prototype uses React 19 and Tailwind v4; the production app uses Vite + React + Tailwind/shadcn.
  Adapt the implementation, not the design.
- If the design and PRD disagree on behavior, the PRD wins and the design deviation is recorded.
- If the design and WCAG disagree, accessibility wins and the deviation is recorded.
- No out-of-scope feature is added to satisfy the design; use §2.
