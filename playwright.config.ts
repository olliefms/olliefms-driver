import { defineConfig, devices } from "@playwright/test";

// Runs the built app against a real olliefms-server: see CONTRIBUTING.md.
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/setup.ts",
  forbidOnly: !!process.env.CI,
  fullyParallel: true,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    // Times are shown with their zone only where it isn't the phone's own.
    timezoneId: "UTC",
    baseURL: "http://localhost:4173",
    trace: "retain-on-failure",
    // Where the machine has a Chromium of its own.
    ...(process.env.CHROMIUM ? { launchOptions: { executablePath: process.env.CHROMIUM } } : {}),
  },
  projects: [{ name: "phone", use: { ...devices["Pixel 7"] } }],
  webServer: [
    {
      command: "bash e2e/server.sh",
      url: "http://localhost:3000/v1/system/health",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    { command: "npm run preview", url: "http://localhost:4173", reuseExistingServer: true },
  ],
});
