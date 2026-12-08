import { describe, expect, it } from "vitest";
import {
  listCreateSchema,
  listNameSchema,
  listUpdateSchema,
  sortKeySchema,
} from "../../shared/schemas";
import {
  isValidSortKey,
  nextSortKey,
  resolveDefaultAfterDelete,
  shouldBecomeDefault,
  sortKeyBetween,
} from "../../shared/lists";

describe("list validation rules", () => {
  it("trims a list name and enforces the 1–200 character bound", () => {
    expect(listNameSchema.parse("  Work  ")).toBe("Work");
    expect(listNameSchema.parse("a".repeat(200))).toBe("a".repeat(200));

    expect(() => listNameSchema.parse("   ")).toThrow();
    expect(() => listNameSchema.parse("a".repeat(201))).toThrow();
  });

  it("accepts fractional keys and rejects malformed or overlong keys", () => {
    expect(sortKeySchema.parse("a0")).toBe("a0");
    expect(sortKeySchema.parse("a0V")).toBe("a0V");

    expect(() => sortKeySchema.parse("")).toThrow();
    expect(() => sortKeySchema.parse("a 0")).toThrow();
    expect(() => sortKeySchema.parse("a-0")).toThrow();
    expect(() => sortKeySchema.parse("a".repeat(256))).toThrow();
  });

  it("requires a version and at least one mutable field on update", () => {
    expect(listUpdateSchema.parse({ expectedVersion: 1, name: "Work" })).toEqual({
      expectedVersion: 1,
      name: "Work",
    });

    expect(() => listUpdateSchema.parse({ name: "Work" })).toThrow();
    expect(() => listUpdateSchema.parse({ expectedVersion: 0, name: "Work" })).toThrow();
    expect(() => listUpdateSchema.parse({ expectedVersion: 1 })).toThrow();
  });

  it("accepts an optional client-generated id on create", () => {
    expect(listCreateSchema.parse({ name: "Work" })).toEqual({ name: "Work" });

    const id = crypto.randomUUID();
    expect(listCreateSchema.parse({ id, name: "Work" })).toEqual({ id, name: "Work" });
  });
});

describe("fractional list ordering", () => {
  it("generates valid increasing keys", () => {
    const first = nextSortKey(null);
    const second = nextSortKey(first);

    expect(isValidSortKey(first)).toBe(true);
    expect(isValidSortKey(second)).toBe(true);
    expect(first < second).toBe(true);
  });

  it("generates a key strictly between two neighbours", () => {
    const first = nextSortKey(null);
    const last = nextSortKey(first);
    const middle = sortKeyBetween(first, last);

    expect(isValidSortKey(middle)).toBe(true);
    expect(first < middle).toBe(true);
    expect(middle < last).toBe(true);
  });
});

describe("default-list invariants", () => {
  it("clears the default only when the deleted list was the default", () => {
    expect(resolveDefaultAfterDelete("list-a", "list-a")).toBeNull();
    expect(resolveDefaultAfterDelete("list-a", "list-b")).toBe("list-b");
    expect(resolveDefaultAfterDelete("list-a", null)).toBeNull();
  });

  it("makes the first list default unless the caller opts out", () => {
    expect(shouldBecomeDefault(undefined, null)).toBe(true);
    expect(shouldBecomeDefault(true, null)).toBe(true);
    expect(shouldBecomeDefault(false, null)).toBe(false);
    expect(shouldBecomeDefault(undefined, "list-a")).toBe(false);
    expect(shouldBecomeDefault(true, "list-a")).toBe(true);
  });
});
