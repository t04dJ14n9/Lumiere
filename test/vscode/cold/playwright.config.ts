import { defineConfig } from "@playwright/test";

/**
 * A separate throwaway launch of a window with no editors open, in a folder
 * whose only Markdown file is a README: the case that starts Lumiere in a
 * code repository. The specs here are the first thing the window does.
 */
export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  workers: 1,
  // A committed test.only would skip the rest of its file and pass.
  forbidOnly: !!process.env.CI,
  reporter: "list",
  timeout: 120000,
  use: {
    actionTimeout: 10000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  metadata: { fixtureNote: "README.md" },
  globalSetup: "../global-setup.ts",
  globalTeardown: "../global-teardown.ts",
});
