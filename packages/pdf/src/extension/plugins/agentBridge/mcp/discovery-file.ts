import { randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";
import type { BridgeInfo } from "./constants";
import { sweepDiscoveryFiles } from "./discovery-sweep";
import type { BridgeLog } from "./server";

/** The window's workspace folders, as the shim compares them with its own. */
export function workspaceFolderPaths(): string[] {
  return (vscode.workspace.workspaceFolders ?? []).map(
    (folder) => folder.uri.fsPath,
  );
}

/**
 * The discovery file for the stdio shim (Claude Code, Codex, any MCP client).
 * The shim picks a window by the folders it names, so it follows the
 * window's folders: one added to the window, or removed from it, while the
 * bridge runs would otherwise send an agent there to another window, or to
 * none.
 *
 * The file's name is no other publication's: `<port>-<pid>-<random>.json`.
 * Another window's sweep reads a stale file for this port, waits on a probe
 * of the port, and removes the file by name afterwards. If this bridge got
 * the port meanwhile and published under the stale file's name, that
 * removal would delete this live record, and publishing atomically does
 * not prevent it; a name nobody else writes does. The shim reads every
 * `.json` there, so it needs nothing from the name.
 */
export async function announce(
  info: BridgeInfo,
  where: {
    discoveryDir: string;
    port: number;
    lastFocusedAt?: () => number;
    undo: (() => unknown)[];
    log: BridgeLog;
  },
): Promise<void> {
  const { discoveryDir, port, undo, log } = where;
  const fileName = `${port}-${info.pid}-${randomBytes(6).toString("hex")}.json`;
  const discoveryFile = path.join(discoveryDir, fileName);
  await mkdir(discoveryDir, { recursive: true, mode: 0o700 });
  // Only this bridge can listen on `port`, so an older file naming it is
  // stale. Publishing under the same name used to replace it; now it must
  // go, or it would stay for as long as this bridge holds the port. The
  // sweep leaves this bridge's own file alone, written yet or not.
  await sweepDiscoveryFiles(discoveryDir, {
    self: { port, file: fileName },
  });
  // VS Code ends a closing window's extension host a few milliseconds after
  // it asks the extensions to stop, long before this undo step's turn: the
  // file goes on `exit` too, which runs synchronously as the process ends.
  const removeOnExit = () => rmSync(discoveryFile, { force: true });
  process.once("exit", removeOnExit);
  undo.push(() => {
    process.off("exit", removeOnExit);
    return rm(discoveryFile, { force: true });
  });
  info.lastFocusedAt =
    where.lastFocusedAt?.() ?? (vscode.window.state.focused ? Date.now() : 0);
  const initial = writeDiscoveryFile(discoveryFile, info);
  let rewriting = initial;
  const rewrite = () => {
    const current = { ...info, workspaceFolders: workspaceFolderPaths() };
    rewriting = rewriting
      .then(() => writeDiscoveryFile(discoveryFile, current))
      .catch((error) =>
        log.warn(`Could not update the discovery file: ${describe(error)}`),
      );
  };
  const folders = vscode.workspace.onDidChangeWorkspaceFolders(rewrite);
  const focus = vscode.window.onDidChangeWindowState((state) => {
    if (state.focused) {
      info.lastFocusedAt = Date.now();
      rewrite();
    }
  });
  // Undone before the file is removed, and after the last rewrite has
  // landed: a late rewrite would put back the file of a stopped bridge.
  undo.push(async () => {
    folders.dispose();
    focus.dispose();
    await rewriting;
  });
  await initial;
}

/**
 * Written whole or not at all: the shim reads every `.json` there, and a
 * half-written one would hide this window from it. The temporary name does
 * not end in `.json`.
 */
async function writeDiscoveryFile(file: string, info: BridgeInfo) {
  const temporary = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(info, null, 2), { mode: 0o600 });
    await renameOver(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

/**
 * Windows refuses to replace a file another process has open (EPERM, EACCES
 * or EBUSY), and the shim reading the old discovery file is such a process.
 * Its read is brief, so the rename is tried again for about a second.
 */
async function renameOver(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const busy = code === "EPERM" || code === "EACCES" || code === "EBUSY";
      if (!busy || process.platform !== "win32" || attempt >= 20) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
