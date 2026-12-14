import { z } from "zod";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "./constants";
import { isValidTimeZone } from "./tasks";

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

export const taskIdSchema = z.string().min(1).max(64);
export const stepIdSchema = z.string().min(1).max(64);
export const importanceSchema = z.enum(["low", "normal", "high"]);
export const stepTitleSchema = z.string().trim().min(1).max(500);
export const isoDateTimeSchema = z.iso.datetime({ offset: true });
export const timeZoneSchema = z
  .string()
  .min(1)
  .max(100)
  .refine(isValidTimeZone, { message: "Invalid IANA time zone" });

export const recurrenceEndSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("never") }),
  z.object({ type: z.literal("onDate"), date: z.iso.date() }),
  z.object({ type: z.literal("after"), count: z.number().int().min(1).max(999) }),
]);

export const recurrenceSchema = z
  .object({
    frequency: z.enum(["daily", "weekly", "monthly", "yearly"]),
    interval: z.number().int().min(1).max(365).default(1),
    weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
    monthDay: z.number().int().min(1).max(31).optional(),
    month: z.number().int().min(1).max(12).optional(),
    end: recurrenceEndSchema.default({ type: "never" }),
  })
  .superRefine((value, context) => {
    if (value.frequency === "weekly" && !value.weekdays?.length) {
      context.addIssue({
        code: "custom",
        path: ["weekdays"],
        message: "Weekly recurrence requires at least one weekday",
      });
    }

    if (value.frequency === "monthly" && !value.monthDay) {
      context.addIssue({
        code: "custom",
        path: ["monthDay"],
        message: "Monthly recurrence requires a day of month",
      });
    }

    if (value.frequency === "yearly" && (!value.month || !value.monthDay)) {
      context.addIssue({
        code: "custom",
        path: ["month"],
        message: "Yearly recurrence requires a month and day",
      });
    }
  });

export const taskCreateSchema = z
  .object({
    id: taskIdSchema.optional(),
    title: taskTitleSchema,
    notes: taskNotesSchema.optional(),
    dueAt: isoDateTimeSchema.nullable().optional(),
    dueTimeZone: timeZoneSchema.nullable().optional(),
    startAt: isoDateTimeSchema.nullable().optional(),
    reminderAt: isoDateTimeSchema.nullable().optional(),
    importance: importanceSchema.optional(),
    sortKey: sortKeySchema.optional(),
    recurrence: recurrenceSchema.optional(),
  })
  .strict();

export const taskUpdateSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    title: taskTitleSchema.optional(),
    notes: taskNotesSchema.optional(),
    dueAt: isoDateTimeSchema.nullable().optional(),
    dueTimeZone: timeZoneSchema.nullable().optional(),
    startAt: isoDateTimeSchema.nullable().optional(),
    reminderAt: isoDateTimeSchema.nullable().optional(),
    importance: importanceSchema.optional(),
    recurrence: recurrenceSchema.nullable().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.notes !== undefined ||
      value.dueAt !== undefined ||
      value.dueTimeZone !== undefined ||
      value.startAt !== undefined ||
      value.reminderAt !== undefined ||
      value.importance !== undefined ||
      value.recurrence !== undefined,
    { message: "At least one task field is required" },
  );

export const taskCompleteSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    completed: z.boolean(),
  })
  .strict();

export const taskReorderSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    sortKey: sortKeySchema,
  })
  .strict();

export const taskMoveSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    targetListId: listIdSchema,
    sortKey: sortKeySchema.optional(),
  })
  .strict();

export const stepCreateSchema = z
  .object({
    id: stepIdSchema.optional(),
    title: stepTitleSchema,
    isCompleted: z.boolean().optional(),
    sortKey: sortKeySchema.optional(),
  })
  .strict();

export const stepUpdateSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    title: stepTitleSchema.optional(),
    isCompleted: z.boolean().optional(),
    sortKey: sortKeySchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.isCompleted !== undefined ||
      value.sortKey !== undefined,
    { message: "At least one step field is required" },
  );

export const taskListQuerySchema = z.object({
  view: z.enum(["open", "completed", "all"]).default("all"),
});

export const searchQuerySchema = z.object({
  q: z.string().trim().min(2).max(100),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z.string().min(1).optional(),
  state: z.enum(["open", "completed", "all"]).default("all"),
});

export const memberParamsSchema = z.object({
  id: listIdSchema,
  userId: taskIdSchema,
});
export const transferOwnershipSchema = z.object({ userId: taskIdSchema }).strict();

export const inviteEmailSchema = z.string().trim().min(3).max(320).email();
export const inviteCreateSchema = z.object({ email: inviteEmailSchema }).strict();
export const inviteListParamsSchema = z.object({ id: listIdSchema });
export const inviteParamsSchema = z.object({ id: listIdSchema, inviteId: taskIdSchema });
export const inviteTokenParamsSchema = z.object({ token: z.string().min(16).max(256) });

export const accountDeleteSchema = z
  .object({
    confirmation: z.literal("DELETE"),
  })
  .strict();

export const importCreateSchema = z
  .object({ includeShared: z.boolean().default(false) })
  .strict();
export const importTickSchema = z
  .object({ cursor: z.string().max(4096).optional() })
  .strict();
export const importParamsSchema = z.object({ id: z.string().min(1).max(64) });

export const taskParamsSchema = z.object({ id: taskIdSchema });
export const stepParamsSchema = z.object({ id: stepIdSchema });

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
export type ListCreateInput = z.infer<typeof listCreateSchema>;
export type ListUpdateInput = z.infer<typeof listUpdateSchema>;
export type TaskCreateInput = z.infer<typeof taskCreateSchema>;
export type TaskUpdateInput = z.infer<typeof taskUpdateSchema>;
export type TaskCompleteInput = z.infer<typeof taskCompleteSchema>;
export type TaskReorderInput = z.infer<typeof taskReorderSchema>;
export type TaskMoveInput = z.infer<typeof taskMoveSchema>;
export type StepCreateInput = z.infer<typeof stepCreateSchema>;
export type StepUpdateInput = z.infer<typeof stepUpdateSchema>;
export type TaskListView = z.infer<typeof taskListQuerySchema>["view"];
