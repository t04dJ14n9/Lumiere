import type { LogOutputChannel } from "vscode";
import type { Logger } from "@workshop/core";
import { logText } from "../shared/logging";

export function outputLogger(
  channel: Pick<LogOutputChannel, "info" | "warn" | "error">,
  debugEnabled: () => boolean,
): Logger {
  const write = (
    level: "info" | "warn" | "error",
    message: string,
    details?: unknown,
  ) => {
    const detail = details === undefined ? "" : ` ${logText(details)}`;
    const line = `${logText(message)}${detail}`;
    try {
      channel[level](line);
    } catch {
      // VS Code closes the channel while deactivate() is still running, and
      // teardown logs a failed cleanup: throwing here would end teardown.
      console[level](line);
    }
  };
  return {
    debug(message, details) {
      if (debugEnabled()) {
        // LogOutputChannel has no setLogLevel. Honor our setting even when
        // VS Code's output threshold is Info, retaining the diagnostic label.
        write("info", `[debug] ${message}`, details);
      }
    },
    warn: (message, details) => write("warn", message, details),
    error: (message, details) => write("error", message, details),
  };
}
