import test from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import type * as WorkbenchService from "../../../src/host/services/workbench";
import { forgetModules } from "../../support/module-cache";

// The VS Code adapter of Dialogs.input, against a stand-in showInputBox.

interface InputBoxOptions {
  value?: string;
  ignoreFocusOut?: boolean;
  validateInput?(value: string): string | undefined;
}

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

function dialogsWith(shown: InputBoxOptions[]) {
  const { createDialogs } = loadWorkbench({
    window: {
      showInputBox: async (options: InputBoxOptions) => {
        shown.push(options);
        return options.value;
      },
    },
  });
  return createDialogs();
}

test("a live input reports each edit and stays open when focus leaves", async () => {
  const shown: InputBoxOptions[] = [];
  const edits: string[] = [];
  const result = await dialogsWith(shown).input({
    prompt: "Filter",
    value: "a",
    validate: (value) => (value === "bad" ? "Not valid" : undefined),
    onChange: (value) => edits.push(value),
    keepOpen: true,
  });
  assert.equal(result, "a");
  assert.equal(shown[0]!.ignoreFocusOut, true);
  assert.equal(shown[0]!.validateInput!("ab"), undefined);
  assert.equal(shown[0]!.validateInput!("bad"), "Not valid");
  assert.deepEqual(edits, ["ab", "bad"]);
});

test("a plain input closes when focus leaves", async () => {
  const shown: InputBoxOptions[] = [];
  await dialogsWith(shown).input({
    prompt: "Name",
    value: "",
    validate: () => undefined,
  });
  assert.equal(shown[0]!.ignoreFocusOut, false);
});
