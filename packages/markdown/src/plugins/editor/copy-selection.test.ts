import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { copyEditorSelection } from "./copy-selection";

/**
 * The editor as the page holds it: prose, a rendered Mermaid block (its
 * labels are SVG text) and a table whose cells are nested editors.
 */
const EDITOR = `<div class="cm-editor"><div class="cm-content"><div class="cm-line">Before the diagram.</div><section class="hybrid-block hybrid-diagram"><svg><g class="node"><text><tspan>Review the draft</tspan></text></g></svg></section><section class="hybrid-block hybrid-table"><div class="cm-editor"><div class="cm-content">cell</div></div></section></div></div>`;

function run(
  scenario: (page: {
    editor: Element;
    selectContents: (node: Node) => void;
    selectBetween: (from: Node, to: Node) => void;
    copy: (state: { empty: boolean }[]) => {
      result: boolean;
      commands: string[];
      focused: number;
    };
  }) => void,
): void {
  const dom = new JSDOM(`<!doctype html><body>${EDITOR}</body>`);
  const { document } = dom.window;
  const globals = globalThis as Record<string, unknown>;
  const previous = { Element: globals.Element };
  globals.Element = dom.window.Element;
  try {
    const editor = document.querySelector(".cm-editor")!;
    scenario({
      editor,
      selectContents: (node) => {
        document.getSelection()!.selectAllChildren(node);
      },
      selectBetween: (from, to) => {
        document.getSelection()!.setBaseAndExtent(from, 0, to, 1);
      },
      copy: (ranges) => {
        const commands: string[] = [];
        let focused = 0;
        document.execCommand = (command: string) => {
          commands.push(command);
          return true;
        };
        const result = copyEditorSelection({
          dom: editor as HTMLElement,
          state: { selection: { ranges } },
          focus: () => {
            focused += 1;
          },
        });
        return { result, commands, focused };
      },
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
