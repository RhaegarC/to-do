import { describe, expect, it } from "vitest";
import {
  isGraphListIncluded,
  mapGraphList,
  mapGraphTask,
} from "../../worker/imports/mapping";
import {
  completedTask,
  longTitleTask,
  ownedList,
  recurringTask,
  sharedList,
} from "../fixtures/graph-content";

describe("Graph content mapping", () => {
  it("maps list names, ownership, and the default hint", () => {
    expect(mapGraphList(ownedList)).toEqual({
      name: "Groceries",
      importedFromShared: false,
      defaultHint: true,
      truncated: false,
    });
    expect(mapGraphList(sharedList)).toMatchObject({
      name: "Team errands",
      importedFromShared: true,
      defaultHint: false,
    });
    expect(
      mapGraphList({ id: "blank", displayName: "  ", isOwner: true }),
    ).toMatchObject({ name: "Imported list" });
    expect(
      mapGraphList({
        id: "long",
        displayName: "y".repeat(250),
        isOwner: true,
      }),
    ).toMatchObject({ truncated: true });
  });

  it("filters shared lists unless the job opted in", () => {
    expect(isGraphListIncluded(ownedList, false)).toBe(true);
    expect(isGraphListIncluded(sharedList, false)).toBe(false);
    expect(isGraphListIncluded(sharedList, true)).toBe(true);
  });

  it("maps every task field, step, and linked resource", () => {
    const mapped = mapGraphTask(recurringTask);

    expect(mapped).toMatchObject({
      title: "Water the plants",
      notes: "Every second day",
      dueAt: "2026-12-11T14:00:00.000Z",
      dueTimeZone: "America/New_York",
      startAt: "2026-12-11T13:00:00.000Z",
      reminderAt: "2026-12-11T13:45:00.000Z",
      importance: "high",
      completedAt: null,
      recurrenceStatus: "ok",
      recurrenceRule: "FREQ=DAILY;INTERVAL=2",
      recurrenceTimeZone: "America/New_York",
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-05T11:30:00.000Z",
      truncatedTitle: false,
      truncatedNotes: false,
    });
    expect(JSON.parse(mapped.recurrenceRaw ?? "null")).toEqual(recurringTask.recurrence);
    expect(mapped.steps).toEqual([
      { graphId: "step-1", title: "Fill the watering can", isCompleted: true },
      { graphId: "step-2", title: "Water the ferns", isCompleted: false },
    ]);
    expect(mapped.linkedResources).toEqual([
      {
        graphId: "link-1",
        displayName: "Plant guide",
        applicationName: "Notes",
        url: "https://example.com/plants",
      },
    ]);
    expect(mapped.attachments).toEqual([]);
  });

  it("resolves the source time zone and falls back when it is unknown", () => {
    expect(
      mapGraphTask({
        id: "summer",
        title: "Summer",
        dueDateTime: {
          dateTime: "2026-07-01T09:00:00.000",
          timeZone: "America/New_York",
        },
      }).dueAt,
    ).toBe("2026-07-01T13:00:00.000Z");

    expect(
      mapGraphTask({
        id: "unknown-zone",
        title: "Unknown",
        dueDateTime: {
          dateTime: "2026-12-11T09:00:00.000",
          timeZone: "Not/AZone",
        },
      }).dueAt,
    ).toBe("2026-12-11T09:00:00.000Z");

    expect(
      mapGraphTask({
        id: "utc",
        title: "UTC",
        dueDateTime: {
          dateTime: "2026-12-11T09:00:00.000",
          timeZone: "UTC",
        },
      }).dueAt,
    ).toBe("2026-12-11T09:00:00.000Z");
  });

  it("normalizes common Windows time-zone names from Graph", () => {
    const mapped = mapGraphTask({
      id: "windows-zone",
      title: "Windows zone",
      dueDateTime: {
        dateTime: "2026-12-11T09:00:00.000",
        timeZone: "Eastern Standard Time",
      },
      recurrence: {
        pattern: { type: "daily", interval: 1 },
        range: { type: "noEnd" },
      },
    });

    expect(mapped.dueAt).toBe("2026-12-11T14:00:00.000Z");
    expect(mapped.recurrenceTimeZone).toBe("America/New_York");
    expect(mapped.recurrenceStatus).toBe("ok");
    expect(mapped.recurrenceRule).toBe("FREQ=DAILY;INTERVAL=1");
  });

  it("maps attachment metadata and flags unsupported recurrence", () => {
    const mapped = mapGraphTask({
      id: "with-files",
      title: "Files",
      dueDateTime: { dateTime: "2026-12-11T09:00:00.000", timeZone: "Not/AZone" },
      recurrence: {
        pattern: { type: "weekly", interval: 1 },
        range: { type: "noEnd" },
      },
      attachments: [
        {
          id: "attachment-1",
          name: "report.pdf",
          contentType: "application/pdf",
          size: 2048,
        },
      ],
    });

    expect(mapped.recurrenceStatus).toBe("unsupported");
    expect(mapped.recurrenceRule).toBeNull();
    expect(mapped.attachments).toEqual([
      {
        graphId: "attachment-1",
        fileName: "report.pdf",
        contentType: "application/pdf",
        sizeBytes: 2048,
      },
    ]);
  });

  it("maps completion, missing fields, and length limits", () => {
    expect(mapGraphTask(completedTask)).toMatchObject({
      importance: "normal",
      completedAt: "2026-12-09T12:00:00.000Z",
      recurrenceRaw: null,
      recurrenceStatus: "none",
    });
    expect(mapGraphTask(longTitleTask)).toMatchObject({
      truncatedTitle: true,
      title: "x".repeat(1_000),
    });
    expect(
      mapGraphTask({ id: "bare", title: "  " }),
    ).toMatchObject({
      title: "Imported task",
      notes: "",
      importance: "normal",
      recurrenceStatus: "none",
    });
  });
});
