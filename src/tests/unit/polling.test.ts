import { describe, expect, it } from "vitest";
import {
  IDLE_TIMEOUT_MS,
  POLL_INTERVAL_MS,
  buildSnapshotSource,
  etagMatches,
  isIdle,
  nextPollDelay,
} from "../../shared/polling";

describe("snapshot ETags", () => {
  const snapshot = {
    listUpdatedAt: "2026-12-09T00:00:00.000Z",
    taskCount: 2,
    taskUpdatedAt: "2026-12-09T00:01:00.000Z",
    stepCount: 3,
    stepUpdatedAt: "2026-12-09T00:02:00.000Z",
    myDayCount: 1,
    myDayUpdatedAt: "2026-12-09T00:03:00.000Z",
    attachmentCount: 4,
    attachmentUpdatedAt: "2026-12-09T00:04:00.000Z",
  };

  it("includes every mutation family in the source", () => {
    const source = buildSnapshotSource(snapshot);

    expect(source).toContain(snapshot.listUpdatedAt);
    expect(source).toContain("2");
    expect(source).toContain(snapshot.taskUpdatedAt);
    expect(source).toContain("3");
    expect(source).toContain(snapshot.stepUpdatedAt);
    expect(source).toContain("1");
    expect(source).toContain(snapshot.myDayUpdatedAt);
    expect(source).toContain("4");
    expect(source).toContain(snapshot.attachmentUpdatedAt);
  });

  it("changes when a task, step, My Day, or attachment changes", () => {
    const source = buildSnapshotSource(snapshot);

    expect(
      buildSnapshotSource({ ...snapshot, taskUpdatedAt: "2026-12-09T00:05:00.000Z" }),
    ).not.toBe(source);
    expect(
      buildSnapshotSource({ ...snapshot, stepUpdatedAt: "2026-12-09T00:05:00.000Z" }),
    ).not.toBe(source);
    expect(buildSnapshotSource({ ...snapshot, myDayCount: 0 })).not.toBe(source);
    expect(buildSnapshotSource({ ...snapshot, attachmentCount: 5 })).not.toBe(source);
  });

  it("matches strong and weak entity tags", () => {
    expect(etagMatches('"abc"', '"abc"')).toBe(true);
    expect(etagMatches('W/"abc"', '"abc"')).toBe(true);
    expect(etagMatches('"other", W/"abc"', '"abc"')).toBe(true);
    expect(etagMatches('"other"', '"abc"')).toBe(false);
    expect(etagMatches(null, '"abc"')).toBe(false);
  });
});

describe("polling policy", () => {
  it("polls every 12 seconds and backs off exponentially", () => {
    expect(POLL_INTERVAL_MS).toBe(12_000);
    expect(nextPollDelay(0)).toBe(12_000);
    expect(nextPollDelay(1)).toBe(24_000);
    expect(nextPollDelay(2)).toBe(48_000);
    expect(nextPollDelay(3)).toBe(60_000);
    expect(nextPollDelay(10)).toBe(60_000);
  });

  it("stops after five minutes without interaction", () => {
    expect(IDLE_TIMEOUT_MS).toBe(5 * 60_000);
    expect(isIdle(0, IDLE_TIMEOUT_MS - 1)).toBe(false);
    expect(isIdle(0, IDLE_TIMEOUT_MS)).toBe(true);
  });
});
