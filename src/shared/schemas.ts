import { z } from "zod";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "./constants";

export const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z.string().min(1).optional(),
});

export const taskTitleSchema = z.string().trim().min(1).max(1_000);
export const taskNotesSchema = z.string().max(100_000);

export const listNameSchema = z.string().trim().min(1).max(200);
export const sortKeySchema = z.string().min(1).max(255).regex(/^[0-9A-Za-z]+$/);
export const listIdSchema = z.string().min(1).max(64);

export const listCreateSchema = z
  .object({
    id: listIdSchema.optional(),
    name: listNameSchema,
    sortKey: sortKeySchema.optional(),
    isDefault: z.boolean().optional(),
  })
  .strict();

export const listUpdateSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    name: listNameSchema.optional(),
    sortKey: sortKeySchema.optional(),
    isDefault: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined || value.sortKey !== undefined || value.isDefault !== undefined,
    { message: "At least one list field is required" },
  );

export const listParamsSchema = z.object({ id: listIdSchema });

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
export type ListCreateInput = z.infer<typeof listCreateSchema>;
export type ListUpdateInput = z.infer<typeof listUpdateSchema>;
