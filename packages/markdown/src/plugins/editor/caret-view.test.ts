import assert from "node:assert/strict";
import test from "node:test";
import { EditorView } from "@codemirror/view";
import { withSheetWindow } from "../../../test/support/sheet-window";
import type { CaretMode, CaretSettings, VimCaretProfile } from "./caret";
import { caretExtension } from "./caret-view";

const settings: CaretSettings = {
  cursorStyle: "line",
  cursorBlinking: "blink",
  cursorSmoothCaretAnimation: "off",
  cursorWidth: 2,
};

interface ModalState {
  profile: VimCaretProfile;
  mode: CaretMode;
}

/**
 * A modal editor whose caret source changes under the view, as Vim's does:
 * the profile is a setting read on demand and the mode a state it reports.
 * `refresh` is the callback the source was handed to say its mode changed.
 */
function mountModal(source: ModalState) {
  let refresh = () => {};
  const view = new EditorView({
    doc: "alpha beta",
    parent: document.body,
    extensions: caretExtension({
      mode: () => source.mode,
      profile: () => source.profile,
      watch: (_view, changed) => {
        refresh = changed;
        return () => {};
      },
      settings: () => settings,
    }),
  });
  const layer = view.scrollDOM.querySelector<HTMLElement>(".mw-caret-layer")!;
  return {
    view,
    foreground: () => layer.style.getPropertyValue("--caret-foreground"),
    refresh: () => refresh(),
  };
}

test("switching the profile redraws the caret appearance without another edit", () => {
  withSheetWindow(() => {
    const modal = { profile: "codemirror", mode: "normal" } as ModalState;
    const { view } = mountModal(modal);
    assert.equal(view.dom.dataset.caretProfile, "codemirror");
    // Vim's reconfigure changes the profile it reports and dispatches nothing but an empty transaction.
    modal.profile = "vscodevim";
    view.dispatch({});
    assert.equal(view.dom.dataset.caretProfile, "vscodevim");
    view.destroy();
  });
});

test("a caret variable the new profile does not set is cleared", () => {
  withSheetWindow(() => {
    const modal = { profile: "codemirror", mode: "normal" } as ModalState;
    const { view, foreground } = mountModal(modal);
    assert.match(foreground(), /editor-foreground/);
    modal.profile = "obsidian";
    view.dispatch({});
    assert.equal(foreground(), "");
    view.destroy();
  });
});

test("a caret variable of a modal mode does not outlive the mode", () => {
  withSheetWindow(() => {
    const modal = { profile: "codemirror", mode: "normal" } as ModalState;
    const { view, foreground, refresh } = mountModal(modal);
    assert.match(foreground(), /editor-foreground/);
    // Insert mode follows the native caret, which sets no override.
    modal.mode = "insert";
    refresh();
    assert.equal(foreground(), "");
    view.destroy();
  });
});
