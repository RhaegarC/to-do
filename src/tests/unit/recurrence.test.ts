import { describe, expect, it } from "vitest";
import {
  buildRecurrenceRule,
  nextOccurrence,
  parseRecurrenceRule,
  recurrenceSummary,
} from "../../shared/recurrence";

describe("recurrence rules", () => {
  it("builds and parses daily, weekly, monthly, and yearly rules", () => {
    expect(
      buildRecurrenceRule({
        frequency: "weekly",
        interval: 2,
        weekdays: [1, 3],
        end: { type: "after", count: 5 },
      }),
    ).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5");

    expect(
      parseRecurrenceRule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5"),
    ).toMatchObject({
      frequency: "weekly",
      interval: 2,
      weekdays: [1, 3],
      count: 5,
    });

    expect(
      buildRecurrenceRule({
        frequency: "monthly",
        interval: 1,
        monthDay: 15,
        end: { type: "onDate", date: "2027-01-31" },
      }),
    ).toContain("UNTIL=20270131T235959Z");
    expect(recurrenceSummary("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5")).toContain(
      "Every 2 weeks",
    );
  });

  it("computes daily next occurrences in UTC", () => {
    expect(
      nextOccurrence(
        "2026-12-07T09:00:00.000Z",
        "UTC",
        "FREQ=DAILY;INTERVAL=2",
        1,
      ),
    ).toBe("2026-12-09T09:00:00.000Z");
  });

  it("computes weekly selected weekdays", () => {
    expect(
      nextOccurrence(
        "2026-12-07T09:00:00.000Z",
        "UTC",
        "FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE",
        1,
      ),
    ).toBe("2026-12-09T09:00:00.000Z");
  });

  it("skips invalid monthly days", () => {
    expect(
      nextOccurrence(
        "2026-01-31T09:00:00.000Z",
        "UTC",
        "FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=31",
        1,
      ),
    ).toBe("2026-03-31T09:00:00.000Z");
  });

  it("honors count and until end conditions", () => {
    expect(
      nextOccurrence(
        "2026-12-07T09:00:00.000Z",
        "UTC",
        "FREQ=DAILY;INTERVAL=1;COUNT=1",
        1,
      ),
    ).toBeNull();
    expect(
      nextOccurrence(
        "2026-12-07T09:00:00.000Z",
        "UTC",
        "FREQ=DAILY;INTERVAL=1;UNTIL=20261207T235959Z",
        1,
      ),
    ).toBeNull();
  });

  it("keeps the local wall time across spring-forward DST", () => {
    expect(
      nextOccurrence(
        "2026-03-07T14:00:00.000Z",
        "America/New_York",
        "FREQ=DAILY;INTERVAL=1",
        1,
      ),
    ).toBe("2026-03-08T13:00:00.000Z");
  });

  it("keeps the local wall time across fall-back DST", () => {
    expect(
      nextOccurrence(
        "2026-10-31T13:00:00.000Z",
        "America/New_York",
        "FREQ=DAILY;INTERVAL=1",
        1,
      ),
    ).toBe("2026-11-01T14:00:00.000Z");
  });

  it("shifts a nonexistent local time forward", () => {
    expect(
      nextOccurrence(
        "2026-03-07T07:30:00.000Z",
        "America/New_York",
        "FREQ=DAILY;INTERVAL=1",
        1,
      ),
    ).toBe("2026-03-08T07:30:00.000Z");
  });

  it("chooses the earlier offset for an ambiguous local time", () => {
    expect(
      nextOccurrence(
        "2026-10-31T05:30:00.000Z",
        "America/New_York",
        "FREQ=DAILY;INTERVAL=1",
        1,
      ),
    ).toBe("2026-11-01T05:30:00.000Z");
  });
});
