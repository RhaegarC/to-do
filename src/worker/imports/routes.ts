import { Hono } from "hono";
import { IMPORT_TICK_RATE_LIMIT_PER_MINUTE } from "../../shared/limits";
import {
  importCreateSchema,
  importParamsSchema,
  importTickSchema,
} from "../../shared/schemas";
import { getCurrentUser } from "../auth/current-user";
import { errorResponse, type AppEnv } from "../http/errors";
import { killSwitchEnabled, killSwitchResponse } from "../http/kill-switch";
import { consumeRateLimit } from "../http/rate-counter";
import { parseJsonBody, parseParams } from "../http/validation";
import type { GraphClient } from "./graph";
import type { ImportProcessor } from "./processor";
import {
  cancelImport,
  getImportJob,
  listImportJobs,
  startImport,
  tickImport,
} from "./service";

export function createImportRoutes(
  processor: ImportProcessor,
  graph: GraphClient,
) {
  const routes = new Hono<AppEnv>();

  routes.post("/", async (c) => {
    if (killSwitchEnabled(c.env)) {
      return killSwitchResponse(c);
    }

    const user = await getCurrentUser(c);

    if (!user) {
      return errorResponse(c, 401, "unauthorized", "Authentication required");
    }

    const parsed = await parseJsonBody(c, importCreateSchema);

    if (!parsed.ok) {
      return parsed.response;
    }

    const result = await startImport(c.env.DB, user.id, parsed.data.includeShared);

    if (!result.ok) {
      return errorResponse(c, 409, "conflict", "An import job is already active");
    }

    return c.json({ job: result.job }, 201);
  });

  routes.get("/", async (c) => {
    const user = await getCurrentUser(c);

    if (!user) {
      return errorResponse(c, 401, "unauthorized", "Authentication required");
    }

    return c.json({ jobs: await listImportJobs(c.env.DB, user.id) });
  });

  routes.get("/:id", async (c) => {
    const user = await getCurrentUser(c);

    if (!user) {
      return errorResponse(c, 401, "unauthorized", "Authentication required");
    }

    const params = parseParams(c, importParamsSchema);

    if (!params.ok) {
      return params.response;
    }

    const result = await getImportJob(c.env.DB, user.id, params.data.id);

    if (!result.ok) {
      return errorResponse(c, 404, "not_found", "Import job not found");
    }

    return c.json({ job: result.job });
  });

  routes.post("/:id/tick", async (c) => {
    if (killSwitchEnabled(c.env)) {
      return killSwitchResponse(c);
    }

    const user = await getCurrentUser(c);

    if (!user) {
      return errorResponse(c, 401, "unauthorized", "Authentication required");
    }

    const params = parseParams(c, importParamsSchema);

    if (!params.ok) {
      return params.response;
    }

    const graphToken = c.req.header("x-graph-access-token")?.trim();

    if (!graphToken) {
      return errorResponse(c, 400, "bad_request", "X-Graph-Access-Token is required");
    }

    const parsed = await parseJsonBody(c, importTickSchema);

    if (!parsed.ok) {
      return parsed.response;
    }

    const limit = await consumeRateLimit(
      c.env.DB,
      `import-tick:${user.id}`,
      IMPORT_TICK_RATE_LIMIT_PER_MINUTE,
      60_000,
    );

    if (!limit.allowed) {
      c.header("Retry-After", String(limit.retryAfterSeconds));
      return errorResponse(c, 429, "rate_limited", "Too many import ticks; slow down");
    }

    const result = await tickImport(
      c.env.DB,
      processor,
      graph,
      user.id,
      params.data.id,
      graphToken,
      parsed.data.cursor ?? null,
      c.env.BUCKET,
    );

    if (!result.ok) {
      return result.reason === "not_found"
        ? errorResponse(c, 404, "not_found", "Import job not found")
        : errorResponse(c, 409, "conflict", "Import job is not active or is being ticked");
    }

    if (result.result.status === "failed") {
      return errorResponse(c, 500, "internal_error", "Import tick failed", {
        providerError: result.result.error,
      });
    }

    return c.json(result.result);
  });

  routes.post("/:id/cancel", async (c) => {
    const user = await getCurrentUser(c);

    if (!user) {
      return errorResponse(c, 401, "unauthorized", "Authentication required");
    }

    const params = parseParams(c, importParamsSchema);

    if (!params.ok) {
      return params.response;
    }

    const result = await cancelImport(c.env.DB, user.id, params.data.id);

    if (!result.ok) {
      return result.reason === "not_found"
        ? errorResponse(c, 404, "not_found", "Import job not found")
        : errorResponse(c, 409, "conflict", "Import job is already finished");
    }

    return c.body(null, 204);
  });

  return routes;
}
