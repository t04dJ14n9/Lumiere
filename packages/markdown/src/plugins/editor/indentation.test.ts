import test from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { codeFolding, foldEffect, indentUnit } from "@codemirror/language";
import { markdownLanguageSupport } from "../../markdown/dialect";
import { smartListsOn } from "../../markdown/smart-lists";
import {
  indentTab,
  outdentTab,
  indentationTabKey,
  indentationBracketKey,
} from "./indentation";

type Command = typeof indentTab;

/** Runs `command` with the caret at `|` (or selection `«...»`). */
function apply(text: string, command: Command, unit = "\t"): string {
  const anchor = text.indexOf("«") >= 0 ? text.indexOf("«") : text.indexOf("|");
  const plain = text.replace(/[«»|]/g, "");
  const head = text.indexOf("»") >= 0 ? text.indexOf("»") - 1 : anchor;
  let state = EditorState.create({
    doc: plain,
    selection: { anchor, head },
    extensions: [
      indentUnit.of(unit),
      EditorState.tabSize.of(4),
      smartListsOn.of(true),
    ],
  });
  assert.ok(
    command({
      state,
      dispatch: (tr) => {
        state = tr.state;
      },
    }),
  );
  if (!state.selection.main.empty) {
    return state.doc.toString();
  }
  const at = state.selection.main.head;
  return state.sliceDoc(0, at) + "|" + state.sliceDoc(at);
}

test("Tab indents a list item with its children, wherever the caret is", () => {
  assert.equal(
    apply("- one\n- tw|o\n  - child\n- three", indentTab, "  "),
    "- one\n  - tw|o\n    - child\n- three",
  );
  assert.equal(apply("- one\n- |", indentTab), "- one\n\t- |");
  // A numbered item that starts a new level counts from 1, as in Obsidian.
  assert.equal(apply("1. one\n2. two|", indentTab), "1. one\n\t1. two|");
  assert.equal(
    apply("- [ ] a\n- [ ] task|", indentTab, "  "),
    "- [ ] a\n  - [ ] task|",
  );
});

test("Tab leaves an item with no sibling above it, as in Obsidian", () => {
  for (const text of [
    "- a|\n- b",
    "text\n\n- a|",
    "- a\n\t- b|",
    "- a\n\t- b\n\t\t- c|",
    "10. 甲\n    - 乙|",
    "- a\n# Heading\n- b|",
    "- a\n\ntext\n\n- b|",
    "```\n- a\n```\n- b|",
    "> - a|\n> - b",
    "> - a\n> \t- b|",
    // Indented far enough to be code, not an item.
    "\t- a\n- b|",
    "  > - a\n- b|",
    "- a\n> - b|",
    "- «a»\n- b",
    "«- a\n- b»",
  ]) {
    assert.equal(apply(text, indentTab), text.replace(/[«»]/g, ""), text);
  }
});

test("Tab indents an item under an earlier sibling", () => {
  for (const [before, after] of [
    ["- a\n\n- b|", "- a\n\n\t- b|"],
    // The sibling above may be indented further than the item.
    ["  - a\n- b|", "  - a\n\t- b|"],
    ["- a\n    - deep\n  - b|", "- a\n    - deep\n\t  - b|"],
    ["text\n\n  - a\n- b|", "text\n\n  - a\n\t- b|"],
    ["- a\n\t- x\n\n\t  more\n- b|", "- a\n\t- x\n\n\t  more\n\t- b|"],
    ["- a\nlazy\n- b|", "- a\nlazy\n\t- b|"],
    ["- a\n - b|", "- a\n\t - b|"],
    ["> - a\n> - b|", "> - a\n> \t- b|"],
    ["- a\n\t- b\n\t- c|", "- a\n\t- b\n\t\t- c|"],
  ] as const) {
    assert.equal(apply(before, indentTab), after, before);
  }
});

test("Shift+Tab outdents a list item with its children", () => {
  assert.equal(
    apply("- one\n\t- tw|o\n\t\t- child", outdentTab),
    "- one\n- tw|o\n\t- child",
  );
  assert.equal(apply("- top|", outdentTab), "- top|");
});

test("Tab elsewhere indents the line, wherever the caret is, as in Obsidian", () => {
  assert.equal(apply("some| text", indentTab), "\tsome| text");
  assert.equal(apply("some| text", indentTab, "    "), "    some| text");
  assert.equal(apply("# he|ading", indentTab), "# he|ading");
  assert.equal(apply("«a\nb»", indentTab), "\ta\n\tb");
  assert.equal(apply("\tpla|in", outdentTab), "pla|in");
});

test("Tab indents a list under blockquote after the > (BH-057)", () => {
  assert.equal(
    apply("> - a\n> - |alpha", indentTab, "  "),
    "> - a\n>   - |alpha",
  );
  assert.equal(
    apply("> - a\n> - [ ] |task", indentTab, "  "),
    "> - a\n>   - [ ] |task",
  );
  assert.equal(
    apply("> 1. a\n> 2. |one", indentTab, "  "),
    "> 1. a\n>   1. |one",
  );
  // Children deepen with the parent.
  assert.equal(
    apply("> - a\n> - |parent\n>   - child", indentTab, "  "),
    "> - a\n>   - |parent\n>     - child",
  );
  // Already nested: one more unit under its sibling.
  assert.equal(
    apply(">   - a\n>   - |child", indentTab, "  "),
    ">   - a\n>     - |child",
  );
});

test("Shift+Tab outdents a list under blockquote after the > (BH-057)", () => {
  assert.equal(apply(">   - |child", outdentTab, "  "), "> - |child");
  assert.equal(apply(">     - |deep", outdentTab, "  "), ">   - |deep");
  // Top-level under quote: nothing to outdent (keep focus).
  assert.equal(apply("> - |top", outdentTab, "  "), "> - |top");
  assert.equal(
    apply(">   - |parent\n>     - child", outdentTab, "  "),
    "> - |parent\n>   - child",
  );
});

test("Tab nests a plain blockquote instead of tab-before-> (BH-058)", () => {
  assert.equal(apply("> |quoted", indentTab, "  "), "> > |quoted");
  assert.equal(apply("> > |nested", indentTab, "  "), "> > > |nested");
  assert.equal(apply("> quoted| text", indentTab, "  "), "> > quoted| text");
  // A callout's title nests like any quote line, as in Obsidian.
  assert.equal(
    apply("> [!note] |Title", indentTab, "  "),
    "> > [!note] |Title",
  );
  assert.equal(apply("> [!笔记] |标题", indentTab, "  "), "> > [!笔记] |标题");
  // Quote-list still nests indent after > (BH-057), not another >.
  assert.equal(
    apply("> - a\n> - |item", indentTab, "  "),
    "> - a\n>   - |item",
  );
});

test("Shift+Tab takes one level off a nested quote, and leaves a single one", () => {
  assert.equal(apply("> > |nested", outdentTab, "  "), "> |nested");
  assert.equal(apply("> |top", outdentTab, "  "), "> |top");
  assert.equal(apply("> > > |deep", outdentTab, "  "), "> > |deep");
  assert.equal(apply("> [!note] |Title", outdentTab, "  "), "> [!note] |Title");
});

test("Shift+Tab with nothing to outdent still keeps focus in the note", () => {
  assert.equal(apply("pla|in", outdentTab), "pla|in");
});

test("moving a numbered item renumbers the lists it leaves and joins", () => {
  assert.equal(apply("1. a\n2. b|\n3. c", indentTab), "1. a\n\t1. b|\n2. c");
  assert.equal(
    apply("1. a\n\t1. b\n2. c|", indentTab),
    "1. a\n\t1. b\n\t2. c|",
  );
  assert.equal(apply("1. a\n\t1. b|", outdentTab), "1. a\n2. b|");
  assert.equal(apply("1. a\n\t1. b|\n2. c", outdentTab), "1. a\n2. b|\n3. c");
});

/** BH-040: Tab / Shift+Tab map to indent actions before Vim can swallow them. */
test("indentationTabKey maps Tab and Shift+Tab (BH-040)", () => {
  assert.equal(indentationTabKey({ key: "Tab", shiftKey: false }), "indent");
  assert.equal(indentationTabKey({ key: "Tab", shiftKey: true }), "outdent");
  assert.equal(
    indentationTabKey({ key: "Tab", shiftKey: false, ctrlKey: true }),
    undefined,
  );
  assert.equal(
    indentationTabKey({ key: "Tab", shiftKey: false, isComposing: true }),
    undefined,
  );
  assert.equal(indentationTabKey({ key: "Enter", shiftKey: false }), undefined);
});

/** BH-047: Ctrl/Cmd+[ outdent, Ctrl/Cmd+] indent (beats Vim INSERT Esc on [). */
test("indentationBracketKey maps Mod-[ / Mod-] (BH-047)", () => {
  assert.equal(
    indentationBracketKey(
      { key: "]", shiftKey: false, ctrlKey: true, metaKey: false },
      false,
    ),
    "indent",
  );
  assert.equal(
    indentationBracketKey(
      { key: "[", shiftKey: false, ctrlKey: true, metaKey: false },
      false,
    ),
    "outdent",
  );
  assert.equal(
    indentationBracketKey(
      { key: "[", shiftKey: false, ctrlKey: false, metaKey: true },
      true,
    ),
    "outdent",
  );
  assert.equal(
    indentationBracketKey(
      { key: "]", keyCode: 221, shiftKey: false, ctrlKey: true },
      false,
    ),
    "indent",
  );
  assert.equal(
    indentationBracketKey(
      { key: "[", keyCode: 219, shiftKey: false, ctrlKey: true },
      false,
    ),
    "outdent",
  );
  // No modifier → not ours (vim Esc is Ctrl+[ only when we own it via capture).
  assert.equal(
    indentationBracketKey({ key: "[", shiftKey: false }, false),
    undefined,
  );
  assert.equal(
    indentationBracketKey({ key: "[", shiftKey: true, ctrlKey: true }, false),
    undefined,
  );
  // Mac: Ctrl+[ is not Mod (Cmd); leave bare Ctrl for vim Esc on macOS.
  assert.equal(
    indentationBracketKey(
      { key: "[", shiftKey: false, ctrlKey: true, metaKey: false },
      true,
    ),
    undefined,
  );
  // Ctrl+[ often reports key=Escape; physical code still outdents (BH-047).
  assert.equal(
    indentationBracketKey(
      {
        key: "Escape",
        code: "BracketLeft",
        shiftKey: false,
        ctrlKey: true,
        metaKey: false,
      },
      false,
    ),
    "outdent",
  );
  // Remapped Ctrl+[ → Escape (no BracketLeft code) still outdents.
  assert.equal(
    indentationBracketKey(
      {
        key: "Escape",
        code: "Escape",
        keyCode: 27,
        shiftKey: false,
        ctrlKey: true,
        metaKey: false,
      },
      false,
    ),
    "outdent",
  );
  // Bare Escape (no Mod) must not outdent — early Mod gate.
  assert.equal(
    indentationBracketKey(
      {
        key: "Escape",
        code: "Escape",
        keyCode: 27,
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
      },
      false,
    ),
    undefined,
  );
  // Linux Chromium: Ctrl+[ → key=Escape, code=BracketLeft, ctrlKey cleared.
  assert.equal(
    indentationBracketKey(
      {
        key: "Escape",
        code: "BracketLeft",
        keyCode: 27,
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
      },
      false,
    ),
    "outdent",
  );
  assert.equal(
    indentationBracketKey(
      {
        key: "]",
        code: "BracketRight",
        shiftKey: false,
        ctrlKey: true,
        metaKey: false,
      },
      false,
    ),
    "indent",
  );
});

test("Tab on setext title or underline is a no-op (BH-066)", () => {
  // Hard tab indent would turn the title into a CodeBlock in one press.
  assert.equal(apply("Tit|le\n=======", indentTab), "Tit|le\n=======");
  assert.equal(apply("Title|\n-------", indentTab), "Title|\n-------");
  assert.equal(apply("|Title\n=======", indentTab), "|Title\n=======");
  assert.equal(apply("Title\n===|====", indentTab), "Title\n===|====");
  assert.equal(apply("Title\n---|----", indentTab, "  "), "Title\n---|----");
  // Two-space unit: still no-op (would need two Tabs to reach CodeBlock).
  assert.equal(apply("Tit|le\n=======", indentTab, "  "), "Tit|le\n=======");
  // Host GUI fixture (integ BH066Setext.md): title start + underline start.
  const hostGui = "Setext Title\n=======\n\nBody under heading.";
  assert.equal(
    apply("|Setext Title\n=======\n\nBody under heading.", indentTab),
    `|${hostGui}`,
  );
  assert.equal(
    apply("Setext Title\n|=======\n\nBody under heading.", indentTab),
    `Setext Title\n|=======\n\nBody under heading.`,
  );
  assert.equal(
    apply("Setext |Title\n=======\n\nBody under heading.", indentTab),
    "Setext |Title\n=======\n\nBody under heading.",
  );
  // Plain ATX no-ops (BH-087); blank between title-ish and underline still indents.
  assert.equal(apply("# he|ading", indentTab), "# he|ading");
  assert.equal(apply("Tit|le\n\n=======", indentTab), "\tTit|le\n\n=======");
  // Lone underline line without a title above is not setext.
  assert.equal(apply("===|====", indentTab), "\t===|====");
});

test("Tab on footnote definition opener is a no-op (BH-067)", () => {
  assert.equal(apply("[^n]: |body", indentTab), "[^n]: |body");
  assert.equal(apply("[^note1]: def |line", indentTab), "[^note1]: def |line");
  assert.equal(apply("|[^a]: x", indentTab), "|[^a]: x");
  assert.equal(apply("> [^q]: |Quoted", indentTab, "  "), "> [^q]: |Quoted");
  // Continuation under def still indents (not the opener line).
  assert.equal(
    apply("[^n]: body\n\t|cont", indentTab),
    "[^n]: body\n\t\t|cont",
  );
  // Plain still indents.
  assert.equal(apply("pla|in", indentTab), "\tpla|in");
});

test("Tab on quoted setext title or underline is a no-op (BH-068)", () => {
  // nestQuote would turn `> Title` into `> > Title` and break the heading.
  assert.equal(
    apply("> Tit|le\n> =======", indentTab, "  "),
    "> Tit|le\n> =======",
  );
  assert.equal(
    apply("> Title|\n> -------", indentTab, "  "),
    "> Title|\n> -------",
  );
  assert.equal(
    apply("> |Title\n> =======", indentTab, "  "),
    "> |Title\n> =======",
  );
  assert.equal(
    apply("> Title\n> ===|====", indentTab, "  "),
    "> Title\n> ===|====",
  );
  assert.equal(
    apply("> > Tit|le\n> > =====", indentTab, "  "),
    "> > Tit|le\n> > =====",
  );
  // Plain quote still nests; mismatched quote depth is not a setext pair.
  assert.equal(apply("> |quoted", indentTab, "  "), "> > |quoted");
  assert.equal(
    apply("> Tit|le\n======", indentTab, "  "),
    "> > Tit|le\n======",
  );
});

test("Shift+Tab on quoted setext does not unwrap one > (BH-068)", () => {
  assert.equal(
    apply("> Tit|le\n> =======", outdentTab, "  "),
    "> Tit|le\n> =======",
  );
});

test("Tab on link reference definition is a no-op (BH-069)", () => {
  assert.equal(
    apply("[lab]: |https://ex.com", indentTab),
    "[lab]: |https://ex.com",
  );
  assert.equal(
    apply("[lab]: https://ex.com|", indentTab),
    "[lab]: https://ex.com|",
  );
  assert.equal(apply("|[ref]: url", indentTab), "|[ref]: url");
  assert.equal(apply("[x]: <|url>", indentTab, "  "), "[x]: <|url>");
  assert.equal(
    apply("> [lab]: |https://ex.com", indentTab, "  "),
    "> [lab]: |https://ex.com",
  );
  // Footnote defs are handled by BH-067 (no-op), not link-ref.
  assert.equal(apply("[^n]: |body", indentTab), "[^n]: |body");
  // Plain still indents.
  assert.equal(apply("pla|in", indentTab), "\tpla|in");
});

test("Tab on quoted ATX heading is a no-op (BH-070)", () => {
  assert.equal(apply("> # he|ading", indentTab, "  "), "> # he|ading");
  assert.equal(apply("> ## Title|", indentTab, "  "), "> ## Title|");
  assert.equal(apply("> > # |Nested", indentTab, "  "), "> > # |Nested");
  assert.equal(apply("> # |Alpha", indentTab), "> # |Alpha");
  // Plain ATX no-ops (BH-087).
  assert.equal(apply("# he|ading", indentTab), "# he|ading");
  // Plain quote still nests.
  assert.equal(apply("> |quoted", indentTab, "  "), "> > |quoted");
});

test("Tab on plain ATX heading is a no-op (BH-087)", () => {
  assert.equal(apply("# he|ading", indentTab), "# he|ading");
  assert.equal(apply("## Title|", indentTab), "## Title|");
  assert.equal(apply("|### Title", indentTab), "|### Title");
  assert.equal(apply("###### |H6", indentTab), "###### |H6");
  assert.equal(apply("   # |Indented3", indentTab), "   # |Indented3");
  assert.equal(apply("# he|ading", indentTab, "  "), "# he|ading");
  // List-prefixed ATX still indents the list item (BH-057).
  assert.equal(apply("- a\n- # |Title", indentTab, "  "), "- a\n  - # |Title");
  // Plain paragraph still indents.
  assert.equal(apply("some| text", indentTab), "\tsome| text");
  // Setext still no-op (BH-066).
  assert.equal(apply("Tit|le\n=======", indentTab), "Tit|le\n=======");
});

test("Tab on plain thematic break is a no-op (BH-088)", () => {
  assert.equal(apply("---|", indentTab), "---|");
  assert.equal(apply("|***", indentTab), "|***");
  assert.equal(apply("___|", indentTab), "___|");
  assert.equal(apply("- - -|", indentTab), "- - -|");
  assert.equal(apply("* * *|", indentTab), "* * *|");
  assert.equal(apply("   ---|", indentTab), "   ---|");
  assert.equal(apply("---|", indentTab, "  "), "---|");
  // Setext underline still no-op via BH-066 (not HR).
  assert.equal(apply("Title\n---|", indentTab), "Title\n---|");
  // List item still indents (not a thematic break).
  assert.equal(apply("- a\n- |item", indentTab, "  "), "- a\n  - |item");
  // Plain paragraph still indents.
  assert.equal(apply("some| text", indentTab), "\tsome| text");
});

test("Tab on plain fence opener/closer is a no-op (BH-089)", () => {
  assert.equal(apply("```|", indentTab), "```|");
  assert.equal(apply("|```js", indentTab), "|```js");
  assert.equal(apply("```typescript|", indentTab), "```typescript|");
  assert.equal(apply("~~~|", indentTab), "~~~|");
  assert.equal(apply("~~~~|", indentTab), "~~~~|");
  assert.equal(apply("   ```|", indentTab), "   ```|");
  assert.equal(apply("```|", indentTab, "  "), "```|");
  // Closing fence with info-less line.
  assert.equal(apply("```js\ncode\n```|", indentTab), "```js\ncode\n```|");
  // Inline code / paragraph still indents.
  assert.equal(apply("some| text", indentTab), "\tsome| text");
  // List still indents.
  assert.equal(apply("- a\n- |item", indentTab, "  "), "- a\n  - |item");
});

test("Tab on plain display-math $$ fence is a no-op (BH-090)", () => {
  assert.equal(apply("$$|", indentTab), "$$|");
  assert.equal(apply("|$$", indentTab), "|$$");
  assert.equal(apply("   $$|", indentTab), "   $$|");
  assert.equal(apply("$$|", indentTab, "  "), "$$|");
  assert.equal(apply("$$\nx^2\n$$|", indentTab), "$$\nx^2\n$$|");
  // Inline-ish dollar content / paragraph still indents.
  assert.equal(apply("cost is $|5", indentTab), "\tcost is $|5");
  assert.equal(apply("some| text", indentTab), "\tsome| text");
});

test("Tab on quoted fence opener/closer is a no-op (BH-094)", () => {
  assert.equal(apply("> ```|", indentTab, "  "), "> ```|");
  assert.equal(apply("> ```js|", indentTab, "  "), "> ```js|");
  assert.equal(apply("> ~~~|", indentTab, "  "), "> ~~~|");
  assert.equal(apply("> > ```|", indentTab, "  "), "> > ```|");
  assert.equal(apply("> ```|", indentTab), "> ```|");
  // Plain fence also no-op (BH-089 #371).
  assert.equal(apply("```|", indentTab), "```|");
  // Plain quote still nests.
  assert.equal(apply("> |quoted", indentTab, "  "), "> > |quoted");
});

test("Tab on quoted display-math $$ fence is a no-op (BH-095)", () => {
  assert.equal(apply("> $$|", indentTab, "  "), "> $$|");
  assert.equal(apply("> $$ |", indentTab, "  "), "> $$ |");
  assert.equal(apply("> > $$|", indentTab, "  "), "> > $$|");
  assert.equal(apply("> $$|", indentTab), "> $$|");
  // Plain $$ also no-op (BH-090 #372).
  assert.equal(apply("$$|", indentTab), "$$|");
  // Plain quote still nests.
  assert.equal(apply("> |quoted", indentTab, "  "), "> > |quoted");
});

test("Tab on quoted thematic break is a no-op (BH-096)", () => {
  assert.equal(apply("> ---|", indentTab, "  "), "> ---|");
  assert.equal(apply("> ***|", indentTab, "  "), "> ***|");
  assert.equal(apply("> ___|", indentTab, "  "), "> ___|");
  // Spaced marks inside quote otherwise hit list reindent.
  assert.equal(apply("> - - -|", indentTab, "  "), "> - - -|");
  assert.equal(apply("> * * *|", indentTab, "  "), "> * * *|");
  assert.equal(apply("> > ---|", indentTab, "  "), "> > ---|");
  // Plain thematic break also no-op (BH-088 #370).
  assert.equal(apply("---|", indentTab), "---|");
  // Quoted list item still indents.
  assert.equal(
    apply("> - a\n> - |item", indentTab, "  "),
    "> - a\n>   - |item",
  );
  // Plain quote still nests.
  assert.equal(apply("> |quoted", indentTab, "  "), "> > |quoted");
});

test("Tab and Shift+Tab move a loose item whole, blank lines included", () => {
  const moves: [flat: string, nested: string][] = [
    ["- a\n- p|\n\n  - child\n- z", "- a\n  - p|\n  \n    - child\n- z"],
    ["- a\n- p|\n\n  more\n\n- z", "- a\n  - p|\n  \n    more\n\n- z"],
    [
      "- a\n- p|\n\n  ```\n  x\n\n  y\n  ```",
      "- a\n  - p|\n  \n    ```\n    x\n  \n    y\n    ```",
    ],
    ["> - a\n> - p|\n>\n>   - child", "> - a\n>   - p|\n>\n>     - child"],
  ];
  for (const [flat, nested] of moves) {
    assert.equal(apply(flat, indentTab, "  "), nested, flat);
    assert.equal(apply(nested, outdentTab, "  "), flat, nested);
  }
  assert.equal(
    apply("- a\n\t- p|\n\n\t\t- child", outdentTab),
    "- a\n- p|\n\n\t- child",
  );
});

test("Shift+Tab takes a step from each line of the subtree by itself", () => {
  assert.equal(apply("- a\n  - |b\n    - c", outdentTab), "- a\n- |b\n- c");
  for (const unit of ["\t", "    "]) {
    for (const [nested, flat] of [
      ["- a\n  - b|\n\n    c", "- a\n- b|\n\nc"],
      ["1. a\n   - b|\n\n     c", "1. a\n- b|\n\n c"],
      ["> - a\n>   - b|\n>\n>     c", "> - a\n> - b|\n>\n> c"],
    ] as const) {
      assert.equal(apply(nested, outdentTab, unit), flat, nested);
    }
  }
});

test("an item indented by less than a level is beside the one above", () => {
  // A level is a tab or four spaces after the quote marks, as in Obsidian.
  for (const [before, after] of [
    ["- a\n  - b|", "- a\n\t  - b|"],
    ["- z\n- a|\n  - b", "- z\n\t- a|\n  - b"],
    ["1. z\n2. a|\n   - b", "1. z\n\t1. a|\n   - b"],
    ["- z\n- a|\n    - b", "- z\n\t- a|\n\t\t- b"],
    ["> - a\n>   - b|", "> - a\n> \t  - b|"],
  ] as const) {
    assert.equal(apply(before, indentTab), after, before);
  }
  // What only looks like an item, in an item's code block, does not end it.
  assert.equal(
    applyAll("- z\n- a|\n  ```\n- x\n  - y\n  ```", indentTab, {
      parsed: true,
    }),
    "- z\n\t- a|\n\t  ```\n- x\n  - y\n  ```",
  );
});

test("Tab on a quoted line that is no list item goes after the quote marks", () => {
  for (const [before, after, primary] of [
    ["> a|\n> - x\n> - b|", "> \ta|\n> - x\n> \t- b|", 1],
    ["> ```\n> co|de\n> ```", "> ```\n> \tco|de\n> ```", 0],
    ["> ```\n> «a\n> b»\n> ```", "> ```\n> \t«a\n> \tb»\n> ```", 0],
    ["> [!note]\n> ```\n> x|\n> ```", "> [!note]\n> ```\n> \tx|\n> ```", 0],
    // In a code block outside any quote, `>` is code.
    ["```\n> co|de\n```", "```\n\t> co|de\n```", 0],
  ] as const) {
    assert.equal(
      applyAll(before, indentTab, { primary, parsed: true }),
      after,
      before,
    );
  }
});

test("a paragraph short of the item's text after a blank line stays put", () => {
  assert.equal(
    apply("- a\n1. p|\n\n  out", indentTab, "  "),
    "- a\n  1. p|\n\n  out",
  );
});

test("Shift+Tab on a top-level item leaves it and its children where they are", () => {
  assert.equal(
    apply("- a|\n\t- b\n\t\t- c\n- d", outdentTab),
    "- a|\n\t- b\n\t\t- c\n- d",
  );
  assert.equal(
    apply("> - a|\n>   - b\n>     - c", outdentTab, "  "),
    "> - a|\n>   - b\n>     - c",
  );
});

/**
 * The note and selection after `command` on the `|`, `«…»` (head at the end)
 * or `‹…›` (head at the start) selections.
 */
function applyAll(
  text: string,
  command: Command,
  { readOnly = false, primary = 0, smart = true, parsed = false } = {},
): string {
  const ranges: { anchor: number; head: number }[] = [];
  let doc = "";
  for (const part of text.split(/([«»‹›|])/u)) {
    if (part === "«" || part === "‹" || part === "|") {
      ranges.push({ anchor: doc.length, head: doc.length });
    } else if (part === "»") {
      ranges[ranges.length - 1]!.head = doc.length;
    } else if (part === "›") {
      const range = ranges[ranges.length - 1]!;
      range.head = range.anchor;
      range.anchor = doc.length;
    } else {
      doc += part;
    }
  }
  let state = EditorState.create({
    doc,
    selection: EditorSelection.create(
      ranges.map((r) => EditorSelection.range(r.anchor, r.head)),
      primary,
    ),
    extensions: [
      indentUnit.of("\t"),
      EditorState.tabSize.of(4),
      EditorState.allowMultipleSelections.of(true),
      EditorState.readOnly.of(readOnly),
      smartListsOn.of(smart),
      parsed ? markdownLanguageSupport() : [],
    ],
  });
  command({
    state,
    dispatch: (tr) => {
      state = tr.state;
    },
  });
  let result = state.doc.toString();
  for (const range of [...state.selection.ranges].reverse()) {
    const selected = range.head < range.anchor ? ["‹", "›"] : ["«", "»"];
    const marks = range.empty ? ["|", ""] : selected;
    result =
      result.slice(0, range.from) +
      marks[0] +
      result.slice(range.from, range.to) +
      marks[1] +
      result.slice(range.to);
  }
  return result;
}

test("Tab nests every selected quote line, as in Obsidian", () => {
  for (const [before, after] of [
    ["«> a\n> b»", "«> > a\n> > b»"],
    ["> «甲»", "> > «甲»"],
    ["> a|a\n> b\n> c|c", "> > a|a\n> b\n> > c|c"],
    ["«> a\n>\n> - b\n\nplain\n> c»", "«> > a\n> >\n> > - b\n\nplain\n> > c»"],
    ["«> [!note] T\n> body\n»> c", "«> > [!note] T\n> > body\n»> > c"],
    ["«> ```\n> x\n> ```»", "«> > ```\n> > x\n> > ```»"],
    // The cursor's line decides: on plain text the lines indent.
    ["«> a\nplain»", "«> \ta\n\tplain»"],
    // One line keeps the guards a lone caret has.
    ["> [!note] «T»", "> > [!note] «T»"],
    ["> # «T»", "> # «T»"],
  ] as const) {
    assert.equal(applyAll(before, indentTab), after, before);
  }
  assert.equal(
    applyAll("«> a\n> b»", indentTab, { readOnly: true }),
    "«> a\n> b»",
  );
});

test("Shift+Tab takes a level off every selected nested quote line", () => {
  for (const [before, after] of [
    ["«> > a\n> > b»", "«> a\n> b»"],
    ["«> > > a\n> b\n> > c»", "«> > a\n> b\n> c»"],
    ["> > «甲»", "> «甲»"],
    // As in Obsidian, the caret's line decides: at one level nothing moves.
    ["«> > a\n> b»", "«> > a\n> b»"],
    ["> «top»", "> «top»"],
  ] as const) {
    assert.equal(applyAll(before, outdentTab), after, before);
  }
  assert.equal(
    applyAll("«> > a\n> > b»", outdentTab, { readOnly: true }),
    "«> > a\n> > b»",
  );
});

test("Shift+Tab from a one-level quote line outdents the indented lines", () => {
  for (const [before, after] of [
    ["«\t- a\n\t- b\n> quote»", "«- a\n- b\n> quote»"],
    ["«\ttext\n\n> quote»", "«text\n\n> quote»"],
    ["> quote|\n\t- a|", "> quote|\n- a|"],
  ] as const) {
    assert.equal(applyAll(before, outdentTab), after, before);
  }
});

test("Changing quote levels adds ` >` after the last marker, or removes it", () => {
  for (const [command, before, after] of [
    [indentTab, ">a|", "> >a|"],
    [indentTab, ">|b", ">| >b"],
    [indentTab, "|> a", "|> > a"],
    [indentTab, "«>>a\n>  b»", "«>> >a\n> >  b»"],
    // A selection that ends at a line's start takes that line too.
    [indentTab, "«> a\n> b\n»> c", "«> > a\n> > b\n»> > c"],
    [outdentTab, ">> |b", ">|b"],
    [outdentTab, ">  > |b", ">  |b"],
    [outdentTab, "«>>a\n> > > b»", "«>a\n> > b»"],
    [outdentTab, "«> >\n> >  c»", "«> \n>  c»"],
    [outdentTab, "«> > a\n»> > b", "«> a\n»> b"],
  ] as const) {
    assert.equal(applyAll(before, command), after, before);
  }
});

test("Shift+Tab does nothing on a one-level quote line, and takes a level off a nested callout", () => {
  for (const text of [
    "> |b",
    ">|b",
    "> [!note] t|",
    "> [!note] t\n> body|",
    "> - |b",
    "> > - |b",
  ]) {
    assert.equal(applyAll(text, outdentTab), text, text);
  }
  for (const [before, after] of [
    ["> > [!note] |t\n> > body", "> [!note] |t\n> > body"],
    ["> «a\n> > b\n> > > c»", "> «a\n> b\n> > c»"],
    ["> > a‹\n> b\n> > c›", "> a‹\n> b\n> c›"],
    ["> > a«\n> b»", "> > a«\n> b»"],
  ] as const) {
    assert.equal(applyAll(before, outdentTab), after, before);
  }
});

test("Shift+Tab tidies the white space around a quote marker", () => {
  for (const [before, after] of [
    ["  > |b", "> |b"],
    ["\t> |b", "> |b"],
    [">  |b", "> |b"],
    ["> \t|x", "> |x"],
    ["    |x", "|x"],
  ] as const) {
    assert.equal(applyAll(before, outdentTab), after, before);
  }
});

test("The cursor's line decides between quote levels and indentation", () => {
  // A list item in a quote counts as a list, so the other lines indent.
  assert.equal(applyAll("> a|\n- x\n- y|", indentTab), "> > a|\n- x\n- y|");
  assert.equal(applyAll("«> > a\n> > - b»", outdentTab), "«> > a\n> > - b»");
});

test("Shift+Tab moves every selected item out once, with what is nested in it", () => {
  for (const [before, after] of [
    ["- a\n\t- |b\n\t\t- c\n\t- d|", "- a\n- |b\n\t- c\n- d|"],
    ["- a\n\t- b|\n\t\t- c|", "- a\n- b|\n\t- c|"],
    ["- a\n\t- b|\n- c\n\t- d|", "- a\n- b|\n- c\n- d|"],
    ["- a\n\t- b\n\t  con|t", "- a\n\t- b\n  con|t"],
    ["> - a\n> \t- |b", "> - a\n> - |b"],
    ["> - a\n> \t\t- |b", "> - a\n> \t- |b"],
    ["1. a\n\t1. b|\n\t2. c|", "1. a\n2. b|\n3. c|"],
    // Sub-items below a selection move out with their item.
    ["- a\n\t«- b»\n\t\t- c", "- a\n«- b»\n\t- c"],
  ] as const) {
    assert.equal(applyAll(before, outdentTab), after, before);
  }
});

test("Tab moves every caret's item in once, where it has a sibling above", () => {
  for (const [before, after] of [
    ["- a\n- b|\n- c|", "- a\n\t- b|\n\t- c|"],
    ["- a|\n- b|\n- c", "- a|\n\t- b|\n- c"],
    ["- a|\n\t- a1|", "- a|\n\t- a1|"],
    ["- a\n- b|\n\t- b1|\n- c|", "- a\n\t- b|\n\t\t- b1|\n\t- c|"],
    ["1. a\n2. b|\n3. c|", "1. a\n\t1. b|\n\t2. c|"],
    ["1. a\n2. b|\n3. c", "1. a\n\t1. b|\n2. c"],
    ["ab|c", "\tab|c"],
    ["- a\n- b\n  co|nt", "- a\n- b\n\t  co|nt"],
    ["- a\n- b|\nplain|", "- a\n\t- b|\n\tplain|"],
    ["> - a\n> - |b", "> - a\n> \t- |b"],
    // A tab after `> ` would not nest under a numbered item.
    ["> 1. a\n> 2. |b", "> 1. a\n>     1. |b"],
    ["> 1. a\n> - |b", "> 1. a\n>     - |b"],
    // Judged by the item it will nest under, not by one nested deeper.
    ["> 1. a\n>     - x\n> - b|", "> 1. a\n>     - x\n>     - b|"],
    ["> 1. a\n>  > - x\n> - b|", "> 1. a\n>  > - x\n>     - b|"],
    ["> - a\n>     1. x\n> - b|", "> - a\n>     1. x\n> \t- b|"],
    // A tab goes after `> `, as one space keeps it apart from the marker.
    [">- a\n>- b|", ">- a\n> \t- b|"],
    // A caret at the line's start stays behind the inserted tab.
    ["- a\n|- b", "- a\n\t|- b"],
  ] as const) {
    assert.equal(applyAll(before, indentTab), after, before);
  }
});

test("Tab on a selection leaves the sub-items below it where they are", () => {
  for (const [before, after] of [
    ["- a\n«- b»\n\t- b1", "- a\n\t«- b»\n\t- b1"],
    [
      "- a\n- «b»\n  more\n\t- b1\n\t\t- b2",
      "- a\n\t- «b»\n\t  more\n\t- b1\n\t\t- b2",
    ],
    // The first selected item has no sibling above: nothing moves.
    ["«- a\n- b\n- c»", "«- a\n- b\n- c»"],
    ["«text\n- a\n- b»", "«text\n- a\n- b»"],
    ["- x\n«- a\n- b\n»- c", "- x\n\t«- a\n\t- b\n»- c"],
  ] as const) {
    assert.equal(applyAll(before, indentTab), after, before);
  }
});

test("Tab on a selection takes folded sub-items below it along", () => {
  const doc = "- a\n- b\n\t- c";
  let state = EditorState.create({
    doc,
    selection: EditorSelection.range(4, 7),
    extensions: [indentUnit.of("\t"), smartListsOn.of(true), codeFolding()],
  });
  state = state.update({
    effects: foldEffect.of({ from: 7, to: doc.length }),
  }).state;
  indentTab({
    state,
    dispatch: (tr) => {
      state = tr.state;
    },
  });
  assert.equal(state.doc.toString(), "- a\n\t- b\n\t\t- c");
});

test("With Smart lists off, Tab and Shift+Tab move each selected line alone", () => {
  assert.equal(
    applyAll("- a|\n- b|", indentTab, { smart: false }),
    "\t- a|\n\t- b|",
  );
  assert.equal(
    applyAll("- a\n- b|\n\t- c", indentTab, { smart: false }),
    "- a\n\t- b|\n\t- c",
  );
  assert.equal(
    applyAll("- a\n\t- |b\n\t\t- c", outdentTab, { smart: false }),
    "- a\n- |b\n\t\t- c",
  );
});

test("With Smart lists off, Tab and Shift+Tab leave every number as it is", () => {
  for (const [command, before, after] of [
    [indentTab, "1. a\n5. b|\n9. c", "1. a\n\t5. b|\n9. c"],
    [outdentTab, "1. a\n\t1. b|\n2. c", "1. a\n1. b|\n2. c"],
  ] as const) {
    assert.equal(applyAll(before, command, { smart: false }), after, before);
  }
});

test("Tab and Shift+Tab leave a read-only list alone", () => {
  for (const command of [indentTab, outdentTab]) {
    assert.equal(
      applyAll("- a\n\t- b|\n- c|", command, { readOnly: true }),
      "- a\n\t- b|\n- c|",
    );
  }
});

test("Tab on several hundred carets moves every item, in one change", () => {
  const items = Array.from({ length: 400 }, (_, index) => `- ${index}|`);
  const moved = applyAll(`- top\n${items.join("\n")}`, indentTab);
  assert.equal(moved, `- top\n${items.map((item) => `\t${item}`).join("\n")}`);
});
