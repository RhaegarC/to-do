import { describe, expect, it } from "vitest";
import {
  canEditTasks,
  canLeaveList,
  canManageList,
  canManageMembers,
  isListRole,
} from "../../shared/roles";

describe("list role matrix", () => {
  it("recognizes only owner and member roles", () => {
    expect(isListRole("owner")).toBe(true);
    expect(isListRole("editor")).toBe(true);
    expect(isListRole("viewer")).toBe(false);
    expect(isListRole("admin")).toBe(false);
  });

  it("allows owners and members to write tasks", () => {
    expect(canEditTasks("owner")).toBe(true);
    expect(canEditTasks("editor")).toBe(true);
  });

  it("restricts list and member management to the owner", () => {
    expect(canManageList("owner")).toBe(true);
    expect(canManageList("editor")).toBe(false);

    expect(canManageMembers("owner")).toBe(true);
    expect(canManageMembers("editor")).toBe(false);
  });

  it("lets members leave but keeps the owner responsible", () => {
    expect(canLeaveList("owner")).toBe(false);
    expect(canLeaveList("editor")).toBe(true);
  });
});
