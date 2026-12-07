import { PublicClientApplication, type AccountInfo } from "@azure/msal-browser";

const spaClientId = import.meta.env.VITE_ENTRA_SPA_CLIENT_ID;
const configuredApiClientId = import.meta.env.VITE_ENTRA_API_CLIENT_ID;
const apiClientId = configuredApiClientId ?? spaClientId;

export const apiBaseUrl = import.meta.env.VITE_API_BASE_URL;
export const apiScope = apiClientId ? `api://${apiClientId}/access_as_user` : "";
export const isAuthConfigured = Boolean(spaClientId && apiClientId && apiBaseUrl);

export const msalInstance = spaClientId
  ? new PublicClientApplication({
      auth: {
        clientId: spaClientId,
        authority: "https://login.microsoftonline.com/common",
        redirectUri: window.location.origin,
      },
      cache: {
        cacheLocation: "localStorage",
      },
    })
  : null;

export async function initializeAuth(): Promise<AccountInfo | null> {
  if (!msalInstance) {
    return null;
  }

  const result = await msalInstance.handleRedirectPromise();

  return result?.account ?? msalInstance.getAllAccounts()[0] ?? null;
}

export async function signIn(): Promise<void> {
  if (!msalInstance) {
    throw new Error("Microsoft sign-in is not configured.");
  }

  await msalInstance.loginRedirect({ scopes: [apiScope] });
}

export async function getApiToken(account: AccountInfo): Promise<string> {
  if (!msalInstance) {
    throw new Error("Microsoft sign-in is not configured.");
  }

  const result = await msalInstance.acquireTokenSilent({
    account,
    scopes: [apiScope],
  });

  return result.accessToken;
}

export async function signOut(account: AccountInfo): Promise<void> {
  if (!msalInstance) {
    return;
  }

  await msalInstance.logoutRedirect({ account });
}

export function adminConsentUrl(tenantId: string): string | null {
  if (!spaClientId || !tenantId) {
    return null;
  }

  return `https://login.microsoftonline.com/${encodeURIComponent(
    tenantId,
  )}/adminconsent?client_id=${encodeURIComponent(spaClientId)}`;
}
