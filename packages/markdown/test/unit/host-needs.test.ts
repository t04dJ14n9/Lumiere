import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { allManifests, settingsUnavailableIn } from "../../src/plugins/catalog";
import { settingNeeds } from "../../src/shared/host-needs";

const manifest = JSON.parse(
  readFileSync(new URL("../../../../package.json", import.meta.url), "utf8"),
) as {
  contributes: { configuration: { properties: Record<string, unknown> }[] };
};
const contributed = new Set(
  manifest.contributes.configuration.flatMap((section) =>
    Object.keys(section.properties),
  ),
);

test("outside VS Code and Cursor, their settings are not offered", () => {
  const hidden = settingsUnavailableIn([]);
  for (const key of [
    "vscodian.markdown.plugins.cursorBridge.enabled",
    "vscodian.markdown.plugins.ideContext.enabled",
    "vscodian.markdown.plugins.bridge.enabled",
    "vscodian.markdown.plugins.marp.enabled",
    "vscodian.markdown.marp.open",
    "vscodian.markdown.editor.reclaimTextEditor",
    "vscodian.markdown.editor.reclaimInPlaceTextEditor",
    "vscodian.markdown.editor.warmTextDocument",
    // Outside VS Code the host saves notes itself.
    "vscodian.markdown.editor.autosave",
    "vscodian.markdown.links.focusNewTab",
    "vscodian.markdown.attachments.deleteUnlinkedAttachments",
    "vscodian.markdown.copyLinkForAgent.target",
    "vscodian.markdown.plugins.external",
    "vscodian.markdown.plugins.gitGutter.enabled",
    "vscodian.markdown.gitGutter.compareTo",
    "vscodian.markdown.gitDiffEditor.diffEditor",
    "vscodian.markdown.plugins.graph.enabled",
    "vscodian.markdown.graph.maxNodes",
  ]) {
    assert.ok(hidden.has(key), key);
  }
  for (const key of [
    "vscodian.markdown.plugins.agentBridge.enabled",
    "vscodian.markdown.editor.fontSize",
    "vscodian.markdown.editor.readableLineLength",
    "vscodian.markdown.outline.followCursor",
    "vscodian.markdown.plugins.vim.enabled",
  ]) {
    assert.ok(!hidden.has(key), key);
  }
});

test("a host that offers what they need shows them again", () => {
  assert.equal(settingsUnavailableIn(["workbench", "git", "panels"]).size, 0);
  const withGit = settingsUnavailableIn(["git"]);
  assert.ok(!withGit.has("vscodian.markdown.plugins.gitGutter.enabled"));
  // The rendered diff opens from VS Code's Source Control: Git alone is not enough.
  assert.ok(withGit.has("vscodian.markdown.plugins.gitDiffEditor.enabled"));
});

test("every setting with needs is one package.json contributes, so none escapes by a typo", () => {
  for (const key of settingNeeds(allManifests()).keys()) {
    assert.ok(contributed.has(key), `${key} is not a contributed setting`);
  }
});

test("a plugin whose needs a host cannot meet stays off there, with nothing else", async () => {
  const { switchesUnavailableIn } = await import("../../src/plugins/catalog");
  const off = switchesUnavailableIn([]);
  for (const id of [
    "bridge",
    "cursorBridge",
    "gitBlame",
    "gitDiffEditor",
    "gitGutter",
    "gitInline",
    "graph",
    "ideContext",
    "marp",
  ]) {
    const key = `vscodian.markdown.plugins.${id}.enabled`;
    assert.ok(off.has(key), key);
    assert.ok(contributed.has(key), `${key} is a real setting`);
  }
  for (const id of ["outline", "backlinks", "formatting", "tables"]) {
    assert.ok(!off.has(`vscodian.markdown.plugins.${id}.enabled`), id);
  }
  // A host with Git keeps its Git plugins, not the ones needing more.
  const withGit = switchesUnavailableIn(["git"]);
  assert.ok(!withGit.has("vscodian.markdown.plugins.gitBlame.enabled"));
  assert.ok(withGit.has("vscodian.markdown.plugins.gitDiffEditor.enabled"));
});
