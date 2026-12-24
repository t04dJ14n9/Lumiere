import test from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { ensureSyntaxTree, indentUnit } from "@codemirror/language";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";
import {
  enterAtEveryCaret,
  softBreakAtEveryCaret,
} from "../../../src/plugins/smartLists/multi-enter";
import { renumberOnEdit } from "../../../src/plugins/smartLists/renumber";

/**
 * `text` with `|` carets and `«…»` selections after `command`; the first one
 * is the main one, and `¦` is a table's pipe.
 */
function apply(text: string, command = enterAtEveryCaret): string {
  const ranges: { anchor: number; head: number }[] = [];
  let doc = "";
  for (const part of text.split(/([«»|])/u)) {
    if (part === "«" || part === "|") {
      ranges.push({ anchor: doc.length, head: doc.length });
    } else if (part === "»") {
      ranges.at(-1)!.head = doc.length;
    } else {
      doc += part.replaceAll("¦", "|");
    }
  }
  let state = EditorState.create({
    doc,
    selection: EditorSelection.create(
      ranges.map((r) => EditorSelection.range(r.anchor, r.head)),
    ),
    extensions: [
      markdownLanguageSupport(),
      indentUnit.of("\t"),
      EditorState.tabSize.of(4),
      EditorState.allowMultipleSelections.of(true),
      renumberOnEdit,
    ],
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  state = state.update({}).state;
  let changes = 0;
  const handled = command({
    state,
    dispatch: (tr) => {
      changes++;
      state = tr.state;
    },
  });
  assert.equal(handled, true, `not handled: ${JSON.stringify(text)}`);
  assert.equal(changes, 1, "one change, so one undo step");
  let result = state.doc.toString();
  for (const range of [...state.selection.ranges].reverse()) {
    const marks = range.empty ? ["|", ""] : ["«", "»"];
    result =
      result.slice(0, range.from) +
      marks[0] +
      result.slice(range.from, range.to) +
      marks[1] +
      result.slice(range.to);
  }
  return result;
}

function check(cases: readonly (readonly [string, string])[]): void {
  for (const [before, after] of cases) {
    assert.equal(apply(before), after, JSON.stringify(before));
  }
}

test("Enter with several carets continues the list, task or quote at each", () => {
  check([
    ["- a|\n- b|", "- a\n- |\n- b\n- |"],
    ["- [ ] a|\n- [x] b|", "- [ ] a\n- [ ] |\n- [x] b\n- [ ] |"],
    ["- a|\n* b|\n+ c|", "- a\n- |\n* b\n* |\n+ c\n+ |"],
    ["- ab| cd\n- ef| gh", "- ab\n- |cd\n- ef\n- |gh"],
    ["- |ab\n- |cd", "- \n- |ab\n- \n- |cd"],
    ["- ab| |cd", "- ab\n- |\n- |cd"],
    ["- a\n\t- b|\n\t- c|", "- a\n\t- b\n\t- |\n\t- c\n\t- |"],
    ["- a|\n\t- child\n- b|", "- a\n- |\n\t- child\n- b\n- |"],
    ["- 甲😀|\n- 乙|", "- 甲😀\n- |\n- 乙\n- |"],
    // The carried text has its own marker.
    ["- a|- y\n- z|", "- a\n|- y\n- z\n- |"],
    ["- p\n\t- a|- y\n- z|", "- p\n\t- a\n\t|- y\n- z\n- |"],
    ["> a|\n> b|", "> a\n> |\n> b\n> |"],
    [">a|\n>b|", ">a\n>|\n>b\n>|"],
    ["> [!note] t|\n> b|", "> [!note] t\n> |\n> b\n> |"],
    ["> - a|\n> - b|", "> - a\n> - |\n> - b\n> - |"],
    // Off a list item, the carried text keeps its spaces.
    ["> ab| cd\n> ef|", "> ab\n> | cd\n> ef\n> |"],
    ["- a|\n\n  para|", "- a\n- |\n\n  para\n  |"],
  ]);
});

test("Ordered lists count on, once, whatever each caret's own number", () => {
  check([
    ["1. a|\n2. b|", "1. a\n2. |\n3. b\n4. |"],
    ["1. a|\n2. b|\n3. c", "1. a\n2. |\n3. b\n4. |\n5. c"],
    ["1. a|\n2. b\n3. c|", "1. a\n2. |\n3. b\n4. c\n5. |"],
    ["1. a|b|c\n2. d", "1. a\n2. |b\n3. |c\n4. d"],
    ["5. a|\n6. b|", "5. a\n6. |\n7. b\n8. |"],
    ["9. a|\n10. b|", "9. a\n10. |\n11. b\n12. |"],
    ["1) a|\n2) b|", "1) a\n2) |\n3) b\n4) |"],
    ["1. a|\n\t1. x|\n2. b", "1. a\n2. |\n\t1. x\n\t2. |\n3. b"],
  ]);
});

test("A continuation line starts an item like the one it continues", () => {
  check([
    ["- a\n  cont|\n- b|", "- a\n  cont\n- |\n- b\n- |"],
    ["- a\n  |\n- x|", "- a\n|\n- x\n- |"],
    ["- p\n\t- a\n\t  |\n- x|", "- p\n\t- a\n|\n- x\n- |"],
    // Past a sub-item, to the item whose text starts in this column.
    ["- a\n\t- b\n  cont|\n- x|", "- a\n\t- b\n  cont\n- |\n- x\n- |"],
    ["> - a\n>   cont|\n> - x|", "> - a\n>   cont\n> - |\n> - x\n> - |"],
    // A quote under a list item is not that item's text.
    ["- x\n> a|\n- y|", "- x\n> a\n> |\n- y\n- |"],
  ]);
});

test("An empty item or prefixed line gets no new one", () => {
  check([
    ["- a|\n- |", "- a\n- |\n|"],
    ["- |\n- b|", "|\n- b\n- |"],
    ["- |\n- |", "|\n|"],
    ["1. |\n\n- [ ] |", "|\n\n|"],
    ["- a\n\t- |\n\t- c|", "- a\n- |\n\t- c\n\t- |"],
    ["  - |\n\n    - |", "- |\n\n- |"],
    ["- p\n      - |\n\n> - |", "- p\n  - |\n\n> |"],
    ["> \t- |\n\n> 1. |", "> - |\n\n> |"],
    [">   - |\n\n> > - |", "> - |\n\n> > |"],
    ["\t|\n\n    |\n\n        |", "|\n\n|\n\n    |"],
    ["- |  |\n- b|", "|\n- b\n- |"],
  ]);
});

test("An empty quote line leaves its quote level", () => {
  check([
    ["> a\n> |\n\n- x|", "> a\n\n|\n\n- x\n- |"],
    ["> |\n\n- x|", "\n|\n\n- x\n- |"],
    ["> x\n> > |\n\n- y|", "> x\n> \n> |\n\n- y\n- |"],
    // Over an identical line, both lose the level and none is added.
    ["> a\n> \n> |\n\n- y|", "> a\n\n|\n\n- y\n- |"],
    ["> > \n> > |\n\n- y|", "> \n> |\n\n- y\n- |"],
  ]);
});

test("One ineligible caret makes every caret a plain line break", () => {
  check([
    ["- a|\n\npara|", "- a\n|\n\npara\n|"],
    ["- «a»\n- b|", "- \n|\n- b\n|"],
    ["|- a\n- b|", "\n|- a\n- b\n|"],
    ["# h|\n- b|", "# h\n|\n- b\n|"],
    ["- - -|\n- b|", "- - -\n|\n- b\n|"],
    // It keeps the indentation and empties a line of only white space.
    ["x\n    |\nz|", "x\n\n\t|\nz\n|"],
    ["(|)\n\ty|", "(\n|\n)\n\ty\n\t|"],
  ]);
});

test("In code, math or a table no item starts", () => {
  check([
    ["```\n- a|\n```\n- b|", "```\n- a\n  |\n```\n- b\n  |"],
    [
      "> $$\n> - a|\n> $$\n\n> - b|",
      "> $$\n> - a\n>   |\n> $$\n\n> - b\n>   |",
    ],
    // One caret not eligible: bare line breaks.
    ["```\nx|\n```\n  - b|", "```\nx\n|\n```\n  - b\n|"],
  ]);
});

test("With the main caret in a table no item starts", () => {
  assert.equal(
    apply("- a\n\n  ¦ h ¦\n  ¦ - ¦\n  ¦ x| ¦\n\n- b|"),
    "- a\n\n  | h |\n  | - |\n  | x\n  | |\n\n- b\n  |",
  );
});

test("Carets close together each keep to their own part of the line", () => {
  check([
    // The first stops where the second begins.
    ["- ab| | cd", "- ab\n- |\n- |cd"],
    // An empty item is left once, however many carets are in it.
    ["- p\n\t- |  |", "- p\n-   |"],
    // Two empty quote lines: neither takes the other's line with it.
    ["> a\n> |\n> |\n\n- y|", "> a\n\n|\n\n|\n\n- y\n- |"],
  ]);
});

test("Shift+Enter with several carets lines up with the text, or breaks bare", () => {
  assert.equal(
    apply("- a|\n1. b|", softBreakAtEveryCaret),
    "- a\n  |\n1. b\n   |",
  );
  assert.equal(
    apply("- a|\n\n\tpara|x", softBreakAtEveryCaret),
    "- a\n  |\n\n\tpara\n\t|x",
  );
  assert.equal(
    apply("- a|\n\npara|", softBreakAtEveryCaret),
    "- a\n|\n\npara\n|",
  );
});

test("A lone caret, or a read-only note, is left to the other Enter commands", () => {
  const dispatch = () => assert.fail("nothing to change");
  const one = EditorState.create({ doc: "- a" });
  const readOnly = EditorState.create({
    doc: "- a\n- b",
    selection: EditorSelection.create([
      EditorSelection.cursor(3),
      EditorSelection.cursor(7),
    ]),
    extensions: [
      EditorState.allowMultipleSelections.of(true),
      EditorState.readOnly.of(true),
    ],
  });
  for (const state of [one, readOnly]) {
    assert.equal(enterAtEveryCaret({ state, dispatch }), false);
    assert.equal(softBreakAtEveryCaret({ state, dispatch }), false);
  }
});
