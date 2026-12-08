import { Hono } from "hono";
import {
  memberParamsSchema,
  memberRoleUpdateSchema,
  transferOwnershipSchema,
} from "../../shared/schemas";
import { getCurrentUser } from "../auth/current-user";
import { errorResponse, type AppContext, type AppEnv } from "../http/errors";
import { parseJsonBody, parseParams } from "../http/validation";
import {
  changeMemberRole,
  leaveList,
  listMembers,
  removeMember,
  transferOwnership,
} from "./service";

export const memberRoutes = new Hono<AppEnv>();

function memberError(
  c: AppContext,
  reason: "not_found" | "forbidden" | "invalid",
) {
  switch (reason) {
    case "not_found":
      return errorResponse(c, 404, "not_found", "List or member not found");
    case "forbidden":
      return errorResponse(c, 403, "forbidden", "Only the list owner can manage members");
    case "invalid":
      return errorResponse(c, 422, "validation_failed", "This membership change is not allowed");
  }
}

memberRoutes.get("/:id/members", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(
    c,
    memberParamsSchema.pick({ id: true }),
  );

  if (!params.ok) {
    return params.response;
  }

  const result = await listMembers(c.env.DB, user.id, params.data.id);

  if (!result.ok) {
    return errorResponse(c, 404, "not_found", "List not found");
  }

  return c.json({ members: result.members });
});

memberRoutes.patch("/:id/members/:userId", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, memberParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const parsed = await parseJsonBody(c, memberRoleUpdateSchema);

  if (!parsed.ok) {
    return parsed.response;
  }

  const result = await changeMemberRole(
    c.env.DB,
    user.id,
    params.data.id,
    params.data.userId,
    parsed.data.role,
  );

  if (!result.ok) {
    return memberError(c, result.reason);
  }

  return c.json({ member: result.member });
});

memberRoutes.delete("/:id/members/:userId", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, memberParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const result = await removeMember(c.env.DB, user.id, params.data.id, params.data.userId);

  if (!result.ok) {
    return memberError(c, result.reason);
  }

  return c.body(null, 204);
});

memberRoutes.post("/:id/leave", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, memberParamsSchema.pick({ id: true }));

  if (!params.ok) {
    return params.response;
  }

  const result = await leaveList(c.env.DB, user.id, params.data.id);

  if (!result.ok) {
    return memberError(c, result.reason);
  }

  return c.body(null, 204);
});

memberRoutes.post("/:id/transfer", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, memberParamsSchema.pick({ id: true }));

  if (!params.ok) {
    return params.response;
  }

  const parsed = await parseJsonBody(c, transferOwnershipSchema);

  if (!parsed.ok) {
    return parsed.response;
  }

  const result = await transferOwnership(
    c.env.DB,
    user.id,
    params.data.id,
    parsed.data.userId,
  );

  if (!result.ok) {
    return memberError(c, result.reason);
  }

  return c.json({ members: result.members });
});
