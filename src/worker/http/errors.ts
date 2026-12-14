import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { EntraClaims } from "../auth/types";
import type { Env } from "../types";

export type ApiErrorCode =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "payload_too_large"
  | "validation_failed"
  | "rate_limited"
  | "service_unavailable"
  | "internal_error";

export type AppEnv = {
  Bindings: Env;
  Variables: {
    requestId: string;
    claims?: EntraClaims;
  };
};

export type AppContext = Context<AppEnv>;

export function statusToCode(status: number): ApiErrorCode {
  switch (status) {
    case 400:
      return "bad_request";
    case 401:
      return "unauthorized";
    case 403:
      return "forbidden";
    case 404:
      return "not_found";
    case 409:
      return "conflict";
    case 413:
      return "payload_too_large";
    case 422:
      return "validation_failed";
    case 429:
      return "rate_limited";
    case 503:
      return "service_unavailable";
    default:
      return status >= 500 ? "internal_error" : "bad_request";
  }
}

export function errorResponse(
  c: AppContext,
  status: number,
  code: ApiErrorCode,
  message: string,
  details: Record<string, unknown> | null = null,
) {
  return c.json(
    {
      error: {
        code,
        message,
        details,
        requestId: c.get("requestId") ?? "",
      },
    },
    status as ContentfulStatusCode,
  );
}
