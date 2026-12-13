import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("Lumiere does not start from the workspace's Markdown files alone, and Markdown opens still start it", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8")) as {
    activationEvents?: unknown;
    enabledApiProposals?: unknown;
  };
  // `workspaceContains:**/*.md` made VS Code search the whole workspace at
  // every startup, so it is removed. Verified in test/vscode/cold: a cold Find
  // in Files click and a cold Quick Open each open the note in Lumiere.
  // Not verified: the legacy text-first route that the event was added to
  // migrate before Search opens. The Markdown language activation stays, so
  // that migration still runs when a Markdown file opens.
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
