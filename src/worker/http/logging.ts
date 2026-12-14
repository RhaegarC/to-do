import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "./errors";

export type RequestLog = {
  type: "request";
  requestId: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  userId?: string;
};

export function redactPath(path: string): string {
  return path
    .replace(/^(\/api\/v1\/invites\/)[^/]+/, "$1[redacted]")
    .replace(
      /^(\/api\/v1\/me\/export\/attachments\/)[^/]+/,
      "$1[redacted]",
    );
}

export function requestLog(input: {
  requestId: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  userId?: string;
}): RequestLog {
  return {
    type: "request",
    requestId: input.requestId,
    method: input.method,
    path: redactPath(input.path),
    status: input.status,
    durationMs: input.durationMs,
    ...(input.userId ? { userId: input.userId } : {}),
  };
}

export const requestLoggingMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const started = Date.now();
  let status = 500;

  try {
    await next();
    status = c.res.status;
  } catch (error) {
    status = 500;
    throw error;
  } finally {
    if (c.env.LOG_REQUESTS !== "false") {
      const claims = c.get("claims");

      console.log(
        JSON.stringify(
          requestLog({
            requestId: c.get("requestId") ?? "",
            method: c.req.method,
            path: c.req.path,
            status,
            durationMs: Date.now() - started,
            userId: claims?.oid,
          }),
        ),
      );
    }
  }
};
