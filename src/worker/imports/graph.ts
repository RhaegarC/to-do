export type GraphResult<T> =
  | { status: "ok"; data: T }
  | { status: "throttled"; retryAfterSeconds: number }
  | { status: "unauthorized" }
  | { status: "error"; message: string };

export interface GraphClient {
  get<T>(token: string, path: string): Promise<GraphResult<T>>;
}

function retryAfterSeconds(response: Response): number {
  const value = response.headers.get("retry-after");
  const seconds = Number(value);

  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 60;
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
          return { status: "error", message: `Graph request failed (${response.status})` };
        }

        return { status: "ok", data: (await response.json()) as T };
      } catch {
        return { status: "error", message: "Graph request failed" };
      }
    },
  };
}
