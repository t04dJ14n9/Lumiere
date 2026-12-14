import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("starts when startup finishes, with no workspace search, so link updates run in a window with no note open", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8")) as {
    activationEvents?: string[];
    enabledApiProposals?: unknown;
  };
  const events = manifest.activationEvents ?? [];
  // The link-update listeners (onWillRenameFiles, linkUpdates host) are
  // registered at activation, and no activation event fires on a file rename.
  // Obsidian keeps links current for as long as a vault is open, so a rename
  // in the Explorer must update them in a window where no note was opened.
  assert.ok(events.includes("onStartupFinished"));
  // `workspaceContains:**/*.md` made VS Code search the whole workspace at
  // every startup (a search that hit VS Code's timeout in large workspaces).
  assert.deepEqual(
    events.filter((event) => event.startsWith("workspaceContains:")),
    [],
  );
  assert.ok(events.includes("onLanguage:markdown"));
  assert.ok(
    !Array.isArray(manifest.enabledApiProposals) ||
      !manifest.enabledApiProposals.includes("customTextEditorNavigation"),
    "installed VSIX extensions cannot use this proposed API",
  );
});
