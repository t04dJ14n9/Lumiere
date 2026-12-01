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
  createDiagramClickGuard,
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
    "select-and-clear-text",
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

test("chrome-row catcher owns the padding above the hidden fence", () => {
  const catcher = css.match(
    /\.cm-editor\.mw-external-text-selection \.hybrid-diagram::before\s*\{([^}]*)\}/,
  )?.[1];
  assert.ok(catcher);
  assert.match(catcher, /pointer-events:\s*auto/);
  assert.match(catcher, /z-index:\s*3/);
  assert.match(catcher, /height:\s*calc\(10px \+ 1\.1em \+ 4px \+ 4px\)/);
});

test("clearing outside selection suppresses the click even after Edit becomes live", () => {
  const guard = createDiagramClickGuard();
  const target = new EventTarget();
  target.addEventListener("click", guard.onClick, true);
  let edits = 0;
  let externalSelection = true;
  target.addEventListener("click", () => {
    if (!externalSelection) {
      edits++;
    }
  });
  const press = new Event("mousedown", { cancelable: true });
  guard.blockPress(press);
  externalSelection = false; // dispatch synchronously removes the CSS catcher
  const click = new Event("click", { cancelable: true });
  target.dispatchEvent(click);
  assert.equal(press.defaultPrevented, true);
  assert.equal(click.defaultPrevented, true);
  assert.equal(edits, 0);
  target.dispatchEvent(new Event("click"));
  assert.equal(edits, 1, "suppression is one-shot");
  guard.blockPress(new Event("mousedown"));
  guard.beginPress(); // a canceled gesture must not swallow the next normal press
  target.dispatchEvent(new Event("click"));
  assert.equal(edits, 2);
});

test("controls remain native without outside selection and non-primary presses are ignored", () => {
  for (const button of [0, 1, 2]) {
    assert.equal(
      diagramPressAction({
        button,
        onControl: true,
        onNativeSelectableLabel: false,
        externalTextSelection: false,
      }),
      "ignore",
    );
  }
  assert.equal(
    diagramPressAction({
      button: 2,
      onControl: true,
      onNativeSelectableLabel: false,
      externalTextSelection: true,
    }),
    "ignore",
  );
});
test("selection handler guards the press before dispatch and captures before controls and CodeMirror", () => {
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "diagram-selection.ts"),
    "utf8",
  );
  assert.match(source, /clickGuard\.blockPress\(event\)[\s\S]*?view\.dispatch/);
  assert.match(source, /addEventListener\("mousedown", onMouseDown, true\)/);
  assert.match(
    source,
    /addEventListener\("click", clickGuard\.onClick, true\)/,
  );
  assert.match(
    source,
    /removeEventListener\("click", clickGuard\.onClick, true\)/,
  );
});
