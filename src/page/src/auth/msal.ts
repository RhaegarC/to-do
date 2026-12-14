import {
  InteractionRequiredAuthError,
  PublicClientApplication,
  type AccountInfo,
} from "@azure/msal-browser";

const clientId = import.meta.env.VITE_ENTRA_SPA_CLIENT_ID;

export const apiBaseUrl = import.meta.env.VITE_API_BASE_URL;
export const apiScope = clientId ? `api://${clientId}/access_as_user` : "";
export const graphScope = "https://graph.microsoft.com/Tasks.Read";
export const isAuthConfigured = Boolean(clientId && apiBaseUrl);

export const msalInstance = clientId
  ? new PublicClientApplication({
      auth: {
        clientId,
        authority: "https://login.microsoftonline.com/common",
        redirectUri: window.location.origin,
      },
      cache: {
        cacheLocation: "localStorage",
      },
    })
  : null;

// MSAL Browser v3+ requires initialize() before handleRedirectPromise or any
// interactive/silent token call. Keep one promise so StrictMode cannot run it twice.
const initialization = msalInstance ? msalInstance.initialize() : Promise.resolve();
let authInitialization: Promise<AccountInfo | null> | null = null;

export function initializeAuth(): Promise<AccountInfo | null> {
  authInitialization ??= (async () => {
    if (!msalInstance) {
      return null;
    }

    await initialization;
    const result = await msalInstance.handleRedirectPromise();

    return result?.account ?? msalInstance.getAllAccounts()[0] ?? null;
  })();

  return authInitialization;
}

export async function signIn(): Promise<void> {
  if (!msalInstance) {
    throw new Error("Microsoft sign-in is not configured.");
  }

  await initialization;
  await msalInstance.loginRedirect({ scopes: [apiScope] });
}

export async function getApiToken(account: AccountInfo): Promise<string> {
  if (!msalInstance) {
    throw new Error("Microsoft sign-in is not configured.");
  }

  await initialization;
  const result = await msalInstance.acquireTokenSilent({
    account,
    scopes: [apiScope],
  });

  return result.accessToken;
}

export async function getGraphToken(
  account: AccountInfo,
  interactive = false,
): Promise<string> {
  if (!msalInstance) {
    throw new Error("Microsoft sign-in is not configured.");
  }

  await initialization;

  try {
    const result = await msalInstance.acquireTokenSilent({
      account,
      scopes: [graphScope],
    });

    return result.accessToken;
  } catch (error) {
    if (!interactive || !(error instanceof InteractionRequiredAuthError)) {
      throw error;
    }
  }

  const result = await msalInstance.acquireTokenPopup({
    account,
    scopes: [graphScope],
  });

  return result.accessToken;
}

export async function reauthenticate(account: AccountInfo): Promise<string> {
  if (!msalInstance) {
    throw new Error("Microsoft sign-in is not configured.");
  }

  await initialization;
  const result = await msalInstance.acquireTokenPopup({
    account,
    scopes: [apiScope],
    prompt: "login",
  });

  return result.accessToken;
}

export async function signOut(account: AccountInfo): Promise<void> {
  if (!msalInstance) {
    return;
  }

  await initialization;
  await msalInstance.logoutRedirect({ account });
}

export function adminConsentUrl(tenantId: string): string | null {
  if (!clientId || !tenantId) {
    return null;
  }

  return `https://login.microsoftonline.com/${encodeURIComponent(
    tenantId,
  )}/adminconsent?client_id=${encodeURIComponent(clientId)}`;
}
