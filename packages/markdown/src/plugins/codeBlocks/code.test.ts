import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { markdown } from "@codemirror/lang-markdown";
import { documentRanges } from "./block-colors";
import { fenceCodeAt, fenceInfo, fenceRevealed } from "./fence-flair";
import test from "node:test";
import assert from "node:assert/strict";
import { codeOffset } from "./code-selection";
test("highlighted clicks map indentation and UTF-16 back to fenced and indented source", () => {
  assert.equal(
    codeOffset({
      source: "```js\n  🧠 x\n```",
      text: "🧠 x",
      row: 0,
      column: 3,
      fenced: true,
    }),
    11,
  );
  assert.equal(
    codeOffset({
      source: "    hello\n    world",
      text: "hello\nworld",
      row: 1,
      column: 2,
      fenced: false,
    }),
    16,
  );
  assert.equal(
    codeOffset({
      source: "```\none\n```",
      text: "wrong",
      row: 0,
      column: 1,
      fenced: true,
    }),
    undefined,
  );
  assert.equal(
    codeOffset({
      source: "```\none\n```",
      text: "one",
      row: 5,
      column: 0,
      fenced: true,
    }),
    undefined,
  );
});

test("a fence shows its source exactly when Live Preview reveals it, final characters included", () => {
  const doc = "```js\nx\n```\nafter";
  for (const [position, expected] of [
    [0, true],
    [6, true],
    [11, true],
    [12, false],
  ] as const) {
    const state = EditorState.create({ doc, selection: { anchor: position } });
    assert.equal(fenceRevealed(state, { from: 0, to: 11 }), expected);
  }
});

test("fence info reads the language word and the code, with or without a language", () => {
  const info = (doc: string) => {
    const state = EditorState.create({ doc, extensions: [markdown()] });
    let found: ReturnType<typeof fenceInfo> | undefined;
    // The first parse stops on a time budget, which a loaded machine can use
    // up before the fence.
    ensureSyntaxTree(state, state.doc.length, 10_000)!.iterate({
      enter: (node) => {
        if (node.name === "FencedCode") {
          found = fenceInfo(state, node);
        }
      },
    });
    return found;
  };
  assert.deepEqual(info("```python title\nprint(1)\n```"), {
    language: "python",
    code: "print(1)",
  });
  assert.deepEqual(info("~~~\nplain\n~~~"), {
    language: undefined,
    code: "plain",
  });
  assert.deepEqual(info("```ts\n```"), { language: "ts", code: "" });
  // In a list item or quote the parser gives one piece of code per line.
  for (const doc of [
    "- item\n\n  ```js\n  a();\n\n  b();\n  ```",
    "> ```js\n> a();\n>\n> b();\n> ```",
    "> - ```js\n>   a();\n>\n>   b();\n>   ```",
  ]) {
    assert.deepEqual(info(doc), { language: "js", code: "a();\n\nb();" }, doc);
  }
});

test("Copy takes the code from the note at the opening line of its fence", () => {
  const state = EditorState.create({
    doc: "> - ```js\n>   a();\n>   b();\n>   ```\n\n```\nplain\n```",
    extensions: [markdown()],
  });
  assert.equal(fenceCodeAt(state, state.doc.line(1).to), "a();\nb();");
  assert.equal(fenceCodeAt(state, state.doc.line(6).to), "plain");
});

test("tokens of a quoted fence skip each line's markup", () => {
  // "> a /*\n> b */": the code is "a /*\nb */" in two pieces.
  const segments = [
    { from: 2, to: 7 },
    { from: 9, to: 13 },
  ];
  assert.deepEqual(
    documentRanges(segments, [
      { from: 0, to: 1, classes: "name" },
      { from: 2, to: 9, classes: "comment" },
    ]),
    [
      { from: 2, to: 3, classes: "name" },
      { from: 4, to: 7, classes: "comment" },
      { from: 9, to: 13, classes: "comment" },
    ],
  );
});
