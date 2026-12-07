import type { ZodType } from "zod";
import { errorResponse, type AppContext } from "./errors";

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; response: Response };

function validationFailure(
  c: AppContext,
  issues: ReadonlyArray<{ path: PropertyKey[]; code: string }>,
) {
  return errorResponse(c, 422, "validation_failed", "Request validation failed", {
    fields: issues.map((issue) => ({
      path: issue.path.map(String).join("."),
      code: issue.code,
    })),
  });
}

export async function parseJsonBody<T>(
  c: AppContext,
  schema: ZodType<T>,
): Promise<ValidationResult<T>> {
  let raw: unknown;

  try {
    raw = await c.req.json();
  } catch {
    return {
      ok: false,
      response: errorResponse(c, 400, "bad_request", "Request body must be valid JSON"),
    };
  }

  const parsed = schema.safeParse(raw);

  if (!parsed.success) {
    return { ok: false, response: validationFailure(c, parsed.error.issues) };
  }

  return { ok: true, data: parsed.data };
}

export function parseQuery<T>(c: AppContext, schema: ZodType<T>): ValidationResult<T> {
  const parsed = schema.safeParse(c.req.query());

  if (!parsed.success) {
    return { ok: false, response: validationFailure(c, parsed.error.issues) };
  }

  return { ok: true, data: parsed.data };
}

export function parseParams<T>(c: AppContext, schema: ZodType<T>): ValidationResult<T> {
  const parsed = schema.safeParse(c.req.param());

  if (!parsed.success) {
    return { ok: false, response: validationFailure(c, parsed.error.issues) };
  }

  return { ok: true, data: parsed.data };
}
