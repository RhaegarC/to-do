import { Hono } from "hono";
import {
  listParamsSchema,
  stepCreateSchema,
  stepParamsSchema,
  stepUpdateSchema,
  taskCompleteSchema,
  taskCreateSchema,
  taskListQuerySchema,
  taskMoveSchema,
  taskParamsSchema,
  taskReorderSchema,
  taskUpdateSchema,
} from "../../shared/schemas";
import { getCurrentUser } from "../auth/current-user";
import { etagMatches } from "../../shared/polling";
import { errorResponse, type AppContext, type AppEnv } from "../http/errors";
import { parseJsonBody, parseParams, parseQuery } from "../http/validation";
import { addToMyDay, removeFromMyDay } from "../views/service";
import {
  completeTask,
  createStep,
  createTask,
  deleteStep,
  deleteTask,
  getTaskForUser,
  listTasks,
  moveTask,
  taskSnapshotEtag,
  reorderTask,
  updateStep,
  updateTask,
  type StepWriteResult,
  type TaskWriteResult,
} from "./service";

export const listTaskRoutes = new Hono<AppEnv>();
export const taskRoutes = new Hono<AppEnv>();
export const stepRoutes = new Hono<AppEnv>();

function taskResultError(c: AppContext, result: Extract<TaskWriteResult, { ok: false }>) {
  switch (result.reason) {
    case "not_found":
      return errorResponse(c, 404, "not_found", "Task not found");
    case "forbidden":
      return errorResponse(c, 403, "forbidden", "You cannot modify this task");
    case "conflict":
      return errorResponse(c, 409, "conflict", "Task already exists");
    case "stale":
      return errorResponse(c, 409, "conflict", "Task has changed; reload and try again", {
        current: result.current,
      });
    case "limit":
      return errorResponse(c, 422, "validation_failed", "A task can have at most 200 steps");
    case "recurring":
      return errorResponse(
        c,
        422,
        "validation_failed",
        "Recurring tasks cannot be moved in this version",
      );
    case "same_list":
      return errorResponse(c, 422, "validation_failed", "Task is already in that list");
    case "invalid":
      return errorResponse(c, 422, "validation_failed", "A recurring task requires a due date");
  }
}

function stepResultError(c: AppContext, result: Extract<StepWriteResult, { ok: false }>) {
  switch (result.reason) {
    case "not_found":
      return errorResponse(c, 404, "not_found", "Step not found");
    case "forbidden":
      return errorResponse(c, 403, "forbidden", "You cannot modify this step");
    case "conflict":
      return errorResponse(c, 409, "conflict", "Step already exists");
    case "limit":
      return errorResponse(c, 422, "validation_failed", "A task can have at most 200 steps");
    case "stale":
      return errorResponse(c, 409, "conflict", "Step has changed; reload and try again", {
        current: result.current,
      });
  }
}

listTaskRoutes.get("/:id/tasks", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, listParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const query = parseQuery(c, taskListQuerySchema);

  if (!query.ok) {
    return query.response;
  }

  const result = await listTasks(c.env.DB, params.data.id, user.id, query.data.view);

  if (!result.ok) {
    return errorResponse(c, 404, "not_found", "List not found");
  }

  const etag = await taskSnapshotEtag(c.env.DB, params.data.id, user.id);

  if (etag && etagMatches(c.req.header("if-none-match") ?? null, etag)) {
    return c.body(null, 304, { ETag: etag });
  }

  return c.json({ tasks: result.tasks }, 200, etag ? { ETag: etag } : undefined);
});

listTaskRoutes.post("/:id/tasks", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, listParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const parsed = await parseJsonBody(c, taskCreateSchema);

  if (!parsed.ok) {
    return parsed.response;
  }

  const result = await createTask(c.env.DB, user.id, params.data.id, parsed.data);

  if (!result.ok) {
    return taskResultError(c, result);
  }

  return c.json({ task: result.task }, 201);
});

taskRoutes.get("/:id", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, taskParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const result = await getTaskForUser(c.env.DB, params.data.id, user.id);

  if (!result.ok) {
    return errorResponse(c, 404, "not_found", "Task not found");
  }

  return c.json({ task: result.task });
});

taskRoutes.patch("/:id", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, taskParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const parsed = await parseJsonBody(c, taskUpdateSchema);

  if (!parsed.ok) {
    return parsed.response;
  }

  const result = await updateTask(c.env.DB, user.id, params.data.id, parsed.data);

  if (!result.ok) {
    return taskResultError(c, result);
  }

  return c.json({ task: result.task });
});

taskRoutes.delete("/:id", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, taskParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const result = await deleteTask(c.env.DB, user.id, params.data.id, c.env.BUCKET);

  if (!result.ok) {
    return result.reason === "not_found"
      ? errorResponse(c, 404, "not_found", "Task not found")
      : errorResponse(c, 403, "forbidden", "You cannot delete this task");
  }

  return c.body(null, 204);
});

taskRoutes.post("/:id/reorder", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, taskParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const parsed = await parseJsonBody(c, taskReorderSchema);

  if (!parsed.ok) {
    return parsed.response;
  }

  const result = await reorderTask(c.env.DB, user.id, params.data.id, parsed.data);

  if (!result.ok) {
    return taskResultError(c, result);
  }

  return c.json({ task: result.task });
});

taskRoutes.post("/:id/move", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, taskParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const parsed = await parseJsonBody(c, taskMoveSchema);

  if (!parsed.ok) {
    return parsed.response;
  }

  const result = await moveTask(c.env.DB, user.id, params.data.id, parsed.data);

  if (!result.ok) {
    return taskResultError(c, result);
  }

  return c.json({ task: result.task });
});

taskRoutes.post("/:id/complete", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, taskParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const parsed = await parseJsonBody(c, taskCompleteSchema);

  if (!parsed.ok) {
    return parsed.response;
  }

  const result = await completeTask(c.env.DB, user.id, params.data.id, parsed.data);

  if (!result.ok) {
    return taskResultError(c, result);
  }

  return c.json({ task: result.task });
});

taskRoutes.post("/:id/my-day", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, taskParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const result = await addToMyDay(c.env.DB, user.id, params.data.id);

  if (!result.ok) {
    return errorResponse(c, 404, "not_found", "Task not found");
  }

  return c.body(null, 204);
});

taskRoutes.delete("/:id/my-day", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, taskParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const result = await removeFromMyDay(c.env.DB, user.id, params.data.id);

  if (!result.ok) {
    return errorResponse(c, 404, "not_found", "Task not found");
  }

  return c.body(null, 204);
});

taskRoutes.post("/:id/steps", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, taskParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const parsed = await parseJsonBody(c, stepCreateSchema);

  if (!parsed.ok) {
    return parsed.response;
  }

  const result = await createStep(c.env.DB, user.id, params.data.id, parsed.data);

  if (!result.ok) {
    return stepResultError(c, result);
  }

  return c.json({ step: result.step }, 201);
});

stepRoutes.patch("/:id", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, stepParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const parsed = await parseJsonBody(c, stepUpdateSchema);

  if (!parsed.ok) {
    return parsed.response;
  }

  const result = await updateStep(c.env.DB, user.id, params.data.id, parsed.data);

  if (!result.ok) {
    return stepResultError(c, result);
  }

  return c.json({ step: result.step });
});

stepRoutes.delete("/:id", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, stepParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const result = await deleteStep(c.env.DB, user.id, params.data.id);

  if (!result.ok) {
    return result.reason === "not_found"
      ? errorResponse(c, 404, "not_found", "Step not found")
      : errorResponse(c, 403, "forbidden", "You cannot delete this step");
  }

  return c.body(null, 204);
});
