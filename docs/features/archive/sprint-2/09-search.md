# Feature 09 — Search

**Status:** Archived (complete)

**Priority:** 9

**Depends on:** 07

**PRD:** FR-SE-01–FR-SE-04

**Design:** [`/Figma`](../../../../Figma); see the [design parity contract](../../00-design-parity.md). The search
input, results list, and empty/error states are UI-bearing.

## Summary

Provide case-insensitive title/notes search across every list the caller can access, with escaped
wildcards, membership scoping, cursor pagination, and an open/completed filter. FTS5 is evaluated
in Sprint 1/M0; v1 uses `LIKE` unless FTS5 is proven stable.

## Scope

- Add `GET /search?q=&limit=&cursor=&state=open|completed|all`.
- Match title and notes with `LIKE` after escaping `%` and `_`; require 2–100 characters; limit 50
  results per page by default (server max 100).
- Join `list_members` so results are membership-scoped; return list and task identity plus an
  accessible snippet.
- Order open tasks first, then most recently updated; include a stable cursor.
- Build the search entry point, results list, list/task context, empty state, and error state.
- Record the FTS5 decision: if used, keep the same endpoint contract; if not, leave a note in the
  feature file and sprint log.

## Acceptance criteria

- [ ] Search matches title and notes case-insensitively; `%` and `_` are treated literally.
- [ ] A query shorter than 2 or longer than 100 characters is rejected with 422.
- [ ] Results never include a task from a list the caller cannot access; an IDOR fixture with two
  users and similar titles proves isolation.
- [ ] Pagination returns a stable cursor and honors the limit/max rules.
- [ ] The open/completed filter behaves as documented; default is all.
- [ ] Search UI matches the in-scope `/Figma` design and is verified manually.
- [ ] Unit, database, and host tiers pass.

## Tests (TDD) and verification

- **Unit tier:** wildcard escaping, length boundaries, filter parsing, snippet construction.
- **Database tier:** membership-scoped query, literal wildcard behaviour, cursor ordering, index
  review.
- **Host tier:** 401 anonymous, 422 boundaries, cross-user isolation, pagination.
- **Frontend:** manual search flow against `/Figma`.

## Non-goals

- Full-text ranking, stemming, fuzzy matching, or FTS5 as a requirement (evaluate, do not promise).
- Searching attachments or comments (no comments in v1).
- Saved searches or search history.

## Implementation decision

**2026-12-08:** v1 uses SQL `LIKE` with `ESCAPE` for literal `%`/`_` matching. FTS5 is not adopted:
the current query is membership-scoped and bounded, and the reviewed schema has no search index
that would make FTS5 a clear win. The endpoint contract stays unchanged if FTS5 replaces it later.
