import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
// Patterns, which Node expands: the names of all test files together no longer
// fit the 32,767 characters of a command line on Windows.
const tests = ["src/**/*.test.ts", "test/unit/**/*.test.ts"];
// Shared development hosts may need fewer workers to keep performance probes
// within their deadlines. The default remains Node's available-CPU policy.
const concurrency = process.env.MARKDOWN_WORKBENCH_TEST_CONCURRENCY;
const workerOptions = concurrency ? [`--test-concurrency=${concurrency}`] : [];
// tsx's CLI under this Node, not `pnpm exec tsx`: on Windows pnpm is a .cmd
// that needs a shell.
const tsx = createRequire(import.meta.url).resolve("tsx/cli");
const result = spawnSync(
  process.execPath,
  [tsx, "--test", ...workerOptions, ...tests],
  { stdio: "inherit" },
);
if (result.error) {
  console.error(result.error);
}
process.exit(result.status ?? 1);
