# Microsoft Entra ID setup

ToDo uses **one** Microsoft Entra app registration. It acts as both the SPA client and the API
resource. No client secret is needed.

## Create the registration

Create an app registration with:

- **Supported account types:** accounts in any organizational directory and personal Microsoft
  accounts.
- **Authentication → Platform:** Single-page application with redirect URIs for the production Pages
  origin and `http://localhost:5173`.
- **Expose an API → Application ID URI:** keep the default `api://<client-id>`.
- **Expose an API → Scope:** add `access_as_user`, enabled for admins and users.
- **API permissions:** add the app's own delegated `access_as_user` permission under **My APIs** and
  grant consent if prompted. No separate client pre-authorization is needed.
- **Optional claims:** add `email`, `preferred_username`, and `name` to the access token so the
  Worker can provision the user and match invitations.
- **Client secret:** none. The SPA uses authorization code + PKCE.

The registration supplies both the SPA client ID and the Worker's expected API audience. The SPA
requests `api://<client-id>/access_as_user`; the Worker accepts either the client GUID or the
`api://<client-id>` audience URI. Use the default Application ID URI; the current SPA scope builder
assumes it.

## Redirect and consent

- Add the production Pages origin and `http://localhost:5173` to the SPA redirect URIs.
- If a tenant blocks user consent, the app offers
  `https://login.microsoftonline.com/{tid}/adminconsent?client_id=<client-id>`.
- Microsoft publisher verification is a launch gate; see PRD §12.5.
- The SPA requests the Graph `Tasks.Read` scope only when the import feature needs it.

## Local configuration

Create `src/.env` from `src/.env.example`:

```text
VITE_ENTRA_SPA_CLIENT_ID=<client-id>
VITE_API_BASE_URL=http://localhost:8787
```

Create `src/.dev.vars` from `src/.dev.vars.example` (gitignored):

```text
ENTRA_API_CLIENT_ID=<client-id>
ALLOWED_ORIGINS=http://localhost:5173
```

Both files use the **same client ID**. The Worker derives `api://<client-id>`; there is no separate
API client ID or audience setting.

Never commit real `.env` or `.dev.vars` values. The Worker validates the bearer token against the
common JWKS, binds the issuer to the token's `tid`, checks the API audience, requires the
`access_as_user` scope, and accepts RS256 only. Personal-account tokens use the consumer tenant and
are accepted on the same path.

## Verification

- Anonymous `GET /api/v1/me` returns 401.
- A work/school account and a personal account can sign in and reach `/me`.
- The first call creates one user row; later calls update `last_seen_at` without duplicating.
- An expired, malformed, wrong-audience, wrong-issuer, wrong-scope, or non-RS256 token returns 401.
