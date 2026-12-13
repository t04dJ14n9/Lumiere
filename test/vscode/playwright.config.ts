import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  // Cold-start launches (cold/) have their own config and window.
  testIgnore: "cold/**",
  workers: 1,
  // A committed test.only would skip the rest of its file and pass.
  forbidOnly: !!process.env.CI,
  reporter: "list",
  timeout: 60000,
  use: {
    actionTimeout: 10000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  globalSetup: "./global-setup.ts",
  globalTeardown: "./global-teardown.ts",
});
