import { Hono } from "hono";
import { listCreateSchema, listParamsSchema, listUpdateSchema } from "../../shared/schemas";
import { ensureUser } from "../auth/users";
import { errorResponse, type AppContext, type AppEnv } from "../http/errors";
import { parseJsonBody, parseParams } from "../http/validation";
import {
  createList,
  deleteList,
  getListForUser,
  getListsForUser,
  updateList,
  type ListResult,
} from "./service";

export const listRoutes = new Hono<AppEnv>();

async function currentUser(c: AppContext) {
  const claims = c.get("claims");

  if (!claims) {
    return null;
  }

  return (await ensureUser(c.env.DB, claims)).user;
}

function resultError(c: AppContext, result: Extract<ListResult, { ok: false }>) {
  switch (result.reason) {
    case "not_found":
      return errorResponse(c, 404, "not_found", "List not found");
    case "forbidden":
      return errorResponse(c, 403, "forbidden", "You cannot modify this list");
    case "conflict":
      return errorResponse(c, 409, "conflict", "List already exists");
    case "stale":
      return errorResponse(c, 409, "conflict", "List has changed; reload and try again", {
        current: result.current,
      });
  }
}

listRoutes.get("/", async (c) => {
  const user = await currentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  return c.json({ lists: await getListsForUser(c.env.DB, user.id) });
});

listRoutes.post("/", async (c) => {
  const user = await currentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const parsed = await parseJsonBody(c, listCreateSchema);

  if (!parsed.ok) {
    return parsed.response;
  }

  const result = await createList(c.env.DB, user.id, parsed.data);

  if (!result.ok) {
    return resultError(c, result);
  }

  return c.json({ list: result.list }, 201);
});

listRoutes.get("/:id", async (c) => {
  const user = await currentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, listParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const result = await getListForUser(c.env.DB, params.data.id, user.id);

  if (!result.ok) {
    return resultError(c, result);
  }

  return c.json({ list: result.list });
});

listRoutes.patch("/:id", async (c) => {
  const user = await currentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, listParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const parsed = await parseJsonBody(c, listUpdateSchema);

  if (!parsed.ok) {
    return parsed.response;
  }

  const result = await updateList(c.env.DB, user.id, params.data.id, parsed.data);

  if (!result.ok) {
    return resultError(c, result);
  }

  return c.json({ list: result.list });
});

listRoutes.delete("/:id", async (c) => {
  const user = await currentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, listParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const result = await deleteList(c.env.DB, user.id, params.data.id);

  if (!result.ok) {
    return resultError(c, result);
  }

  return c.body(null, 204);
});
