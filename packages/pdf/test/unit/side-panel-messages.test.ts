import assert from "node:assert/strict";
import { test } from "node:test";
import { parseViewerMessage } from "../../src/shared/messages";
import { PANEL_CONTROL_IDS } from "../../src/shared/panel-controls";
test("the viewer's side panel state is accepted when well-formed, with the width kept in range", () => {
  assert.deepEqual(
    parseViewerMessage({
      type: "sidePanel",
      state: { open: true, width: 9999, tab: "annotations" },
    }),
    {
      type: "sidePanel",
      state: { open: true, width: 640, tab: "annotations" },
    },
  );
});

test("a side panel state that is not one is refused", () => {
  for (const state of [undefined, null, "open", 1, {}, { open: "yes" }, []]) {
    assert.equal(
      parseViewerMessage({ type: "sidePanel", state }),
      undefined,
      JSON.stringify(state),
    );
  }
});

test("a control of the strip is accepted by its id, and the message carries nothing else", () => {
  for (const control of PANEL_CONTROL_IDS) {
    assert.deepEqual(
      parseViewerMessage({
        type: "panelControl",
        control,
        command: "workbench.action.files.save",
        args: [1],
      }),
      { type: "panelControl", control },
      control,
    );
  }
});

test("a control that is not one of the eleven is refused: a command id, an inherited name, anything but a string", () => {
  for (const control of [
    "vscodian.pdf.find",
    "workbench.action.quit",
    "constructor",
    "__proto__",
    "toString",
    "Find",
    "",
    " find",
    undefined,
    null,
    1,
    true,
    ["find"],
    { id: "find" },
  ]) {
    assert.equal(
      parseViewerMessage({ type: "panelControl", control }),
      undefined,
      String(control),
    );
  }
  assert.equal(parseViewerMessage({ type: "panelControl" }), undefined);
  assert.equal(
    parseViewerMessage({ type: "panelControl", controls: ["find"] }),
    undefined,
  );
});
