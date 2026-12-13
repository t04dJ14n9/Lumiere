import test from "node:test";
import assert from "node:assert/strict";
import { resolveIdeContextSendTarget } from "../../src/ide-context/resolve-target";

function envWith(commands: string[]) {
  return { commands: new Set(commands) };
}

test("auto + both Claude and Codex available → picker (never silent open)", () => {
  assert.equal(
    resolveIdeContextSendTarget(
      "auto",
      envWith([
        "claude-vscode.editor.open",
        "chatgpt.openSidebar",
        "chatgpt.addFileToThread",
      ]),
    ),
    "picker",
  );
});

test("auto + sole Claude → claudeCode", () => {
  assert.equal(
    resolveIdeContextSendTarget("auto", envWith(["claude-vscode.editor.open"])),
    "claudeCode",
  );
});

test("auto + sole Codex → codex", () => {
  assert.equal(
    resolveIdeContextSendTarget(
      "auto",
      envWith(["chatgpt.openSidebar", "chatgpt.addFileToThread"]),
    ),
    "codex",
  );
});

test("auto with no agent stays on the clipboard, and a setting that names only the editor's chat never opens an agent", () => {
  assert.equal(resolveIdeContextSendTarget("auto", envWith([])), "clipboard");
  // Claude Code is installed, so a fall-through to the sole-agent rule would open it.
  const withClaude = [
    "claude-vscode.editor.open",
    "workbench.action.chat.open",
  ];
  for (const setting of ["cursor", "chat", "clipboard"] as const) {
    assert.equal(
      resolveIdeContextSendTarget(setting, envWith(withClaude)),
      "clipboard",
      setting,
    );
  }
});

test("forced claudeCode when available → claudeCode; when unavailable → clipboard", () => {
  assert.equal(
    resolveIdeContextSendTarget(
      "claudeCode",
      envWith(["claude-vscode.editor.open"]),
    ),
    "claudeCode",
  );
  assert.equal(
    resolveIdeContextSendTarget("claudeCode", envWith([])),
    "clipboard",
  );
});

test("forced codex when available → codex; when unavailable → clipboard", () => {
  assert.equal(
    resolveIdeContextSendTarget(
      "codex",
      envWith(["chatgpt.openSidebar", "chatgpt.addFileToThread"]),
    ),
    "codex",
  );
  assert.equal(
    resolveIdeContextSendTarget("codex", envWith(["chatgpt.openSidebar"])),
    "clipboard",
  );
});
