import { describe, expect, it } from "vitest";
import { searchQuerySchema } from "../../shared/schemas";
import { buildSnippet, escapeLike } from "../../shared/search";

describe("search validation and escaping", () => {
  it("requires a 2–100 character query and defaults paging/filter values", () => {
    expect(searchQuerySchema.parse({ q: "  roadmap  " })).toMatchObject({
      q: "roadmap",
      limit: 50,
      state: "all",
    });

    expect(() => searchQuerySchema.parse({ q: "a" })).toThrow();
    expect(() => searchQuerySchema.parse({ q: "a".repeat(101) })).toThrow();
    expect(searchQuerySchema.parse({ q: "ab", state: "open" }).state).toBe("open");
    expect(() => searchQuerySchema.parse({ q: "ab", state: "everything" })).toThrow();
  });

  it("escapes percent, underscore, and backslash for a LIKE pattern", () => {
    expect(escapeLike("100%")).toBe("100\\%");
    expect(escapeLike("a_b")).toBe("a\\_b");
    expect(escapeLike("a\\b")).toBe("a\\\\b");
    expect(escapeLike("plain")).toBe("plain");
  });
});

describe("search snippets", () => {
  it("builds a plain-text snippet around a title match", () => {
    const snippet = buildSnippet({
      title: "Prepare quarterly roadmap",
      notes: "",
      query: "roadmap",
    });

    expect(snippet).toContain("roadmap");
    expect(snippet).toBe("Prepare quarterly roadmap");
  });

  it("builds a collapsed snippet from notes with an ellipsis", () => {
    const notes = `${"Before ".repeat(20)}quarterly roadmap${" after".repeat(20)}`;
    const snippet = buildSnippet({
      title: "Plan",
      notes,
      query: "roadmap",
      maxLength: 80,
    });

    expect(snippet).toContain("roadmap");
    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);
    expect(snippet).not.toContain("\n");
  });

  it("returns a bounded snippet when the query is only in the title", () => {
    const snippet = buildSnippet({
      title: "A".repeat(300),
      notes: "",
      query: "A",
      maxLength: 40,
    });

    expect(snippet.length).toBeLessThanOrEqual(41);
  });
});
