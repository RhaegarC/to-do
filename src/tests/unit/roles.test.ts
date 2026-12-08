import { describe, expect, it } from "vitest";
import {
  canEditTasks,
  canLeaveList,
  canManageList,
  canManageMembers,
  isListRole,
} from "../../shared/roles";

describe("list role matrix", () => {
  it("recognizes only the three canonical roles", () => {
    expect(isListRole("owner")).toBe(true);
    expect(isListRole("editor")).toBe(true);
    expect(isListRole("viewer")).toBe(true);
    expect(isListRole("admin")).toBe(false);
  });

  it("allows owners and editors to write tasks, but not viewers", () => {
    expect(canEditTasks("owner")).toBe(true);
    expect(canEditTasks("editor")).toBe(true);
    expect(canEditTasks("viewer")).toBe(false);
  });

  it("restricts list and member management to the owner", () => {
    expect(canManageList("owner")).toBe(true);
    expect(canManageList("editor")).toBe(false);
    expect(canManageList("viewer")).toBe(false);

    expect(canManageMembers("owner")).toBe(true);
    expect(canManageMembers("editor")).toBe(false);
    expect(canManageMembers("viewer")).toBe(false);
  });

  it("lets editors and viewers leave but keeps the owner responsible", () => {
    expect(canLeaveList("owner")).toBe(false);
    expect(canLeaveList("editor")).toBe(true);
    expect(canLeaveList("viewer")).toBe(true);
  });
});
