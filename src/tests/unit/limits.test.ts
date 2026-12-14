import { describe, expect, it } from "vitest";
import {
  API_RATE_LIMIT_PER_MINUTE,
  EXPORT_RATE_LIMIT_PER_HOUR,
  IMPORT_TICK_RATE_LIMIT_PER_MINUTE,
  INVITE_PREVIEW_RATE_LIMIT_PER_MINUTE,
  INVITE_RATE_LIMIT_PER_HOUR,
  isKillSwitchOn,
  UPLOAD_RATE_LIMIT_PER_MINUTE,
} from "../../shared/limits";

describe("abuse guardrail configuration", () => {
  it("keeps the published limits in one place", () => {
    expect(API_RATE_LIMIT_PER_MINUTE).toBe(120);
    expect(IMPORT_TICK_RATE_LIMIT_PER_MINUTE).toBe(120);
    expect(UPLOAD_RATE_LIMIT_PER_MINUTE).toBe(30);
    expect(INVITE_RATE_LIMIT_PER_HOUR).toBe(20);
    expect(INVITE_PREVIEW_RATE_LIMIT_PER_MINUTE).toBe(30);
    expect(EXPORT_RATE_LIMIT_PER_HOUR).toBe(1);
  });

  it("parses only explicit kill-switch values", () => {
    expect(isKillSwitchOn("true")).toBe(true);
    expect(isKillSwitchOn(" TRUE ")).toBe(true);
    expect(isKillSwitchOn("1")).toBe(true);
    expect(isKillSwitchOn("false")).toBe(false);
    expect(isKillSwitchOn("")).toBe(false);
    expect(isKillSwitchOn(undefined)).toBe(false);
  });
});
