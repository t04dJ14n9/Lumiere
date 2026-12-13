import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { OUTPUT_CHANNEL_NAME } from "../../src/output-channel";

/**
 * The extension's activation time, from the `Activated in N ms` line it writes
 * to its output channel, or undefined when no such line exists. Walks `logs`
 * (the test profile's logs folder), where VS Code keeps each session's channel
 * logs.
 */
export function activationMs(logs: string): number | undefined {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else if (entry === `${OUTPUT_CHANNEL_NAME}.log`) {
        found.push(full);
      }
    }
  };
  walk(logs);
  const line = found
    .flatMap((file) => readFileSync(file, "utf8").split("\n"))
    .find((text) => text.includes("Activated in"));
  const match = line && /Activated in (\d+) ms/.exec(line);
  return match ? Number(match[1]) : undefined;
}
