import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, Text } from "@codemirror/state";
import { markdownParser } from "../../markdown/dialect";
import {
  FRONTMATTER_PROBE_MAX,
  headerParts,
} from "../../markdown/properties/header-parts";
import { frontmatterBodyStart, propertyCaretGuard } from "./caret-guard";

const start = (source: string) =>
  frontmatterBodyStart(Text.of(source.split("\n")));

test("the body starts after the closing fence line", () => {
  assert.equal(start("---\ntitle: T\n---\nBody"), 17);
  assert.equal(start("---\na: 1\n...\nBody"), 13);
  assert.equal(start("---\n---\n\nBody"), 8);
});

test("a block with nothing after it ends at the end of the note", () => {
  assert.equal(start("---\na: 1\n---"), 12);
  assert.equal(start("---\na: 1\n---\n"), 13);
});

test("an unclosed or misplaced block is not properties", () => {
  assert.equal(start("---\na: 1\nBody"), undefined);
  assert.equal(start("\n---\na: 1\n---\n"), undefined);
  assert.equal(start("Body"), undefined);
  assert.equal(start("---"), undefined);
});

test("a line is a closing fence only as the Markdown dialect reads it", () => {
  assert.equal(start("---\na: 1\n--- \t\nBody"), 15);
  assert.equal(start("---\na: 1\n... \nBody"), 14);
  for (const closing of ["---\u00A0", "...\u00A0", "--- x", "----", " ---"]) {
    assert.equal(start(`---\n# Visible\n${closing}\nBody`), undefined, closing);
  }
});

test("Markdown below an opener the dialect leaves as a rule can hold the caret and take typing", () => {
  const doc = "---\n# Visible\n---\u00A0\nbody";
  assert.equal(
    markdownParser.parse(doc).topNode.getChild("Frontmatter"),
    null,
    "the dialect makes no frontmatter here",
  );
  let state = EditorState.create({
    doc,
    extensions: [propertyCaretGuard(() => true)],
  });
  state = state.update({ selection: { anchor: 6 }, userEvent: "select" }).state;
  assert.equal(state.selection.main.head, 6);
  state = state.update({
    changes: { from: 6, insert: "x" },
    userEvent: "input.type",
  }).state;
  assert.equal(state.doc.toString(), "---\n# xVisible\n---\u00A0\nbody");
});

test("a header is a header, to the guard, the parser and headerParts alike, at the end of the 64 KiB they read", () => {
  const MAX = FRONTMATTER_PROBE_MAX;
  const isFrontmatter = (source: string) => {
    const parsed =
      markdownParser.parse(source).topNode.firstChild?.name === "Frontmatter";
    const parts = headerParts(source) !== undefined;
    const guarded = start(source) !== undefined;
    assert.deepEqual([parsed, parts], [guarded, guarded], source.slice(-12));
    return guarded;
  };
  for (const closing of ["---", "--- ", "...", "---\t"]) {
    // The closing line has to end, by its line break or the note's end, in the first 64 KiB.
    for (const end of [MAX - 2, MAX - 1, MAX, MAX + 1]) {
      const head = `---\n${"x".repeat(end - 5 - closing.length)}\n${closing}`;
      assert.equal(head.length, end);
      assert.equal(isFrontmatter(`${head}\nafter`), end < MAX, `break ${end}`);
      assert.equal(isFrontmatter(head), end <= MAX, `note end ${end}`);
    }
  }
});

test("the guard reads no more of an unclosed note than the first 64 KiB", () => {
  const linesRead = (count: number) => {
    const doc = Text.of([
      "---",
      ...Array<string>(count).fill("a line of text"),
    ]);
    let calls = 0;
    const counted = new Proxy(doc, {
      get(target, key) {
        if (key === "line") {
          return (number: number) => (calls++, target.line(number));
        }
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    assert.equal(frontmatterBodyStart(counted), undefined);
    return calls;
  };
  const short = linesRead(10_000);
  assert.equal(linesRead(100_000), short);
  assert.ok(short <= FRONTMATTER_PROBE_MAX / 2, `${short}`);
});
