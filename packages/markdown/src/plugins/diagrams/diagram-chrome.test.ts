import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DIAGRAM_SELECTED_CLASS,
  EXTERNAL_TEXT_SELECTION_CLASS,
  caretAfterClearingExternalSelection,
  diagramActionChromeVisible,
  diagramPressAction,
  isExternalTextSelection,
  isExternalTextSelectionInEditor,
  nextSelectedDiagram,
  selectionTouchesDiagram,
} from "./diagram-chrome";

const css = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "diagrams.css"),
  "utf8",
);

test("diagram chrome is hidden when typographic selection starts outside the diagram", () => {
  const shown = {
    hovered: true,
    buttonFocusVisible: false,
    diagramSelected: true,
    externalTextSelection: false,
  };
  assert.equal(diagramActionChromeVisible(shown), true);
  assert.equal(
    diagramActionChromeVisible({ ...shown, externalTextSelection: true }),
    false,
  );
  assert.equal(
    diagramActionChromeVisible({
      hovered: false,
      buttonFocusVisible: true,
      diagramSelected: false,
      externalTextSelection: true,
    }),
    false,
  );
  assert.equal(
    diagramActionChromeVisible({
      hovered: false,
      buttonFocusVisible: false,
      diagramSelected: true,
      externalTextSelection: false,
    }),
    true,
  );
  assert.equal(
    diagramActionChromeVisible({
      hovered: true,
      buttonFocusVisible: false,
      diagramSelected: false,
      externalTextSelection: false,
    }),
    true,
  );
});

test("Vim visual and Vim-off typographic selections are both external text selections", () => {
  for (const vimVisual of [false, true]) {
    assert.equal(
      isExternalTextSelectionInEditor({
        empty: false,
        touchesDiagram: false,
        vimVisual,
      }),
      true,
      `vimVisual=${vimVisual}`,
    );
    assert.equal(
      isExternalTextSelectionInEditor({
        empty: true,
        touchesDiagram: false,
        vimVisual,
      }),
      false,
      `empty caret, vimVisual=${vimVisual}`,
    );
    assert.equal(
      isExternalTextSelectionInEditor({
        empty: false,
        touchesDiagram: true,
        vimVisual,
      }),
      false,
      `selection inside the diagram, vimVisual=${vimVisual}`,
    );
  }
  assert.equal(
    isExternalTextSelection({ empty: false, touchesDiagram: false }),
    true,
  );
});

test("a paragraph selection above a diagram does not touch the diagram span", () => {
  const diagram = { from: 80, to: 140 };
  assert.equal(
    selectionTouchesDiagram([{ from: 10, to: 40 }], [diagram]),
    false,
  );
  assert.equal(
    selectionTouchesDiagram([{ from: 80, to: 100 }], [diagram]),
    true,
  );
  assert.equal(
    selectionTouchesDiagram([{ from: 70, to: 90 }], [diagram]),
    true,
  );
  assert.equal(
    selectionTouchesDiagram([{ from: 20, to: 20 }], [diagram]),
    false,
  );
});

test("a later click on the diagram selects it again and clears leftover text selection", () => {
  assert.equal(
    diagramPressAction({
      button: 0,
      onControl: false,
      onNativeSelectableLabel: false,
      externalTextSelection: true,
    }),
    "select-and-clear-text",
  );
  assert.equal(
    diagramPressAction({
      button: 0,
      onControl: false,
      onNativeSelectableLabel: false,
      externalTextSelection: false,
    }),
    "select",
  );
  assert.equal(
    diagramPressAction({
      button: 0,
      onControl: true,
      onNativeSelectableLabel: false,
      externalTextSelection: true,
    }),
    "ignore",
  );
  assert.equal(
    diagramPressAction({
      button: 0,
      onControl: false,
      onNativeSelectableLabel: true,
      externalTextSelection: true,
    }),
    "ignore",
  );
  assert.equal(
    caretAfterClearingExternalSelection({
      head: 24,
      diagramFrom: 80,
      diagramTo: 140,
    }),
    24,
  );
  assert.equal(
    caretAfterClearingExternalSelection({
      head: 90,
      diagramFrom: 80,
      diagramTo: 140,
    }),
    79,
  );
});

test("diagram-selected state is cleared when the editor selection changes", () => {
  const range = { from: 80, to: 140 };
  assert.deepEqual(
    nextSelectedDiagram({
      current: range,
      selected: range,
      docChanged: false,
      selectionSet: true,
    }),
    range,
  );
  assert.equal(
    nextSelectedDiagram({
      current: range,
      docChanged: false,
      selectionSet: true,
    }),
    null,
  );
  assert.equal(
    nextSelectedDiagram({
      current: range,
      docChanged: true,
      selectionSet: false,
    }),
    null,
  );
  assert.deepEqual(
    nextSelectedDiagram({
      current: range,
      docChanged: false,
      selectionSet: false,
    }),
    range,
  );
  assert.equal(
    nextSelectedDiagram({
      current: range,
      selected: null,
      docChanged: false,
      selectionSet: true,
    }),
    null,
  );
});

test("CSS hides diagram actions while typographic selection is active outside the diagram", () => {
  const selected = new RegExp(
    `\\.hybrid-diagram\\.${DIAGRAM_SELECTED_CLASS}[^{]*\\.(inspect-diagram|copy-code|edit-block)`,
  );
  assert.match(css, selected);
  assert.match(
    css,
    new RegExp(
      `\\.cm-editor\\.${EXTERNAL_TEXT_SELECTION_CLASS}[^{]*\\.hybrid-diagram[^{]*\\.inspect-diagram`,
    ),
  );
  const hide = css.match(
    new RegExp(
      `\\.cm-editor\\.${EXTERNAL_TEXT_SELECTION_CLASS}[\\s\\S]*?\\.hybrid-diagram[\\s\\S]*?\\{[^}]*\\}`,
    ),
  )?.[0];
  assert.ok(hide, "expected a hide rule for leftover Inspect/Copy/Edit");
  assert.match(hide, /inspect-diagram/);
  assert.match(hide, /copy-code/);
  assert.match(hide, /edit-block/);
  assert.match(hide, /opacity:\s*0/);
  assert.match(hide, /pointer-events:\s*none/);
});
