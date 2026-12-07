import test from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import type * as WorkbenchService from "../../../src/host/services/workbench";
import { viewReadyContext } from "../../../src/shared/view-context";
import { forgetModules } from "../../support/module-cache";

// The VS Code adapter of a tree marks the view ready for as long as the view
// exists, so welcome text and title actions follow its plugin.

function createTree(executed: unknown[][]) {
  const vscode = {
    EventEmitter: class {
      event = () => ({ dispose() {} });
      fire() {}
      dispose() {}
    },
    Disposable: class {
      constructor(private readonly onDispose: () => void) {}
      dispose() {
        this.onDispose();
      }
      static from(...items: { dispose(): void }[]) {
        return { dispose: () => items.forEach((item) => item.dispose()) };
      }
    },
    commands: {
      executeCommand: (...args: unknown[]) => {
        executed.push(args);
        return Promise.resolve();
      },
    },
    window: { createTreeView: () => ({ dispose() {} }) },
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
    const { createWorkbenchViews } =
      require("../../../src/host/services/workbench.ts") as typeof WorkbenchService;
    return createWorkbenchViews({} as never).tree(
      "lumiere.markdown.backlinks",
      { roots: () => [], children: () => [] },
    );
  } finally {
    loader._load = originalLoad;
  }
}

test("a tree sets its view's ready key when created and clears it when disposed", () => {
  const executed: unknown[][] = [];
  const tree = createTree(executed);
  const key = viewReadyContext("lumiere.markdown.backlinks");
  assert.equal(key, "lumiere.markdown.backlinks.ready");
  assert.deepEqual(executed, [["setContext", key, true]]);
  tree.dispose();
  assert.deepEqual(executed, [
    ["setContext", key, true],
    ["setContext", key, undefined],
  ]);
});
