import { defineConfig } from "@playwright/test";

/**
 * Scroll smoothness and opening speed in Chromium, with the real webview and
 * the browser harness's host (`pnpm test:quality`). One worker: timings must
 * not compete with each other.
 */
export default defineConfig({
  testDir: ".",
  globalSetup: "../browser/setup.ts",
  testMatch: "*.quality.ts",
  timeout: 180_000,
  workers: 1,
  // No retries: a timing check judges the median of several runs
  // (samples.ts), so one slow run cannot fail it.
  retries: 0,
  // A committed test.only would skip the rest of its file and pass.
  forbidOnly: !!process.env.CI,
  use: {
    headless: true,
    viewport: { width: 1280, height: 900 },
    launchOptions: {
      // Wheel deltas land at once, as a trackpad's do.
      args: ["--disable-smooth-scrolling"],
    },
  },
  reporter: "list",
});
