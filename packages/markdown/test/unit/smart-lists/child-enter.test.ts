import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import {
  codeFolding,
  ensureSyntaxTree,
  foldEffect,
  foldedRanges,
} from "@codemirror/language";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";
import { enterBesideChildren } from "../../../src/plugins/smartLists/child-enter";
import { renumberOnEdit } from "../../../src/plugins/smartLists/renumber";

/** Enter with the caret at `|`; `fold` folds everything below the caret line. */
function enter(text: string, { fold = false, readOnly = false } = {}) {
  const head = text.indexOf("|");
  let state = EditorState.create({
    doc: text.replace("|", ""),
    selection: { anchor: head },
    extensions: [
      markdownLanguageSupport(),
      renumberOnEdit,
      codeFolding(),
      EditorState.readOnly.of(readOnly),
    ],
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  if (fold) {
    const last = state.doc.line(state.doc.lines - 1).to;
    state = state.update({
      effects: foldEffect.of({ from: head, to: last }),
    }).state;
  }
  const handled = enterBesideChildren({
    state,
    dispatch: (tr) => {
      state = tr.state;
    },
  });
  if (!handled) {
    return undefined;
  }
  if (fold) {
    assert.equal(foldedRanges(state).size, 1, "the fold stays");
  }
  const at = state.selection.main.head;
  return state.sliceDoc(0, at) + "|" + state.sliceDoc(at);
}

test("Enter at the end of a parent item adds its first sub-item", () => {
  assert.equal(enter("- parent|\n\t- child"), "- parent\n\t- |\n\t- child");
  assert.equal(
    enter("- parent|\n    * child"),
    "- parent\n    * |\n    * child",
  );
  assert.equal(
    enter("1. parent|\n\t1. child\n2. b"),
    "1. parent\n\t1. |\n\t2. child\n2. b",
  );
  assert.equal(
    enter("- [x] parent|\n\t- [x] child"),
    "- [x] parent\n\t- [ ] |\n\t- [x] child",
  );
  assert.equal(
    enter("> - parent|\n> \t- child"),
    "> - parent\n> \t- |\n> \t- child",
  );
  assert.equal(enter("- 父项|\n\n\t- 子项"), "- 父项\n\t- |\n\n\t- 子项");
});

test("Enter goes on as usual without a sub-item to join", () => {
  assert.equal(enter("- a|\n- b"), undefined);
  assert.equal(enter("- a|\n  - two spaces are no level"), undefined);
  assert.equal(enter("- a|\n\ttext"), undefined);
  assert.equal(enter("- a|b\n\t- child"), undefined);
  assert.equal(enter("- |\n\t- child"), undefined);
  assert.equal(enter("> - a|\n\t- not quoted"), undefined);
  assert.equal(enter("```\n- a|\n\t- child\n```"), undefined);
  assert.equal(enter("- a|\n\t- child", { readOnly: true }), undefined);
});

test("Enter on an item with folded sub-items adds a sibling after them", () => {
  assert.equal(
    enter("- parent|\n\t- child\n- next", { fold: true }),
    "- parent\n\t- child\n- |\n- next",
  );
  assert.equal(
    enter("1. parent|\n\t1. child\n2. next", { fold: true }),
    "1. parent\n\t1. child\n2. |\n3. next",
  );
});

test("A sub-item is a tab or four spaces deeper, past the quote markers", () => {
  for (const indent of ["    ", "\t", "\t\t", "        "]) {
    assert.ok(enter(`- a|\n${indent}- b`), JSON.stringify(indent));
  }
  assert.equal(enter("- a|\n   - b"), undefined);
  assert.ok(enter("> - a|\n>     - b"));
  assert.equal(enter("> - a|\n>    - b"), undefined);
  assert.ok(enter("> > - a|\n> > \t- b"));
  assert.equal(enter("> - a|\n> > \t- b"), undefined);
  assert.equal(enter("    - a|\n\t- same level"), undefined);
});
