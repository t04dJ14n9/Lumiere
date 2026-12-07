import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, type ChangeSpec } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { footnoteCarry } from "./carry";
import {
  extractFootnotes,
  footnoteRegistry,
  knownFootnotes,
  type Footnotes,
} from "../../markdown/metadata/footnote-extract";
import { documentTree, isPlainTextEdit } from "../livePreview/api";
import { markdownLanguageSupport } from "../../markdown/dialect";

/** A note as the editor holds it: parsed whole, its footnotes numbered. */
function opened(doc: string): EditorState {
  const state = EditorState.create({
    doc,
    extensions: [markdownLanguageSupport(), documentTree, footnoteCarry],
  });
  ensureSyntaxTree(state, state.doc.length, 1e9);
  footnoteRegistry(state.doc, state.field(documentTree));
  return state;
}

const described = (registry: Footnotes) => ({
  definitions: JSON.parse(JSON.stringify(registry.definitions)) as unknown,
  references: [...registry.references].map(([at, note]) => [
    at,
    note.label,
    note.number,
    note.text,
    note.from,
    note.to,
  ]),
});

/** What the editor's next state knows of its footnotes without extracting. */
function carried(
  state: EditorState,
  changes: ChangeSpec,
): Footnotes | undefined {
  const transaction = state.update({ changes });
  // The carry runs as the new state is made.
  void transaction.state;
  return knownFootnotes(transaction.newDoc);
}

const NOTE = [
  "# Title",
  "",
  "Some prose with a ref[^a] and more.",
  "",
  "Another paragraph, plain.",
  "",
  "- item one",
  "- item two",
  "",
  "[^a]: Definition of a",
  "    continued on a second line",
  "",
  "[^b]: Definition of b",
  "",
  "Last paragraph.",
].join("\n");

test("an Enter or a list mark in prose far from every footnote moves them without extracting", () => {
  const state = opened(NOTE);
  for (const change of [
    { from: NOTE.indexOf("plain."), insert: "\n" },
    { from: NOTE.indexOf("Another"), insert: "- " },
    { from: NOTE.indexOf("Last"), insert: "## " },
    { from: NOTE.indexOf("# Title") + 7, insert: "\n\nIntro" },
  ]) {
    const known = carried(state, change);
    assert.ok(known, JSON.stringify(change));
    const next = state.update({ changes: change }).state;
    assert.deepEqual(
      described(known),
      described(extractFootnotes(next.doc, next.field(documentTree))),
      JSON.stringify(change),
    );
  }
});

test("an edit in the blocks of a footnote, or one that makes or ends a continuation, extracts again", () => {
  const state = opened(NOTE);
  for (const [name, change] of [
    [
      "Enter beside a reference",
      { from: NOTE.indexOf("ref[^a]") + 7, insert: "\n" },
    ],
    ["a new reference", { from: NOTE.indexOf("plain."), insert: "[^b]" }],
    [
      "a definition's own line",
      { from: NOTE.indexOf("Definition of b"), insert: "- " },
    ],
    [
      "a line indented under the definition",
      { from: NOTE.indexOf("\nLast") + 1, insert: "  " },
    ],
    [
      "a continuation's indent taken away",
      { from: NOTE.indexOf("    continued"), to: NOTE.indexOf("continued") },
    ],
  ] as const) {
    const next = state.update({ changes: change }).state;
    const known = knownFootnotes(next.doc);
    if (
      name === "Enter beside a reference" ||
      name === "a new reference" ||
      name === "a definition's own line"
    ) {
      assert.ok(known, name);
    }
    assert.deepEqual(
      described(footnoteRegistry(next.doc, next.field(documentTree))),
      described(extractFootnotes(next.doc, next.field(documentTree))),
      name,
    );
  }
});

test("an indent that makes the next definition a continuation drops its old label", () => {
  const doc = "[^a]: one\n\ntext\n  [^b]: two\n\n[^c]: three";
  const state = opened(doc);
  const change = { from: doc.indexOf("text"), insert: "  " };
  const registry = carried(state, change);
  assert.ok(registry);
  const next = state.update({ changes: change }).state;
  assert.deepEqual(
    described(registry),
    described(extractFootnotes(next.doc, next.field(documentTree))),
  );
  assert.deepEqual(
    registry.definitions.map((note) => note.label),
    ["a", "c"],
  );
});

// Random notes and edits over footnote syntax, continuation lines, fences
// and block marks: wherever the footnotes were carried, they equal a fresh
// extraction.
const LINES = [
  "Plain paragraph text.",
  "Prose with a ref[^a] here.",
  "Refs[^b] and[^c] together.",
  "An inline ^[note body] too.",
  "[^a]: Definition of a",
  "[^b]: Definition of b with more",
  "[^c]: c",
  "    a continued line",
  "  two spaces",
  "\ttabbed",
  "  [^b]: an indented definition",
  "",
  "",
  "```",
  "~~~",
  "# Heading",
  "- item",
  "> quote",
  "1. one",
  "---",
  "Setext\n====",
];
const TYPED = [
  "\n",
  "\n\n",
  " ",
  "  ",
  "    ",
  "\t",
  "x",
  "word ",
  "-",
  "#",
  "> ",
  "- ",
  "```",
  "[^",
  "^[",
  "]:",
  "]",
  "[",
  "a",
  "=",
  "\n- ",
  "\n  ",
];

function random(seed: number) {
  let value = seed;
  return () => (value = (value * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
}

test("over random edits, footnotes carried through any edit equal a fresh extraction", () => {
  let structural = 0;
  let extracted = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const next = random(seed);
    const pick = <T>(items: readonly T[]) =>
      items[Math.floor(next() * items.length)]!;
    let state = opened(
      Array.from({ length: 24 }, () => pick(LINES)).join("\n"),
    );
    for (let step = 0; step < 80; step++) {
      const at = Math.floor(next() * (state.doc.length + 1));
      const remove =
        next() < 0.3 ? Math.min(pick([1, 2, 4]), state.doc.length - at) : 0;
      const insert = remove && next() < 0.5 ? "" : pick(TYPED);
      const transaction = state.update({
        changes: { from: at, to: at + remove, insert },
      });
      state = transaction.state;
      const tree = state.field(documentTree);
      const known = knownFootnotes(state.doc);
      const fresh = extractFootnotes(state.doc, tree);
      if (known) {
        structural += isPlainTextEdit(transaction) ? 0 : 1;
        assert.deepEqual(
          described(known),
          described(fresh),
          `seed ${seed} step ${step}: ${JSON.stringify(state.doc.toString())}`,
        );
      } else {
        extracted++;
      }
      footnoteRegistry(state.doc, tree);
    }
  }
  assert.ok(
    structural > 100,
    `${structural} carried through other than plain edits`,
  );
  assert.ok(extracted > 0, `${extracted} edits extracted again`);
});

test("a changed definition resolves distant references and renumbers inline notes", () => {
  const doc =
    "Missing[^new] then ^[inline] and [^old].\n\n[^old]: first\n\n[^old]: second";
  let state = opened(doc);
  for (const [search, insert] of [
    ["first", "changed"],
    ["old]: second", "new]: second"],
  ] as const) {
    const at = state.doc.toString().indexOf(search);
    state = state.update({
      changes: { from: at, to: at + search.length, insert },
    }).state;
    const registry = knownFootnotes(state.doc);
    assert.ok(registry);
    assert.deepEqual(
      described(registry),
      described(extractFootnotes(state.doc, state.field(documentTree))),
    );
  }
});

test("closing a comment that hid a reference, then defining it, numbers the reference", () => {
  const doc =
    "Intro[^p].\n\n[^p]: Earlier source\n\n%% draft\nEnd of draft % %\n\nClaim[^new].\n\nConclusion.";
  let state = opened(doc);
  const space = doc.indexOf("% %") + 1;
  for (const change of [
    { from: space, to: space + 1 },
    { from: doc.length - 1, insert: "\n\n[^new]: New source" },
  ]) {
    state = state.update({ changes: change }).state;
    assert.deepEqual(
      described(footnoteRegistry(state.doc, state.field(documentTree))),
      described(extractFootnotes(state.doc, state.field(documentTree))),
    );
  }
});
