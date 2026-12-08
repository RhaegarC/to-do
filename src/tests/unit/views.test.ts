import { describe, expect, it } from "vitest";
import {
  addDaysToDateKey,
  dateKeyInTimeZone,
  isOverdueDate,
  todayInTimeZone,
} from "../../shared/views";

const instant = "2026-12-08T02:30:00.000Z";

describe("smart-view date boundaries", () => {
  it("computes the local calendar date for a timezone", () => {
    expect(dateKeyInTimeZone(instant, "UTC")).toBe("2026-12-08");
    expect(dateKeyInTimeZone(instant, "America/Los_Angeles")).toBe("2026-12-07");
    expect(dateKeyInTimeZone(instant, "Asia/Tokyo")).toBe("2026-12-08");
  });

  it("uses the user's timezone for today", () => {
    expect(todayInTimeZone("UTC", new Date(instant))).toBe("2026-12-08");
    expect(todayInTimeZone("America/Los_Angeles", new Date(instant))).toBe("2026-12-07");
  });

  it("adds days across month and year boundaries", () => {
    expect(addDaysToDateKey("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysToDateKey("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDaysToDateKey("2026-12-08", 7)).toBe("2026-12-15");
  });

  it("identifies overdue dates against today", () => {
    expect(isOverdueDate("2026-12-07", "2026-12-08")).toBe(true);
    expect(isOverdueDate("2026-12-08", "2026-12-08")).toBe(false);
    expect(isOverdueDate("2026-12-09", "2026-12-08")).toBe(false);
  });

  it("falls back to UTC for an invalid timezone", () => {
    expect(todayInTimeZone("Mars/Olympus", new Date(instant))).toBe("2026-12-08");
  });
});
