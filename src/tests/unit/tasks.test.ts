import { describe, expect, it } from "vitest";
import {
  importanceSchema,
  taskCreateSchema,
  taskListQuerySchema,
  taskMoveSchema,
  taskNotesSchema,
  taskTitleSchema,
  taskUpdateSchema,
  stepTitleSchema,
  stepUpdateSchema,
} from "../../shared/schemas";
import { uuidv7 } from "../../shared/ids";
import {
  canMoveTask,
  completionFields,
  isValidTimeZone,
  stepCapReached,
} from "../../shared/tasks";

describe("task and step validation", () => {
  it("enforces title and notes boundaries", () => {
    expect(taskTitleSchema.parse("  Task  ")).toBe("Task");
    expect(taskTitleSchema.parse("a".repeat(1_000))).toBe("a".repeat(1_000));
    expect(() => taskTitleSchema.parse("a".repeat(1_001))).toThrow();

    expect(taskNotesSchema.parse("a".repeat(100_000))).toBe("a".repeat(100_000));
    expect(() => taskNotesSchema.parse("a".repeat(100_001))).toThrow();
  });

  it("enforces step titles and the importance enum", () => {
    expect(stepTitleSchema.parse("  Step  ")).toBe("Step");
    expect(stepTitleSchema.parse("a".repeat(500))).toBe("a".repeat(500));
    expect(() => stepTitleSchema.parse("a".repeat(501))).toThrow();

    expect(importanceSchema.parse("high")).toBe("high");
    expect(() => importanceSchema.parse("urgent")).toThrow();
  });

  it("validates IANA time zones", () => {
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("America/New_York")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
  });

  it("accepts ISO timestamps and rejects malformed dates", () => {
    const parsed = taskCreateSchema.parse({
      title: "Task",
      dueAt: "2026-12-08T09:00:00.000Z",
      dueTimeZone: "America/New_York",
      startAt: "2026-12-08T08:00:00.000Z",
      reminderAt: "2026-12-08T08:45:00.000Z",
      importance: "high",
    });

    expect(parsed.dueAt).toBe("2026-12-08T09:00:00.000Z");
    expect(parsed.importance).toBe("high");
    expect(() =>
      taskCreateSchema.parse({ title: "Task", dueAt: "not-a-date" }),
    ).toThrow();
    expect(() =>
      taskCreateSchema.parse({ title: "Task", dueTimeZone: "Nowhere/Zone" }),
    ).toThrow();
  });

  it("requires a version and at least one mutable field on update", () => {
    expect(taskUpdateSchema.parse({ expectedVersion: 1, notes: "" })).toEqual({
      expectedVersion: 1,
      notes: "",
    });
    expect(() => taskUpdateSchema.parse({ notes: "x" })).toThrow();
    expect(() => taskUpdateSchema.parse({ expectedVersion: 1 })).toThrow();
    expect(taskUpdateSchema.parse({ expectedVersion: 1, dueAt: null })).toEqual({
      expectedVersion: 1,
      dueAt: null,
    });
  });

  it("validates move and step update shapes", () => {
    expect(
      taskMoveSchema.parse({ expectedVersion: 2, targetListId: "list-2" }),
    ).toEqual({ expectedVersion: 2, targetListId: "list-2" });
    expect(() => taskMoveSchema.parse({ expectedVersion: 2 })).toThrow();

    expect(
      stepUpdateSchema.parse({ expectedVersion: 1, isCompleted: true }),
    ).toEqual({ expectedVersion: 1, isCompleted: true });
    expect(() => stepUpdateSchema.parse({ expectedVersion: 1 })).toThrow();
  });

  it("defaults the task list view to all", () => {
    expect(taskListQuerySchema.parse({})).toEqual({ view: "all" });
    expect(taskListQuerySchema.parse({ view: "completed" })).toEqual({
      view: "completed",
    });
    expect(() => taskListQuerySchema.parse({ view: "everything" })).toThrow();
  });
});

describe("task invariants", () => {
  it("sets and clears completion attribution together", () => {
    expect(completionFields(true, "user-1", "2026-12-08T00:00:00.000Z")).toEqual({
      completedAt: "2026-12-08T00:00:00.000Z",
      completedBy: "user-1",
    });
    expect(completionFields(false, "user-1", "2026-12-08T00:00:00.000Z")).toEqual({
      completedAt: null,
      completedBy: null,
    });
  });

  it("only allows non-recurring tasks to move", () => {
    expect(canMoveTask(null)).toBe(true);
    expect(canMoveTask("FREQ=DAILY")).toBe(false);
  });

  it("caps a task at 200 steps", () => {
    expect(stepCapReached(199)).toBe(false);
    expect(stepCapReached(200)).toBe(true);
  });

  it("generates RFC 9562 UUIDv7 ids for client-created tasks", () => {
    const first = uuidv7();
    const second = uuidv7();

    expect(first).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(second).not.toBe(first);
  });
});
