import { execFile, spawn } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

async function killTree(pid: number): Promise<void> {
  if (process.platform === "win32") {
    const taskkill = path.join(
      process.env.SystemRoot!,
      "System32",
      "taskkill.exe",
    );
    await promisify(execFile)(taskkill, ["/pid", String(pid), "/t", "/f"], {
      windowsHide: true,
    });
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
      throw error;
    }
  }
}

/** A CLI may leave a descendant holding stdout open after its own exit. */
export function execute(
  command: string,
  args: string[],
  env = process.env,
  timeout = 10000,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: homedir(),
      env,
      detached: true,
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      const timeoutError = Object.assign(new Error("CLI timed out"), {
        code: "ETIMEDOUT",
      });
      if (child.pid === undefined) {
        reject(timeoutError);
        return;
      }
      void killTree(child.pid).then(() => reject(timeoutError), reject);
    }, timeout);
    // Only the runtime version probe consumes output.
    let stdout = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      if (stdout.length < 1024) {
        stdout += chunk.slice(0, 1024);
      }
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (timedOut) {
        return;
      }
      if (code === 0) {
        resolve(stdout);
      } else {
        reject(Object.assign(new Error("CLI failed"), { code }));
      }
    });
  });
}
