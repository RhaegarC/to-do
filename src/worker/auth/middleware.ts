import type { MiddlewareHandler } from "hono";
import { errorResponse, type AppEnv } from "../http/errors";
import { verifyWithEnv } from "./entra";
import type { TokenVerifier } from "./types";

export function authMiddleware(
  verifyToken: TokenVerifier = verifyWithEnv,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const authorization = c.req.header("authorization");

    if (!authorization?.startsWith("Bearer ")) {
      return errorResponse(c, 401, "unauthorized", "Authentication required");
    }

    const token = authorization.slice("Bearer ".length).trim();

    if (!token) {
      return errorResponse(c, 401, "unauthorized", "Authentication required");
    }

    try {
      const claims = await verifyToken(token, c.env);

      c.set("claims", claims);
      await next();
    } catch {
      return errorResponse(c, 401, "unauthorized", "Invalid or expired token");
    }
  };
}
