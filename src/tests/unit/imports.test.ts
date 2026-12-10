import { describe, expect, it } from "vitest";
import {
  graphTokenExpired,
  isActiveImportStatus,
  parseImportCounts,
} from "../../shared/imports";

function jwt(payload: Record<string, unknown>): string {
  return `header.${btoa(JSON.stringify(payload)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}.signature`;
}

describe("import job helpers", () => {
  it("identifies active and terminal job statuses", () => {
    expect(isActiveImportStatus("running")).toBe(true);
    expect(isActiveImportStatus("paused")).toBe(true);
    expect(isActiveImportStatus("completed")).toBe(false);
    expect(isActiveImportStatus("failed")).toBe(false);
    expect(isActiveImportStatus("cancelled")).toBe(false);
  });

  it("detects expired Graph JWTs without verification", () => {
    const now = 1_800_000_000_000;
    expect(graphTokenExpired(jwt({ exp: now / 1000 + 60 }), now)).toBe(false);
    expect(graphTokenExpired(jwt({ exp: now / 1000 - 1 }), now)).toBe(true);
    expect(graphTokenExpired("opaque-token", now)).toBe(false);
    expect(graphTokenExpired("not-a-jwt", now)).toBe(false);
  });

  it("parses numeric import counts safely", () => {
    expect(parseImportCounts('{"lists":2,"tasks":5,"skipped":"x"}')).toEqual({
      lists: 2,
      tasks: 5,
    });
    expect(parseImportCounts("not-json")).toEqual({});
    expect(parseImportCounts(null)).toEqual({});
  });
});
