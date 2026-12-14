import { Hono } from "hono";
import { isFreshAuthentication } from "../../shared/account";
import { accountDeleteSchema } from "../../shared/schemas";
import { getCurrentUser } from "../auth/current-user";
import { errorResponse, type AppEnv } from "../http/errors";
import { parseJsonBody } from "../http/validation";
import { deleteAccount, deletionPreflight } from "./service";

export const accountRoutes = new Hono<AppEnv>();

accountRoutes.get("/deletion", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  return c.json(await deletionPreflight(c.env.DB, user.id));
});

accountRoutes.delete("/", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const claims = c.get("claims");

  if (!isFreshAuthentication(claims?.iat)) {
    return errorResponse(
      c,
      403,
      "forbidden",
      "Sign in again before deleting your account",
    );
  }

  const parsed = await parseJsonBody(c, accountDeleteSchema);

  if (!parsed.ok) {
    return parsed.response;
  }

  const result = await deleteAccount(c.env.DB, user.id, c.env.BUCKET);

  if (!result.ok) {
    return errorResponse(
      c,
      409,
      "conflict",
      "Resolve the shared lists you own before deleting your account",
      { ownedSharedLists: result.ownedSharedLists },
    );
  }

  return c.body(null, 204);
});
