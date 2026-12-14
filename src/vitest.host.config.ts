import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const migrations = await readD1Migrations("migrations");

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.toml" },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: migrations,
          EXPORT_SIGNING_SECRET: "test-export-secret",
          LOG_REQUESTS: "false",
        },
      },
    }),
  ],
  test: {
    include: ["worker/test/host/**/*.test.ts"],
    setupFiles: ["./worker/test/setup-d1.ts"],
  },
});
