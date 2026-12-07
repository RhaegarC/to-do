import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { API_PREFIX } from "../shared/constants";
import type { Env } from "./types";
import { jsonBodyLimitMiddleware } from "./http/body-limit";
import { errorResponse, statusToCode, type AppEnv } from "./http/errors";
import { requestIdMiddleware } from "./http/request-id";

const DEFAULT_ALLOWED_ORIGIN = "http://localhost:5173";
const ALLOWED_HEADERS = [
  "Authorization",
  "Content-Type",
  "X-Graph-Access-Token",
  "If-None-Match",
  "Idempotency-Key",
];

function allowedOrigins(env: Env): string[] {
  return (env.ALLOWED_ORIGINS ?? DEFAULT_ALLOWED_ORIGIN)
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function createApp() {
  const app = new Hono<AppEnv>();

  app.use("*", requestIdMiddleware);
  app.use("*", jsonBodyLimitMiddleware);
  app.use(
    "*",
    cors({
      origin: (origin, c) => {
        if (!origin) {
          return undefined;
        }

        return allowedOrigins(c.env as Env).includes(origin) ? origin : null;
      },
      allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ALLOWED_HEADERS,
      maxAge: 600,
      credentials: false,
    }),
  );

  app.get("/health", (c) => c.json({ status: "ok" }));

  const api = new Hono<AppEnv>();
  api.notFound((c) => errorResponse(c, 404, "not_found", "Not found"));
  app.route(API_PREFIX, api);

  app.notFound((c) => errorResponse(c, 404, "not_found", "Not found"));

  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return errorResponse(
        c,
        error.status,
        statusToCode(error.status),
        error.message || "Request failed",
      );
    }

    return errorResponse(c, 500, "internal_error", "Unexpected error");
  });

  return app;
}
