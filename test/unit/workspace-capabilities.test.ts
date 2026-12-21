import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync("package.json", "utf8")) as {
  capabilities: {
    untrustedWorkspaces: { restrictedConfigurations: string[] };
    virtualWorkspaces?: { supported: unknown; description?: string };
  };
};

// A folder that is not trusted must not choose where its passages are sent,
// where annotation files are written, or which PDFs may be written into:
// VS Code ignores its value of a restricted setting until it is trusted.
test("settings that send content or choose where files are written are restricted", () => {
  const restricted =
    manifest.capabilities.untrustedWorkspaces.restrictedConfigurations;
  for (const key of [
    "vscodian.markdown.copyLinkForAgent.target",
    "vscodian.pdf.agentBridge.enabled",
    "vscodian.pdf.copyLinkForAgent.target",
    "vscodian.pdf.annotations.folder",
    "vscodian.pdf.annotations.protectedFolders",
  ]) {
    assert.ok(restricted.includes(key), `${key} is restricted`);
  }
});

// Undeclared, VS Code treats the extension as fully supported in a virtual
// workspace, where the git features cannot work.
test("virtual workspace support is declared as limited, with what is off", () => {
  const virtual = manifest.capabilities.virtualWorkspaces;
  assert.equal(virtual?.supported, "limited");
  assert.match(virtual?.description ?? "", /git/);
});
