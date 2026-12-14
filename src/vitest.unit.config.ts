import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "shared/test/**/*.test.ts",
      "page/test/**/*.test.ts",
      "worker/test/unit/**/*.test.ts",
    ],
    environment: "node",
  },
});
