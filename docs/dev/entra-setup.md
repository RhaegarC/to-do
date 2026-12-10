# Microsoft Entra ID setup

ToDo uses **one** Microsoft Entra app registration. It acts as both the SPA client and the API
resource. No client secret is needed.

Open the [Entra admin center](https://entra.microsoft.com) and go to
**Applications → App registrations**. You need permission to create app registrations and, for the
consent steps, an administrator role such as **Global Administrator**, **Privileged Role
Administrator**, or **Cloud Application Administrator**. If you cannot grant admin consent, a
tenant administrator must do it, or users will be prompted for consent if the tenant allows it.

## 1. Create the registration

1. Select **New registration**.
2. **Name:** enter `ToDo` (or any name; it is not used by the app).
3. **Supported account types:** select
   **Accounts in any organizational directory (Any Microsoft Entra ID tenant - Multitenant) and
   personal Microsoft accounts (e.g. Skype, Xbox)**.
4. **Redirect URI:** choose **Single-page application (SPA)** and enter
   `http://localhost:5173`.
5. Select **Register**.
6. On **Overview**, copy the **Application (client) ID**. This single value is used as both
   `VITE_ENTRA_SPA_CLIENT_ID` and `ENTRA_API_CLIENT_ID`.
7. Copy the **Directory (tenant) ID** as well; it is needed for the admin-consent fallback and for
   troubleshooting.

## 2. Add redirect URIs

1. Open **Manage → Authentication**.
2. Under **Single-page application**, confirm `http://localhost:5173` is listed.
3. Select **Add URI** and add the production Pages origin, for example
   `https://todo.example.com`. Use the exact origin with no trailing slash and no path.
4. Leave **Implicit grant and hybrid flows** unchecked. MSAL uses authorization code + PKCE.
5. Leave **Allow public client flows** set to **No**.
6. Select **Save**.

Do not add unstable Pages preview URLs. Point previews at the dev Worker and allow only the
production origin plus localhost in the Worker's `ALLOWED_ORIGINS`.

## 3. Expose the API scope

1. Open **Manage → Expose an API**.
2. Next to **Application ID URI**, select **Add** or **Edit** and keep the default
   `api://<client-id>`. The SPA builds its API scope from this default; if you change it, update
   `apiScope` in `src/page/src/auth/msal.ts`.
3. Select **Add a scope** and enter:
   - **Scope name:** `access_as_user`
   - **Who can consent:** **Admins and users**
   - **Admin consent display name:** `Access ToDo as the signed-in user`
   - **Admin consent description:** `Allows ToDo to call its API as the signed-in user.`
   - **User consent display name:** `Access ToDo as yourself`
   - **User consent description:** `Allows ToDo to access your lists and tasks.`
   - **State:** **Enabled**
4. Select **Add scope**.

## 4. Add API permissions

Open **Manage → API permissions**. Add both permissions below.

### ToDo's own API

1. Select **Add a permission**.
2. Select **My APIs** (or **APIs my organization uses** if the app is not listed under My APIs).
3. Select the `ToDo` registration.
4. Select **Delegated permissions**.
5. Select `access_as_user` and then **Add permissions**.

No separate client pre-authorization is needed because the SPA and the API are the same
registration.

### Microsoft Graph

1. Select **Add a permission**.
2. Select **Microsoft APIs → Microsoft Graph**.
3. Select **Delegated permissions**.
4. Search for and select **`Tasks.Read`**.
5. Select **Add permissions**.

`Tasks.Read` is the only Graph permission required. It covers lists, tasks, steps, linked resources,
and attachment reads. Do **not** add `Tasks.ReadWrite`; the importer never writes to Microsoft To Do.

### Grant consent

1. On **API permissions**, confirm both permissions are listed with the status **Granted for
   <tenant>** or **Not granted**.
2. If you have an administrator role, select **Grant admin consent for <tenant>** and confirm.
3. If you cannot grant tenant-wide consent, users will be asked to consent on first use where the
   tenant allows user consent. On tenants that block user consent, use the admin-consent fallback in
   section 7.

A work/school account can still receive `403` with `MailboxNotEnabledForRESTAPI` even when the
permission is correct. That means Microsoft To Do is not enabled for that mailbox, not that the app
registration is wrong.

## 5. Add optional claims

The Worker reads `oid` and `tid` from the validated token and uses `name`, `preferred_username`, and
the optional `email` claim to provision the user and match invitations.

1. Open **Manage → Token configuration**.
2. Select **Add optional claim**.
3. Select **Access** as the token type.
4. Select `email`, `preferred_username`, and `name`.
5. Select **Add**.
6. If the portal asks to add Microsoft Graph permissions needed for the claims, accept and grant
   consent.

If the `email` claim is unavailable for a personal account, the Worker falls back to
`preferred_username`; both are accepted.

## 6. Do not create a client secret

Open **Manage → Certificates & secrets** only to confirm there is no client secret. The SPA is a
public client using authorization code + PKCE; the Worker validates bearer tokens and never holds a
Microsoft client secret.

## 7. Admin-consent fallback

When a tenant blocks user consent, the app shows a link to:

```text
https://login.microsoftonline.com/{tenant-id}/adminconsent?client_id={client-id}
```

Open it as a tenant administrator. The page grants the permissions configured in section 4 for the
whole tenant. `{tenant-id}` must be a real tenant GUID or domain; the `common` endpoint cannot grant
admin consent. Personal Microsoft accounts do not have a tenant administrator and are consented by
the user.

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
API client ID or audience setting. Restart Vite and the Worker after changing either file.

Graph access needs no additional environment variable or Worker secret. The SPA acquires the Graph
token and passes it per import tick in `X-Graph-Access-Token`; the Worker discards it after the
request.

Never commit real `.env` or `.dev.vars` values. The Worker validates the bearer token against the
common JWKS, binds the issuer to the token's `tid`, checks the API audience, requires the
`access_as_user` scope, and accepts RS256 only. Personal-account tokens use the consumer tenant and
are accepted on the same path.

## Verification

- **Overview → Application (client) ID** matches both variables in `src/.env` and `src/.dev.vars`.
- **Authentication** lists the localhost and production SPA redirect URIs.
- **Expose an API** lists `api://<client-id>/access_as_user` as enabled for admins and users.
- **API permissions** lists delegated `access_as_user` and delegated Microsoft Graph `Tasks.Read`.
  Both show tenant consent (or are intentionally left for user consent).
- Anonymous `GET /api/v1/me` returns 401.
- A work/school account and a personal account can sign in and reach `/me`.
- The first call creates one user row; later calls update `last_seen_at` without duplicating.
- An expired, malformed, wrong-audience, wrong-issuer, wrong-scope, or non-RS256 token returns 401.
- A Graph token acquired for `https://graph.microsoft.com/Tasks.Read` returns `200` from
  `GET https://graph.microsoft.com/v1.0/me/todo/lists`. A `403` with
  `MailboxNotEnabledForRESTAPI` means the account itself has no To Do mailbox, not a misconfigured
  app registration.
