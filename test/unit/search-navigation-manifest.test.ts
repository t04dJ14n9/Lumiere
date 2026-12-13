import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("Lumiere does not start from the workspace's Markdown files alone, and Markdown opens still start it", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8")) as {
    activationEvents?: unknown;
    enabledApiProposals?: unknown;
  };
  // `workspaceContains:**/*.md` made VS Code search the whole workspace at
  // startup. Removing it changes nothing a user sees: a cold Find in Files
  // click and a cold Quick Open of a note both still open Lumiere (the
  // cold-window tests in test/vscode/cold). The Markdown language activation
  // stays, since the legacy text-route migration runs when a Markdown file opens.
  assert.ok(Array.isArray(manifest.activationEvents));
  assert.ok(
    !manifest.activationEvents.includes("workspaceContains:**/*.md"),
    "a workspace search at every startup, not needed for a cold click",
  );
  assert.ok(manifest.activationEvents.includes("onLanguage:markdown"));
  assert.ok(
    !Array.isArray(manifest.enabledApiProposals) ||
      !manifest.enabledApiProposals.includes("customTextEditorNavigation"),
    "installed VSIX extensions cannot use this proposed API",
  );
});
