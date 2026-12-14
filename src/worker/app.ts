import { Hono } from "hono";
import { accountRoutes } from "./account/routes";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { API_PREFIX } from "../shared/constants";
import type { Env } from "./types";
import { verifyWithEnv } from "./auth/entra";
import { authMiddleware } from "./auth/middleware";
import type { TokenVerifier } from "./auth/types";
import { ensureUser } from "./auth/users";
import { jsonBodyLimitMiddleware } from "./http/body-limit";
import { isOriginAllowed } from "./http/cors";
import { errorResponse, statusToCode, type AppEnv } from "./http/errors";
import { exportRoutes } from "./export/routes";
import { inviteRoutes, listInviteRoutes, meInviteRoutes, previewInviteHandler } from "./invites/routes";
import { requestIdMiddleware } from "./http/request-id";
import { attachmentRoutes, taskAttachmentRoutes } from "./attachments/routes";
import { listRoutes } from "./lists/routes";
import { searchRoutes } from "./search/routes";
import { memberRoutes } from "./sharing/routes";
import { createGraphClient, type GraphClient } from "./imports/graph";
import { defaultImportProcessor, type ImportProcessor } from "./imports/processor";
import { createImportRoutes } from "./imports/routes";
import { listTaskRoutes, stepRoutes, taskRoutes } from "./tasks/routes";
import { viewRoutes } from "./views/routes";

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

export type AppOptions = {
  verifyToken?: TokenVerifier;
  importProcessor?: ImportProcessor;
  graphClient?: GraphClient;
};

export function createApp(options: AppOptions = {}) {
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

        return isOriginAllowed(origin, allowedOrigins(c.env as Env)) ? origin : null;
      },
      allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ALLOWED_HEADERS,
      exposeHeaders: ["ETag", "Retry-After"],
      maxAge: 600,
      credentials: false,
    }),
  );

  app.get("/health", (c) => c.json({ status: "ok" }));
  app.get(`${API_PREFIX}/invites/:token/preview`, previewInviteHandler);

  const api = new Hono<AppEnv>();

  api.use("*", authMiddleware(options.verifyToken ?? verifyWithEnv));

  api.get("/me", async (c) => {
    const claims = c.get("claims");

    if (!claims) {
      return errorResponse(c, 401, "unauthorized", "Authentication required");
    }

    const result = await ensureUser(c.env.DB, claims);

    return c.json({ ...result, pendingInviteCount: 0 });
  });

  api.route("/lists", listRoutes);
  api.route("/lists", listTaskRoutes);
  api.route("/lists", memberRoutes);
  api.route("/lists", listInviteRoutes);
  api.route("/invites", inviteRoutes);
  api.route("/me", meInviteRoutes);
  api.route("/me", accountRoutes);
  api.route("/me", exportRoutes);
  api.route("/tasks", taskRoutes);
  api.route("/tasks", taskAttachmentRoutes);
  api.route("/attachments", attachmentRoutes);
  api.route("/steps", stepRoutes);
  api.route("/views", viewRoutes);
  api.route("/search", searchRoutes);
  api.route(
    "/imports",
    createImportRoutes(
      options.importProcessor ?? defaultImportProcessor,
      options.graphClient ?? createGraphClient(),
    ),
  );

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
