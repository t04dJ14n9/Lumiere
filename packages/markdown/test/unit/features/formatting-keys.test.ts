import test from "node:test";
import assert from "node:assert/strict";
import { keymap } from "@codemirror/view";
import { fixture } from "./fixture";

test("bold, italics and link keys stop in the editor so VS Code does not run them again", async () => {
  const f = fixture();
  await f.configure({ formatting: { enabled: true, config: {} } });
  const bindings = f.view.state.facet(keymap).flat();
  for (const key of ["Mod-b", "Mod-i", "Mod-k"]) {
    const binding = bindings.find((item) => item.key === key);
    assert.ok(binding, key);
    // VS Code forwards keystrokes that reach the webview window to its
    // keybinding service: Ctrl+B would bold, then unbold.
    assert.equal(binding.stopPropagation, true, key);
  }
});

test("with table cells selected, formatting acts on the cells and editing commands leave the hidden caret alone", async () => {
  const f = fixture();
  await f.configure({ formatting: { enabled: true, config: {} } });
  const formatted: (string | null)[] = [];
  f.root.on("formatting/cellSelection", () => ({
    format: (marker) => formatted.push(marker),
  }));
  const before = f.view.state.doc.toString();
  const run = (id: string) => f.handlers.get(`editor:${id}`)!();
  for (const id of ["toggle-bold", "toggle-italics", "clear-formatting"]) {
    assert.equal(run(`${id}`), true, id);
  }
  for (const id of ["set-heading-2", "insert-link", "delete-paragraph"]) {
    assert.equal(run(id), false, id);
  }
  assert.deepEqual(formatted, ["**", "*", null]);
  assert.equal(f.view.state.doc.toString(), before);
});
