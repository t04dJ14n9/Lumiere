import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseToolbarMode,
  parseToolbarSettings,
  showStatusBarButtons,
} from "../../src/shared/toolbar-settings";

test("a toolbar mode is chrome or none; anything else is chrome", () => {
  assert.equal(parseToolbarMode("chrome"), "chrome");
  assert.equal(parseToolbarMode("none"), "none");
  for (const value of [undefined, null, "", "None", "compact", 42]) {
    assert.equal(parseToolbarMode(value), "chrome");
  }
});

test("status bar buttons show unless set to never", () => {
  assert.equal(showStatusBarButtons("auto"), true);
  assert.equal(showStatusBarButtons(undefined), true);
  assert.equal(showStatusBarButtons("always"), true);
  assert.equal(showStatusBarButtons("never"), false);
});

test("toolbar settings from a message fall back to the defaults", () => {
  assert.deepEqual(parseToolbarSettings({ mode: "none" }), { mode: "none" });
  assert.deepEqual(parseToolbarSettings({ mode: "sideways" }), {
    mode: "chrome",
  });
  for (const value of [undefined, null, 3]) {
    assert.deepEqual(parseToolbarSettings(value), { mode: "chrome" });
  }
});
