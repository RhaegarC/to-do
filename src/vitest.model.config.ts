import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["worker/test/model/**/*.test.ts"],
    environment: "node",
  },
});
