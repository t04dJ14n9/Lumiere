import test from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import type * as CommandsService from "../../../src/host/services/commands";
import { forgetModules } from "../../support/module-cache";

// The VS Code adapter of HostCommands turns a plugin's URI string into a Uri
// for the commands that take one.

class Uri {
  private constructor(readonly value: string) {}
  static parse(value: string) {
    return new Uri(value);
  }
  toString() {
    return this.value;
  }
}

function loadCommands(executed: unknown[][]) {
  const vscode = {
    Uri,
    commands: {
      async executeCommand(...args: unknown[]) {
        executed.push(args);
      },
    },
  };
  const loader = Module as typeof Module & {
    _load(id: string, ...args: unknown[]): unknown;
  };
  const originalLoad = loader._load;
  loader._load = (id, ...args) =>
    id === "vscode" ? vscode : originalLoad.call(Module, id, ...args);
  const require = createRequire(import.meta.url);
  forgetModules(require, "/src/host/", "/src/shared/");
  try {
    return require("../../../src/host/services/commands.ts") as typeof CommandsService;
  } finally {
    loader._load = originalLoad;
  }
}

test("Reveal in Explorer gets a Uri for a folder a plugin names by string", async () => {
  const executed: unknown[][] = [];
  const commands = loadCommands(executed).createHostCommands();
  await commands.execute("revealInExplorer", "file:///vault/Projects");
  const [id, uri] = executed[0]!;
  assert.equal(id, "revealInExplorer");
  assert.ok(uri instanceof Uri);
  assert.equal(String(uri), "file:///vault/Projects");
});
