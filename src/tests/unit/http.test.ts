import { describe, expect, it } from "vitest";
import { JSON_BODY_LIMIT_BYTES } from "../../worker/http/body-limit";
import { statusToCode } from "../../worker/http/errors";
import { clampLimit, decodeCursor, encodeCursor } from "../../worker/http/pagination";

describe("API conventions", () => {
  it("maps HTTP statuses to stable error codes", () => {
    expect(statusToCode(400)).toBe("bad_request");
    expect(statusToCode(401)).toBe("unauthorized");
    expect(statusToCode(403)).toBe("forbidden");
    expect(statusToCode(404)).toBe("not_found");
    expect(statusToCode(409)).toBe("conflict");
    expect(statusToCode(413)).toBe("payload_too_large");
    expect(statusToCode(422)).toBe("validation_failed");
    expect(statusToCode(429)).toBe("rate_limited");
    expect(statusToCode(500)).toBe("internal_error");
  });

  it("clamps pagination limits and defaults invalid input", () => {
    expect(clampLimit(undefined)).toBe(50);
    expect(clampLimit("0")).toBe(50);
    expect(clampLimit("3")).toBe(3);
    expect(clampLimit("500")).toBe(100);
    expect(clampLimit("not-a-number")).toBe(50);
  });

  it("round-trips opaque cursors", () => {
    const cursor = encodeCursor({
      id: "task-1",
      updatedAt: "2026-12-07T00:00:00.000Z",
    });

    expect(cursor).not.toContain("=");
    expect(decodeCursor(cursor)).toEqual({
      id: "task-1",
      updatedAt: "2026-12-07T00:00:00.000Z",
    });
  });

  it("rejects malformed cursors", () => {
    expect(decodeCursor("not-a-cursor")).toBeNull();
    expect(decodeCursor("")).toBeNull();
    expect(decodeCursor(btoa(JSON.stringify(["not", "an", "object"])))).toBeNull();
  });

  it("sets the JSON body limit to 1 MB", () => {
    expect(JSON_BODY_LIMIT_BYTES).toBe(1_048_576);
  });
});
