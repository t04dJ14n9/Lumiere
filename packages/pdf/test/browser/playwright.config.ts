import { defineConfig } from "@playwright/test";

const port = Number(process.env.PORT ?? 8990);

/**
 * Specs that time animation, scrolling or zoom. They run one at a time,
 * after the rest, so nothing else on the machine makes them lose a race
 * (zoom-smoothness did once with six workers beside it).
 */
const TIMING = [
  "page-bitmaps",
  "page-turn-keeping-place",
  "smooth-motion",
  "trackpad-scrolling",
  "wheel-lifecycle",
  "zoom-anchor",
  "zoom-smoothness",
].map((name) => `**/${name}.spec.ts`);

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  // Half the cores: 6 on a 12-core Mac, 2 on a CI runner. While native apps
  // share the Mac for desktop acceptance, run everything one at a time with
  // `--workers=1`.
  workers: "50%",
  projects: [
    { name: "parallel", testIgnore: TIMING },
    {
      name: "timing",
      testMatch: TIMING,
      workers: 1,
      dependencies: ["parallel"],
    },
  ],
  // No retries: a spec that passes only on a second try has a race to fix.
  retries: 0,
  // A committed test.only would skip the rest of its file and pass.
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1000, height: 1200 },
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node test/browser/server.mjs",
    cwd: "../..",
    port,
    reuseExistingServer: !process.env.CI,
  },
});
