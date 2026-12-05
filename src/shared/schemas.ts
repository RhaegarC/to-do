import { z } from "zod";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "./constants";

export const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z.string().min(1).optional(),
});

export const taskTitleSchema = z.string().trim().min(1).max(1_000);
export const taskNotesSchema = z.string().max(100_000);

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
