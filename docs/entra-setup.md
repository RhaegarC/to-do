# Microsoft Entra ID setup

For production, ToDo uses two Microsoft Entra app registrations: a public SPA client and an API that
exposes `access_as_user`. Neither registration needs a client secret.

For **local development only**, a single combined registration is supported; see
[Option B](#option-b--single-registration-for-local-development). Production remains on the
two-registration model in PRD FR-ID-02.

## 1. SPA registration

Create an app registration for the browser client:

- **Supported account types:** accounts in any organizational directory and personal Microsoft
  accounts.
- **Platform:** Single-page application.
- **Redirect URIs:** the production Pages origin and `http://localhost:5173`.
- **Client secret:** none. The SPA uses authorization code + PKCE.
- **Expose an API:** nothing on this registration.
- **API permissions:** none at registration time. The SPA requests the API scope below and the
  Graph `Tasks.Read` scope only when the import feature runs.

Record its **Application (client) ID** as `VITE_ENTRA_SPA_CLIENT_ID`.

## 2. API registration

Create a second app registration for the Worker API:

- **Supported account types:** accounts in any organizational directory and personal Microsoft
  accounts.
- **Application ID URI:** `api://<api-client-id>`.
- **Expose a scope:** `access_as_user`, enabled for admins and users.
- **Pre-authorized client:** add the SPA client ID under **Expose an API → Authorized client
  applications** for `access_as_user`.
- **Optional claims:** add `email`, `preferred_username`, and `name` to the access token so the
  Worker can provision the user and match invitations.
- **Client secret:** none for v1.

Record its **Application (client) ID** as `VITE_ENTRA_API_CLIENT_ID` for the SPA and
`ENTRA_API_CLIENT_ID` for the Worker. The Worker derives `api://<api-client-id>` when
`ENTRA_API_AUDIENCE` is omitted; set it only for a custom Application ID URI.

## Option B — single registration for local development

Use this only to get local sign-in working with one registration. Production should keep the
separate SPA and API registrations above so that client consent, API permissions, and future API
consumers stay independent.

Create one app registration that combines both roles:

- **Supported account types:** accounts in any organizational directory and personal Microsoft
  accounts.
- **Authentication → Platform:** Single-page application with redirect URI
  `http://localhost:5173`.
- **Expose an API → Application ID URI:** use the default `api://<client-id>`.
- **Expose an API → Scope:** add `access_as_user`, enabled for admins and users.
- **API permissions:** add the app's own delegated `access_as_user` permission under **My APIs**
  and grant consent if prompted. A self-permission is sufficient; no separate client
  pre-authorization is needed.
- **Optional claims:** add `email`, `preferred_username`, and `name` to the access token.
- **Client secret:** none.

Use the same client ID in both SPA and Worker settings:

```text
# src/.env
VITE_ENTRA_SPA_CLIENT_ID=<client-id>
VITE_API_BASE_URL=http://localhost:8787

# src/.dev.vars
ENTRA_API_CLIENT_ID=<client-id>
ALLOWED_ORIGINS=http://localhost:5173
```

`VITE_ENTRA_API_CLIENT_ID` may be omitted for a single registration; the SPA falls back to the SPA
client ID. Set it only when the API registration differs. The Worker derives `api://<client-id>`
when `ENTRA_API_AUDIENCE` is omitted. The current SPA builds
its scope as `api://<api-client-id>/access_as_user`, so keep the default Application ID URI. A
custom Application ID URI would need a small configuration change in
`src/page/src/auth/msal.ts`; set `ENTRA_API_AUDIENCE` explicitly if you do that.

## 3. Redirect and consent

- Add the Pages production origin and localhost to the SPA redirect URIs.
- If a tenant blocks user consent, the app offers
  `https://login.microsoftonline.com/{tid}/adminconsent?client_id=<spa-client-id>`.
- Microsoft publisher verification is a launch gate; see PRD §12.5.

## 4. Local configuration

For the production-parity two-registration setup, SPA values go in `src/.env`:

```text
VITE_ENTRA_SPA_CLIENT_ID=<spa-client-id>
VITE_ENTRA_API_CLIENT_ID=<api-client-id>
VITE_API_BASE_URL=http://localhost:8787
```

Worker values go in `src/.dev.vars` (gitignored; copy `.dev.vars.example`):

```text
ENTRA_API_CLIENT_ID=<api-client-id>
ALLOWED_ORIGINS=http://localhost:5173
```

The Worker derives `api://<api-client-id>`; set `ENTRA_API_AUDIENCE` only for a custom Application
ID URI. For the local single-registration shortcut, use the same `<client-id>` for
`VITE_ENTRA_SPA_CLIENT_ID` and `ENTRA_API_CLIENT_ID`; `VITE_ENTRA_API_CLIENT_ID` may be omitted
because the SPA falls back to the SPA client ID.

Never commit real `.env` or `.dev.vars` values. The Worker validates the bearer token against the
common JWKS, binds the issuer to the token's `tid`, checks the API audience, requires the
`access_as_user` scope, and accepts RS256 only. Personal-account tokens use the consumer tenant and
are accepted on the same path.

## 5. Verification

- Anonymous `GET /api/v1/me` returns 401.
- A work/school account and a personal account can sign in and reach `/me`.
- The first call creates one user row; later calls update `last_seen_at` without duplicating.
- An expired, malformed, wrong-audience, wrong-issuer, wrong-scope, or non-RS256 token returns 401.
