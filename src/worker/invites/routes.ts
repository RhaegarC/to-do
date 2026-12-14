import { Hono } from "hono";
import { INVITE_PREVIEW_RATE_LIMIT_PER_MINUTE } from "../../shared/limits";
import {
  inviteCreateSchema,
  inviteListParamsSchema,
  inviteParamsSchema,
  inviteTokenParamsSchema,
} from "../../shared/schemas";
import { getCurrentUser } from "../auth/current-user";
import { errorResponse, type AppContext, type AppEnv } from "../http/errors";
import { SlidingWindowLimiter } from "../http/rate-limit";
import { parseJsonBody, parseParams } from "../http/validation";
import {
  acceptInvite,
  createInvite,
  listInvites,
  meInvites,
  previewInvite,
  resendInvite,
  revokeInvite,
  type InviteResult,
} from "./service";

export const listInviteRoutes = new Hono<AppEnv>();
export const inviteRoutes = new Hono<AppEnv>();
export const meInviteRoutes = new Hono<AppEnv>();

const previewLimiter = new SlidingWindowLimiter();

function inviteError(c: AppContext, reason: "not_found" | "forbidden" | "conflict") {
  switch (reason) {
    case "not_found":
      return errorResponse(c, 404, "not_found", "List or invitation not found");
    case "forbidden":
      return errorResponse(c, 403, "forbidden", "Only the list owner can manage invitations");
    case "conflict":
      return errorResponse(c, 409, "conflict", "An active invitation or member already exists");
  }
}

function inviteResult(c: AppContext, result: InviteResult) {
  if (result.ok) {
    return c.json(result, 201);
  }

  if (result.reason === "rate_limited") {
    c.header("Retry-After", String(result.retryAfterSeconds));
    return errorResponse(c, 429, "rate_limited", "Too many invitations; try again later");
  }

  return inviteError(c, result.reason);
}

export function previewInviteHandler(c: AppContext) {
  const params = parseParams(c, inviteTokenParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const ip =
    c.req.header("CF-Connecting-IP") ??
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown";

  const limit = previewLimiter.check(
    `preview:${ip}`,
    INVITE_PREVIEW_RATE_LIMIT_PER_MINUTE,
    60_000,
  );

  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSeconds));
    return errorResponse(c, 429, "rate_limited", "Too many preview requests");
  }

  return previewInvite(c.env.DB, params.data.token).then((result) => c.json(result));
}

listInviteRoutes.post("/:id/invites", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, inviteListParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const parsed = await parseJsonBody(c, inviteCreateSchema);

  if (!parsed.ok) {
    return parsed.response;
  }

  const result = await createInvite(c.env.DB, c.env, user.id, params.data.id, parsed.data.email);

  return inviteResult(c, result);
});

listInviteRoutes.get("/:id/invites", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, inviteListParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const result = await listInvites(c.env.DB, user.id, params.data.id);

  if (!result.ok) {
    return inviteError(c, result.reason);
  }

  return c.json({ invites: result.invites });
});

listInviteRoutes.delete("/:id/invites/:inviteId", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, inviteParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const result = await revokeInvite(c.env.DB, user.id, params.data.id, params.data.inviteId);

  if (!result.ok) {
    return inviteError(c, result.reason);
  }

  return c.body(null, 204);
});

listInviteRoutes.post("/:id/invites/:inviteId/resend", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, inviteParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const result = await resendInvite(
    c.env.DB,
    c.env,
    user.id,
    params.data.id,
    params.data.inviteId,
  );

  return inviteResult(c, result);
});

inviteRoutes.post("/:token/accept", async (c) => {
  const user = await getCurrentUser(c);
  const claims = c.get("claims");

  if (!user || !claims) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, inviteTokenParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const result = await acceptInvite(c.env.DB, user.id, claims, params.data.token);

  if (!result.ok) {
    if (result.reason === "email_mismatch") {
      return errorResponse(
        c,
        409,
        "conflict",
        "This invitation belongs to a different email address",
        { email: result.email ?? null },
      );
    }

    return errorResponse(c, 404, "not_found", "Invitation not found");
  }

  return c.json(result);
});

meInviteRoutes.get("/invites", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  return c.json({ invites: await meInvites(c.env.DB, user.email) });
});
