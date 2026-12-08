import { Hono } from "hono";
import { paginationQuerySchema } from "../../shared/schemas";
import type { SmartView } from "../../shared/views";
import { getCurrentUser } from "../auth/current-user";
import { errorResponse, type AppEnv } from "../http/errors";
import { parseQuery } from "../http/validation";
import { getView } from "./service";

export const viewRoutes = new Hono<AppEnv>();

const views: SmartView[] = ["my-day", "planned", "important", "tasks", "completed"];

for (const view of views) {
  viewRoutes.get(`/${view}`, async (c) => {
    const user = await getCurrentUser(c);

    if (!user) {
      return errorResponse(c, 401, "unauthorized", "Authentication required");
    }

    const query = parseQuery(c, paginationQuerySchema);

    if (!query.ok) {
      return query.response;
    }

    const result = await getView(c.env.DB, user.id, view, {
      limit: query.data.limit,
      cursor: query.data.cursor ?? null,
    });

    if (!result.ok) {
      return errorResponse(c, 422, "validation_failed", "Invalid completed cursor");
    }

    return c.json(result);
  });
}
