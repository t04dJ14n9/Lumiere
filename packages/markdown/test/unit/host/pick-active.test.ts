import test from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import type * as WorkbenchService from "../../../src/host/services/workbench";
import { forgetModules } from "../../support/module-cache";

// The VS Code adapter of Dialogs.pick, against a stand-in quick pick.

function loadWorkbench(vscode: unknown) {
  const loader = Module as typeof Module & {
    _load(id: string, ...args: unknown[]): unknown;
  };
  const originalLoad = loader._load;
  loader._load = (id, ...args) =>
    id === "vscode" ? vscode : originalLoad.call(Module, id, ...args);
  const require = createRequire(import.meta.url);
  forgetModules(require, "/src/host/", "/src/shared/");
  try {
    return require("../../../src/host/services/workbench.ts") as typeof WorkbenchService;
  } finally {
    loader._load = originalLoad;
  }
}

test("a pick opens on the row marked active, else on VS Code's first", () => {
  for (const [active, expected] of [
    [true, ["b"]],
    [false, undefined],
  ] as const) {
    const opened = {
      items: [] as { label: string }[],
      activeItems: undefined as { label: string }[] | undefined,
      onDidChangeValue: () => {},
      onDidAccept: () => {},
      onDidHide: () => {},
      show: () => {},
    };
    const { createDialogs } = loadWorkbench({
      window: { createQuickPick: () => opened },
    });
    void createDialogs().pick({
      placeholder: "p",
      items: () => [
        { label: "a", value: 1 },
        { label: "b", value: 2, active },
      ],
    });
    assert.deepEqual(
      opened.activeItems?.map((row) => row.label),
      expected,
    );
  }
});
