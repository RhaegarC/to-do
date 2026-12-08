import { Hono } from "hono";
import { searchQuerySchema } from "../../shared/schemas";
import { getCurrentUser } from "../auth/current-user";
import { errorResponse, type AppEnv } from "../http/errors";
import { parseQuery } from "../http/validation";
import { searchTasks } from "./service";

export const searchRoutes = new Hono<AppEnv>();

searchRoutes.get("/", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const query = parseQuery(c, searchQuerySchema);

  if (!query.ok) {
    return query.response;
  }

  const result = await searchTasks(c.env.DB, user.id, {
    q: query.data.q,
    state: query.data.state,
    limit: query.data.limit,
    cursor: query.data.cursor ?? null,
  });

  if (!result.ok) {
    return errorResponse(c, 422, "validation_failed", "Invalid search cursor");
  }

  return c.json(result);
});
