import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

describe("worker host", () => {
  it("boots and answers an unknown route", async () => {
    const response = await SELF.fetch("https://example.com/");

    expect(response.status).toBe(404);
  });
});
