import assert from "node:assert/strict";
import test from "node:test";
import { bindRenderedTasks } from "../../../src/plugins/tasks/post-process";
import type { RenderPass } from "../../../src/plugins/render/api";
import type { Context } from "@workshop/core";
import { staticInputs } from "../../support/static-inputs";

/** Ticks the first rendered task of `source` (`data-line` counts from the body) and returns what the editor was asked to change. */
function tick(source: string): unknown[] {
  let click = () => {};
  const box = {
    dataset: { line: "0" },
    disabled: false,
    checked: true,
    addEventListener(_event: string, run: () => void) {
      click = run;
    },
  };
  const pass = {
    source,
    sourceLine: 0,
    ancestry: [],
    container: { querySelectorAll: () => [box] },
    onDispose() {},
  } as unknown as RenderPass;
  const dispatched: unknown[] = [];
  bindRenderedTasks({
    pass,
    cleanups: new Set(),
    editor: {
      view: {
        state: { doc: { toString: () => source } },
        dispatch: (spec: unknown) => dispatched.push(spec),
      },
    } as unknown as Context["editor"],
    rpc: {} as Context["rpc"],
    logger: { debug() {}, warn() {}, error() {} },
  });
  click();
  return dispatched;
}

test("a task's line counts from the body, after the frontmatter", () => {
  const body = "- [ ] one\n- [x] two\n";
  const plain = tick(body);
  const withHeader = tick(`---\ntitle: A\n---\n${body}`);
  assert.equal(plain.length, 1);
  assert.equal(withHeader.length, 1);
  // The header's three lines move the change, not its text.
  const insert = (spec: unknown) =>
    (spec as { changes: { insert: string } }).changes.insert;
  assert.equal(insert(withHeader[0]), insert(plain[0]));
  assert.equal(
    (withHeader[0] as { changes: { from: number } }).changes.from,
    (plain[0] as { changes: { from: number } }).changes.from + 17,
  );
});

test("task boxes need no YAML runtime", async () => {
  const inputs = await staticInputs("src/plugins/tasks/webview.ts");
  assert.ok(inputs.some((file) => file.endsWith("tasks/post-process.ts")));
  assert.deepEqual(
    inputs.filter((file) => file.startsWith("node_modules/yaml/")),
    [],
  );
});
