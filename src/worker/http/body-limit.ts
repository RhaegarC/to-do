import type { MiddlewareHandler } from "hono";
import { errorResponse, type AppEnv } from "./errors";

export const JSON_BODY_LIMIT_BYTES = 1_048_576;

export const jsonBodyLimitMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const contentType = c.req.header("content-type")?.toLowerCase() ?? "";

  if (!contentType.includes("application/json")) {
    await next();
    return;
  }

  const declaredLength = c.req.header("content-length");
  let length = declaredLength === undefined ? Number.NaN : Number(declaredLength);

  if (!Number.isFinite(length)) {
    length = (await c.req.raw.clone().arrayBuffer()).byteLength;
  }

  if (length > JSON_BODY_LIMIT_BYTES) {
    return errorResponse(c, 413, "payload_too_large", "JSON body exceeds 1 MB");
  }

  await next();
};
