# Feature 12 — Invitations and email

**Status:** Archived (complete)

**Priority:** 12

**Depends on:** 11

**PRD:** FR-SH-02, FR-SH-03, FR-EM-01–FR-EM-05

**Design:** [`/Figma`](../../../../Figma); see the [design parity contract](../../00-design-parity.md). The invite
form, pending-invite list, invite preview, acceptance, and account-switch states are UI-bearing.

## Summary

Let an owner invite a person by email, with a hashed 7-day token, Resend delivery, a copyable
fallback link, enumeration-safe preview/acceptance, revoke/resend, and pending-invite surfacing for
the invitee. Accepted invitations join as members with full item-edit access; there is no role choice. This is the acquisition path for collaborators.

## Scope

- Add `POST /lists/:id/invites`, `GET /lists/:id/invites`, `DELETE
  /lists/:id/invites/:inviteId`, `POST /lists/:id/invites/:inviteId/resend`,
  `GET /invites/:token/preview`, `POST /invites/:token/accept`, and `GET /me/invites`.
- Generate a random 256-bit token; store only its SHA-256 hash; expire after 7 days; resending
  invalidates the old token; revoking is immediate.
- Accept only with a valid token and a signed-in user. If the account has a verified email claim, it
  must match the invite email case-insensitively; a mismatch offers account switching, not silent
  addition. With no email claim, token possession is sufficient and the owner sees the accepting
  account.
- Make preview/acceptance enumeration-safe: unknown, expired, revoked, and already-accepted tokens
  return the same non-disclosing response.
- Implement a Resend adapter behind an email-provider interface; bounded retries; a send failure
  leaves the invite valid and shows a copyable link.
- Rate-limit invites per user (20/hour) and per list; rate-limit the public preview per IP (30/min).
- Build the email-only invite form, pending invites, copyable link, failure notice, invite preview,
  accept, and account-switch screens.

## Acceptance criteria

- [ ] The owner can invite a person by email; the email contains the list name, inviter, and
  `/invite/{token}` link, and no task content.
- [ ] Only a hash of the token is stored; expired/revoked/unknown tokens fail enumeration-safely.
- [ ] A matching verified email accepts; a mismatched account is offered switching; an account with
  no email claim can accept with the token and is shown to the owner.
- [ ] Resend invalidates the old token and sends a new one; revoke is immediate.
- [ ] A Resend failure leaves the invite valid and shows a copyable link.
- [ ] `/me/invites` surfaces pending invites for the signed-in email without leaking other invites.
- [ ] Rate limits return 429 with `Retry-After`.
- [ ] Invite UI matches the in-scope `/Figma` design and is verified manually across two tenants.

## Tests (TDD) and verification

- **Unit tier:** token generation/hash, expiry, email normalization/matching, enumeration-safe
  response shape, rate-limit keying.
- **Database tier:** invite constraints, token hash uniqueness, revoke/resend state, accept
  transaction, cascade on list/user delete.
- **Host tier:** create/list/revoke/resend/preview/accept; 401, 403, 404, 409, 429; mismatched email;
  no-email fallback.
- **External service:** Resend is **verification-only** (no emulator). Verify delivery in dev with a
  test address and record the result; do not fake the provider.
- **Frontend:** manual invite/accept/switch flows against `/Figma`.

## Non-goals

- Anonymous or public share links (PRD non-goals).
- Inviting owners or transferring ownership (feature 11).
- Directory user search or tenant admin controls.
- Resend webhooks/bounce handling (open question in PRD §16; monitor manually for v1).
