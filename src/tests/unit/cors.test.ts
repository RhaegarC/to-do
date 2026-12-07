import { describe, expect, it } from "vitest";
import { isOriginAllowed } from "../../worker/http/cors";

describe("CORS origin matching", () => {
  it("matches exact origins", () => {
    expect(isOriginAllowed("https://app.example.com", ["https://app.example.com"])).toBe(true);
    expect(isOriginAllowed("https://other.example.com", ["https://app.example.com"])).toBe(false);
  });

  it("matches a dev Pages preview subdomain pattern", () => {
    const allowed = ["https://*.todo-dev.pages.dev"];

    expect(isOriginAllowed("https://abc123.todo-dev.pages.dev", allowed)).toBe(true);
    expect(isOriginAllowed("https://todo-dev.pages.dev", allowed)).toBe(false);
    expect(isOriginAllowed("https://evil-todo-dev.pages.dev", allowed)).toBe(false);
    expect(isOriginAllowed("http://abc123.todo-dev.pages.dev", allowed)).toBe(false);
  });
});
