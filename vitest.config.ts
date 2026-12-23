import { defineConfig } from "vitest/config";

// Another zone than the test trucks are in, so that a time without its zone is caught.
process.env.TZ = "America/New_York";

export default defineConfig({
  test: {
    environment: "jsdom",
    environmentOptions: { jsdom: { url: "https://fleet.example.com/" } },
    include: ["test/**/*.test.{ts,tsx}"],
  },
  define: {
    __APP_VERSION__: '"0.0.0-test"',
    __BUILD__: '"test"',
    __SOURCE_URL__: '"https://example.com/source"',
  },
});
