import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import {
  copyEditorSelection,
  cutEditorSelection,
  type CutSource,
} from "./copy-selection";

/**
 * The editor as the page holds it: prose, a rendered Mermaid block (its
 * labels are SVG text) and a table whose cells are nested editors.
 */
const EDITOR = `<div class="cm-editor"><div class="cm-content"><div class="cm-line">Before the diagram.</div><section class="hybrid-block hybrid-diagram"><svg><g class="node"><text><tspan>Review the draft</tspan></text></g></svg></section><section class="hybrid-block hybrid-table"><div class="cm-editor"><div class="cm-content">cell</div></div></section></div></div>`;

interface Outcome {
  result: boolean;
  commands: string[];
  focused: number;
}

function run(
  scenario: (page: {
    editor: Element;
    selectContents: (node: Node) => void;
    selectBetween: (from: Node, to: Node) => void;
    refuseClipboard: () => void;
    copy: (state: { empty: boolean }[]) => Outcome;
    cut: (state: { empty: boolean }[], readOnly?: boolean) => Outcome;
  }) => void,
): void {
  const dom = new JSDOM(`<!doctype html><body>${EDITOR}</body>`);
  const { document } = dom.window;
  let acceptsCopy = true;
  const globals = globalThis as Record<string, unknown>;
  const previous = { Element: globals.Element };
  globals.Element = dom.window.Element;
  try {
    const editor = document.querySelector(".cm-editor")!;
    const invoke = (
      key: (view: CutSource) => boolean,
      ranges: { empty: boolean }[],
      readOnly: boolean,
    ): Outcome => {
      const commands: string[] = [];
      let focused = 0;
      document.execCommand = (command: string) => {
        commands.push(command);
        return acceptsCopy;
      };
      const result = key({
        dom: editor as HTMLElement,
        state: { selection: { ranges }, readOnly },
        focus: () => {
          focused += 1;
        },
      });
      return { result, commands, focused };
    };
    scenario({
      editor,
      selectContents: (node) => {
        document.getSelection()!.selectAllChildren(node);
      },
      selectBetween: (from, to) => {
        document.getSelection()!.setBaseAndExtent(from, 0, to, 1);
      },
      refuseClipboard: () => {
        acceptsCopy = false;
      },
      copy: (ranges) => invoke(copyEditorSelection, ranges, false),
      cut: (ranges, readOnly = false) =>
        invoke(cutEditorSelection, ranges, readOnly),
    });
  } finally {
    globals.Element = previous.Element;
  }
}

const STALE = [{ empty: false }];
const CARET = [{ empty: true }];

test("a label selected in a diagram is copied as the browser selected it, not as CodeMirror's stale selection", () => {
  run(({ editor, selectContents, copy }) => {
    selectContents(editor.querySelector("tspan")!);
    // Focusing would write CodeMirror's selection over the label's.
    assert.deepEqual(copy(STALE), {
      result: true,
      commands: ["copy"],
      focused: 0,
    });
  });
});

test("a label selected in a diagram is copied while CodeMirror holds only a caret", () => {
  run(({ editor, selectContents, copy }) => {
    selectContents(editor.querySelector("tspan")!);
    assert.deepEqual(copy(CARET), {
      result: true,
      commands: ["copy"],
      focused: 0,
    });
  });
});

test("CodeMirror's own selection is copied after focusing the editor", () => {
  run(({ editor, selectContents, copy }) => {
    selectContents(editor.querySelector(".cm-line")!);
    assert.deepEqual(copy(STALE), {
      result: true,
      commands: ["copy"],
      focused: 1,
    });
  });
});

test("with nothing selected Copy stays unhandled, so Vim's Ctrl+C can Esc", () => {
  run(({ editor, selectContents, copy }) => {
    assert.deepEqual(copy(CARET), { result: false, commands: [], focused: 0 });
    // A caret in the diagram is not a selection either.
    selectContents(editor.querySelector("tspan")!);
    editor.ownerDocument.getSelection()!.collapseToStart();
    assert.deepEqual(copy(CARET), { result: false, commands: [], focused: 0 });
  });
});

test("a selection from prose into the diagram is CodeMirror's", () => {
  run(({ editor, selectBetween, copy }) => {
    selectBetween(
      editor.querySelector(".cm-line")!,
      editor.querySelector("tspan")!,
    );
    assert.deepEqual(copy(STALE), {
      result: true,
      commands: ["copy"],
      focused: 1,
    });
  });
});

test("a selection in a table cell's own editor is not the rendered block's", () => {
  run(({ editor, selectContents, copy }) => {
    selectContents(editor.querySelector(".hybrid-table .cm-content")!);
    assert.deepEqual(copy(STALE), {
      result: true,
      commands: ["copy"],
      focused: 1,
    });
  });
});

test("Cut with a label selected only copies it: CodeMirror's stale selection is not removed", () => {
  run(({ editor, selectContents, cut }) => {
    selectContents(editor.querySelector("tspan")!);
    // Cutting would remove the older passage; focusing would wipe the label's selection.
    assert.deepEqual(cut(STALE), {
      result: true,
      commands: ["copy"],
      focused: 0,
    });
  });
});

test("Cut with a label selected copies it while CodeMirror holds only a caret, or the note is read-only", () => {
  run(({ editor, selectContents, cut }) => {
    selectContents(editor.querySelector("tspan")!);
    for (const outcome of [cut(CARET), cut(STALE, true)]) {
      assert.deepEqual(outcome, {
        result: true,
        commands: ["copy"],
        focused: 0,
      });
    }
  });
});

test("Cut still cuts CodeMirror's own selection after focusing the editor", () => {
  run(({ editor, selectContents, cut }) => {
    selectContents(editor.querySelector(".cm-line")!);
    assert.deepEqual(cut(STALE), {
      result: true,
      commands: ["cut"],
      focused: 1,
    });
  });
});

test("Cut with nothing selected, or in a read-only note, stays unhandled, so Vim's Ctrl+X can decrement", () => {
  run(({ editor, selectContents, cut }) => {
    assert.deepEqual(cut(CARET), { result: false, commands: [], focused: 0 });
    selectContents(editor.querySelector(".cm-line")!);
    assert.deepEqual(cut(STALE, true), {
      result: false,
      commands: [],
      focused: 0,
    });
  });
});

test("Cut of a selection from prose into the diagram is CodeMirror's", () => {
  run(({ editor, selectBetween, cut }) => {
    selectBetween(
      editor.querySelector(".cm-line")!,
      editor.querySelector("tspan")!,
    );
    assert.deepEqual(cut(STALE), {
      result: true,
      commands: ["cut"],
      focused: 1,
    });
  });
});

test("a label owns Copy and Cut even when the browser refuses to copy it, so Vim's Ctrl+C and Ctrl+X never reach CodeMirror's stale caret", () => {
  run(({ editor, selectContents, refuseClipboard, copy, cut }) => {
    selectContents(editor.querySelector("tspan")!);
    refuseClipboard();
    // Unhandled, the key would fall through to Vim: Ctrl+X decrementing the
    // number under the caret the reader left, Ctrl+C leaving insert mode.
    for (const outcome of [
      copy(STALE),
      cut(STALE),
      cut(CARET),
      cut(STALE, true),
    ]) {
      assert.deepEqual(outcome, {
        result: true,
        commands: ["copy"],
        focused: 0,
      });
    }
  });
});
