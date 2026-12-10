export type GraphResult<T> =
  | { status: "ok"; data: T }
  | { status: "throttled"; retryAfterSeconds: number }
  | { status: "unauthorized" }
  | { status: "error"; message: string };

export type GraphBinaryResult =
  | {
      status: "ok";
      body: ReadableStream;
      contentLength: number | null;
    }
  | { status: "throttled"; retryAfterSeconds: number }
  | { status: "unauthorized" }
  | { status: "error"; message: string };

export interface GraphClient {
  get<T>(token: string, path: string): Promise<GraphResult<T>>;
  getBinary?(token: string, path: string): Promise<GraphBinaryResult>;
}

function retryAfterSeconds(response: Response): number {
  const value = response.headers.get("retry-after");
  const seconds = Number(value);

  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 60;
}

type GraphErrorBody = {
  error?: { code?: string; message?: string };
};

const PROVIDER_HINTS: Record<string, string> = {
  MailboxNotEnabledForRESTAPI:
    "Microsoft To Do is not enabled for this account. Ask your Microsoft 365 administrator to enable it, or sign in with a personal Microsoft account.",
  ErrorAccessDenied:
    "Microsoft did not grant access to your To Do data. Consent to the Tasks.Read permission and try again.",
  ErrorInvalidIdMalformed:
    "Microsoft returned an item that cannot be imported. The remaining items will still be imported.",
};

async function providerError(response: Response): Promise<string> {
  let code: string | undefined;
  let message: string | undefined;

  try {
    const body = (await response.json()) as GraphErrorBody;
    code = body.error?.code;
    message = body.error?.message;
  } catch {
    // A non-JSON provider error falls back to the HTTP status.
  }

  if (code) {
    const hint = PROVIDER_HINTS[code] ?? message;
    return hint ? `${code}: ${hint}` : code;
  }

  return `Graph request failed (${response.status})`;
}

export function createGraphClient(fetcher: typeof fetch = fetch): GraphClient {
  return {
    async get<T>(token: string, path: string): Promise<GraphResult<T>> {
      const url = path.startsWith("http")
        ? path
        : `https://graph.microsoft.com/v1.0${path.startsWith("/") ? path : `/${path}`}`;

      try {
        const response = await fetcher(url, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
          },
        });

        if (response.status === 401) {
          return { status: "unauthorized" };
        }

        if (response.status === 429 || response.status === 503) {
          return {
            status: "throttled",
            retryAfterSeconds: retryAfterSeconds(response),
          };
        }

        if (!response.ok) {
          return { status: "error", message: await providerError(response) };
        }

        return { status: "ok", data: (await response.json()) as T };
      } catch {
        return { status: "error", message: "Graph request failed" };
      }
    },

    async getBinary(token, path): Promise<GraphBinaryResult> {
      const url = path.startsWith("http")
        ? path
        : `https://graph.microsoft.com/v1.0${path.startsWith("/") ? path : `/${path}`}`;

      try {
        const response = await fetcher(url, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/octet-stream",
          },
        });

        if (response.status === 401) {
          return { status: "unauthorized" };
        }

        if (response.status === 429 || response.status === 503) {
          return {
            status: "throttled",
            retryAfterSeconds: retryAfterSeconds(response),
          };
        }

        if (!response.ok || !response.body) {
          return { status: "error", message: await providerError(response) };
        }

        const length = Number(response.headers.get("content-length"));

        return {
          status: "ok",
          body: response.body,
          contentLength: Number.isFinite(length) && length >= 0 ? length : null,
        };
      } catch {
        return { status: "error", message: "Graph download failed" };
      }
    },
  };
}
