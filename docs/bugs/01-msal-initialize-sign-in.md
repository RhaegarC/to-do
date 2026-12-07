# Bug 01 — Microsoft sign-in could not be started

> Severity: Normal · Status: In review — PR [#20](https://github.com/RhaegarC/to-do/pull/20)
> Reported: 2026-12-07 · Feature: 04 (Entra sign-in and JWT validation)

## Summary

Clicking **Continue with Microsoft** on the local Pages app immediately shows
“Microsoft sign-in could not be started.” The browser never navigates to the Microsoft sign-in
page, so no account is established and no API call is made.

## Environment

- Local Pages app at `http://localhost:5173`
- Local Worker at `http://localhost:8787`
- `@azure/msal-browser` **5.31.0**
- One Entra app registration, `common` authority, redirect URI `http://localhost:5173`
- `VITE_ENTRA_SPA_CLIENT_ID` populated with a 36-character client ID; `VITE_API_BASE_URL` set

## Steps to reproduce

1. Start the local Worker and Pages app.
2. Open `http://localhost:5173` signed out.
3. Click **Continue with Microsoft**.

## Expected

The browser redirects to `login.microsoftonline.com`, the user signs in, and the app returns to
`http://localhost:5173` and loads `/api/v1/me`.

## Actual

The local error message appears immediately:
“Microsoft sign-in could not be started.” No navigation to Microsoft occurs.

## Triage

- **Security:** not a data-access or credential-issuance failure. No route serves another user's
  data, and the app never reached Microsoft to obtain a token.
- **Configuration check:** the SPA client ID and API base URL are populated; `isAuthConfigured` is
  true. The Worker client ID is populated. This is not a missing-value problem.
- **Severity:** Normal — local sign-in is unusable, but there is no data loss or exposure.
- **Path:** `fix/msal-initialize` off `develop`.

## Root cause

MSAL Browser v3+ requires `msalInstance.initialize()` before `handleRedirectPromise`,
`loginRedirect`, or any silent token call. The SPA constructed `PublicClientApplication` but never
called `initialize()`, so `loginRedirect` rejected with
`uninitialized_public_client_application`; the sign-in button’s catch converted that into the
generic local message.

A second latent issue was that `initializeAuth()` was not single-flight, so React StrictMode could
run `handleRedirectPromise` twice in development.

## Fix

- Add one module-level `msalInstance.initialize()` promise.
- Await it before `handleRedirectPromise`, `loginRedirect`, `acquireTokenSilent`, and logout.
- Make `initializeAuth()` return one shared promise so the redirect handler runs once.

PR: [#20](https://github.com/RhaegarC/to-do/pull/20) · Commit: `52bd516`.

## Regression tests

No automated regression test is added. The failure is in the browser/MSAL redirect path; the
project’s testing standard treats frontend integration as manual. The fix is verified by
typecheck, the Pages build, and the manual sign-in check below. A future browser-level test could
assert that `initialize()` resolves before `loginRedirect`.

## Verification

- `npm run typecheck` — passed
- `npm run build:page` — passed
- Manual after reloading the Vite dev server:
  - work/school account reaches Microsoft and returns to `/me`;
  - personal Microsoft account does the same.

If the browser reaches Microsoft but shows an Entra error, the remaining issue is registration
configuration, not this bug: check the SPA redirect URI, the exposed `access_as_user` scope, and the
“work/school + personal” account-type setting.

## Close checklist

- [ ] PR #20 merged to `develop`
- [ ] Manual work/school sign-in succeeds
- [ ] Manual personal-account sign-in succeeds
- [ ] Bug file moved to `docs/bugs/archive/`
- [ ] Bug log updated to the merged PR
