import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/tests/model/**/*.test.ts"],
    environment: "node",
  },
});
