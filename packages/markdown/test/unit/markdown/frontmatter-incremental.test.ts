import assert from "node:assert/strict";
import test from "node:test";
import { history, undo } from "@codemirror/commands";
import { EditorState, type ChangeSpec } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { TreeFragment, type Tree } from "@lezer/common";
import {
  markdownLanguageSupport,
  markdownParser,
} from "../../../src/markdown/dialect";
import { note } from "../../support/perf-note";

const NOW = 1e9;

function shape(tree: Tree): string {
  const nodes: string[] = [];
  tree.iterate({
    enter: (node) => void nodes.push(`${node.name}${node.from}-${node.to}`),
  });
  return nodes.join(" ");
}

/** The editor's incremental tree of `state`, finished. */
function finished(state: EditorState): Tree {
  return ensureSyntaxTree(state, state.doc.length, NOW)!;
}

/** Asserts that CodeMirror's finished tree is what a fresh parse finds. */
function assertFresh(state: EditorState, label: string): Tree {
  const tree = finished(state);
  const fresh = markdownParser.parse(state.doc.toString());
  assert.equal(shape(tree), shape(fresh), label);
  return tree;
}

function editor(doc: string): EditorState {
  return EditorState.create({ doc, extensions: [markdownLanguageSupport()] });
}

const firstBlock = (tree: Tree) => tree.topNode.firstChild?.name;

/** The inverse of a change to `state`, to undo it. */
function undone(state: EditorState, changes: ChangeSpec): ChangeSpec {
  return state.changes(changes).invert(state.doc);
}

test("deleting at the end of the note can make its last line a closing fence", () => {
  const doc = `---\n\n${"paragraph\n\n".repeat(30)}---x`;
  const state = editor(doc);
  finished(state);
  const edited = state.update({
    changes: { from: doc.length - 1, to: doc.length },
  }).state;
  assert.equal(
    firstBlock(assertFresh(edited, "delete the last x")),
    "Frontmatter",
  );
});

/** A long closed header: blank lines let a partial parse stop inside it. */
function longHeader(): string {
  const rows: string[] = [];
  for (let index = 0; index < 800; index++) {
    rows.push(`key${index}: value`);
    if (index % 3 === 2) {
      rows.push("");
    }
  }
  return `---\n${rows.join("\n")}\n`;
}

/** Runs the undo command on `state`, as the editor does. */
function undoOn(state: EditorState): EditorState {
  let result = state;
  undo({ state, dispatch: (transaction) => (result = transaction.state) });
  return result;
}

test("an edit undone before the background parse finishes leaves the tree of the text", () => {
  const header = longHeader();
  const doc = `${header}---\n\nbody\n`;
  assert.ok(header.length > 10_000 && header.length < 12_000);
  const start = EditorState.create({
    doc,
    extensions: [markdownLanguageSupport(), history()],
  });
  // The closing line is spoilt, and the edit is taken back at once, with the
  // first parse still short of the closing line.
  const spoilt = start.update({
    changes: { from: header.length + 3, insert: "x" },
    userEvent: "input.type",
  }).state;
  const undone = undoOn(spoilt);
  assert.equal(undone.doc.toString(), doc);
  assert.equal(firstBlock(assertFresh(undone, "undone")), "Frontmatter");
});

test("a closing line added below one that was spoilt is found before the parse finishes", () => {
  const header = longHeader();
  const doc = `${header}---\n\nbody\n`;
  let state = editor(doc);
  state = state.update({
    changes: { from: header.length + 3, insert: "x" },
  }).state;
  state = state.update({
    changes: { from: header.length + 4, insert: "\n...\n" },
  }).state;
  assert.equal(firstBlock(assertFresh(state, "added")), "Frontmatter");
});

test("a closing fence made by two edits that meet at the first parse's boundary is found", () => {
  // The first parse of a note stops at about 3,000 characters. `...` follows
  // an `X` that the edits take out, across that boundary: the old text after
  // the edit and the partial tree before it meet there with the same offset.
  const filler = "p".repeat(2989);
  const doc = `---\n${filler}\n\n# blahX...\n\nmore text\n\n${"tail\n\n".repeat(200)}`;
  const at = doc.indexOf("X...");
  assert.ok(at > 2990 && at < 3010, String(at));
  let state = editor(doc);
  state = state.update({ changes: { from: at, insert: "\n" } }).state;
  state = state.update({ changes: { from: at + 1, to: at + 2 } }).state;
  assert.ok(state.doc.toString().includes("\n...\n"));
  assert.equal(firstBlock(assertFresh(state, "two edits")), "Frontmatter");
});

test("the blocks below the header are reused after an edit, whether it closes or not", () => {
  const blocksOf = (tree: Tree) => {
    const nodes = [];
    for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
      nodes.push(node);
    }
    return nodes;
  };
  for (const header of ["---\nkey: value\n---\n\n", "---\n\n"]) {
    let state = editor(`${header}${note(80)}`);
    const before = blocksOf(finished(state));
    state = state.update({
      changes: { from: state.doc.length - 3, insert: "x" },
    }).state;
    const after = blocksOf(assertFresh(state, header));
    // Every block between the header and the edited one is the old tree's.
    const between = before.slice(1, -2);
    assert.ok(between.length > 70);
    for (const [index, block] of between.entries()) {
      assert.ok(block.tree, `${header} ${block.name} ${index}`);
      assert.equal(block.tree, after[index + 1]!.tree, `${index}`);
    }
  }
});

test("deleting the text above a header makes the header the first block", () => {
  // The old tree's first block is another header; the fragment that starts the
  // note now starts with a rule that was further down.
  const first = "---\na: 1\n---\n\n";
  const second = "---\nx: 1\n---\n\nmore text\n";
  const doc = `${first}${"word ".repeat(60)}\n\n${second}${"tail\n\n".repeat(40)}`;
  let state = editor(doc);
  finished(state);
  state = state.update({
    changes: { from: 0, to: doc.indexOf(second) },
  }).state;
  assert.ok(state.doc.toString().startsWith(second));
  assert.equal(firstBlock(assertFresh(state, "deleted")), "Frontmatter");
});

test("an older fragment that starts with a header cannot make a newer one's rule the first block", () => {
  // After an undo CodeMirror holds both: the newer fragment, from the text
  // with the closing line spoilt, starts with a rule; the older with the
  // header the undo restored. Lezer reuses the first in the list.
  const { parser } = markdownLanguageSupport().language;
  const closed = `---\n${"key: value\n".repeat(30)}---\n\n${note(20)}`;
  const spoilt = closed.replace("---\n\n", "---x\n\n");
  const newer = parser.parse(spoilt);
  const older = parser.parse(closed);
  assert.equal(newer.topNode.firstChild!.name, "HorizontalRule");
  assert.equal(older.topNode.firstChild!.name, "Frontmatter");
  // The newer fragment covers the text before the spoilt closing line only.
  const fragments = [
    new TreeFragment(0, 100, newer, 0, false, false),
    new TreeFragment(0, closed.length - 100, older, 0, false, false),
  ];
  const tree = parser.parse(closed, fragments);
  assert.equal(tree.topNode.firstChild!.name, "Frontmatter");
  assert.equal(shape(tree), shape(markdownParser.parse(closed)));
});

test("an edit below a closed header reuses the header, and one below an unclosed opener does not reuse its rule", () => {
  const first = (header: string) => {
    let state = editor(`${header}${note(60)}`);
    const before = finished(state).topNode.firstChild!;
    state = state.update({
      changes: { from: state.doc.length - 3, insert: "x" },
    }).state;
    return [before.tree, finished(state).topNode.firstChild!.tree] as const;
  };
  const [closedBefore, closedAfter] = first("---\nkey: value\n---\n\n");
  assert.ok(closedBefore);
  assert.equal(closedAfter, closedBefore);
  const [openBefore, openAfter] = first("---\n\n");
  assert.ok(openBefore);
  assert.notEqual(openAfter, openBefore);
});

/** A small deterministic generator, so a failure repeats. */
function random(seed: number): (below: number) => number {
  return (below) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * below);
  };
}

const LINES = [
  "text of a paragraph that goes on a little",
  "",
  "",
  "# A heading",
  "- an item",
  "> quoted",
  "key: value",
  "--",
  "..",
  "---x",
  "-- ",
  "  ---",
  "```",
  "paragraph paragraph paragraph paragraph paragraph paragraph",
];
const CLOSERS = ["---", "...", "--- ", "---\t", "---\u00A0"];
const PIECES = [
  "-",
  ".",
  " ",
  "\n",
  "x",
  "---",
  "\n---\n",
  "...",
  "\n\n- a\n- b\n",
  "\u00A0",
];

/** A note of about 4,000 to 9,000 characters, opening with a closed header or an unclosed opener. */
function randomNote(next: (below: number) => number): string {
  const lines = [next(5) === 0 ? "﻿---" : "---"];
  const header = next(3) === 0 ? 0 : 1 + next(next(2) ? 12 : 300);
  for (let index = 0; index < header; index++) {
    lines.push(next(8) === 0 ? "" : `key${index}: value ${index}`);
  }
  if (next(3) > 0) {
    lines.push(CLOSERS[next(CLOSERS.length)]!);
  }
  for (let index = 0; index < 90 + next(120); index++) {
    lines.push(LINES[next(LINES.length)]!);
  }
  return lines.join("\n");
}

test("CodeMirror's incremental tree is a fresh parse's, over random edits, undos and partial parses", () => {
  const next = random(20261207);
  for (let note = 0; note < 50; note++) {
    let state = editor(randomNote(next));
    const history: ChangeSpec[] = [];
    for (let step = 0; step < 40; step++) {
      const length = state.doc.length;
      const at = (position: number) => Math.max(0, Math.min(position, length));
      let changes: ChangeSpec;
      const kind = next(6);
      if (kind === 0 && history.length) {
        changes = history.pop()!;
      } else if (kind === 1) {
        changes = { from: at(length - 1 - next(2)), to: length };
      } else if (kind === 2) {
        const insert = PIECES[next(PIECES.length)]!.repeat(1 + next(3));
        changes = { from: at(next(length + 1)), insert };
      } else if (kind === 3) {
        const from = at(next(length));
        changes = { from, to: at(from + 1 + next(6)) };
      } else {
        // Around the first parse's 3,000 characters.
        const from = at(2950 + next(100));
        changes = next(2)
          ? { from, insert: PIECES[next(PIECES.length)]! }
          : { from, to: at(from + 1 + next(3)) };
      }
      const before = state;
      state = state.update({ changes }).state;
      if (kind !== 0) {
        history.push(undone(before, changes));
      }
      // Often leave the parse unfinished, so edits meet partial trees.
      const roll = next(4);
      if (roll === 0) {
        assertFresh(state, `note ${note} step ${step}`);
      } else if (roll === 1) {
        ensureSyntaxTree(state, next(state.doc.length + 1), NOW);
      }
    }
    assertFresh(state, `note ${note} at the end`);
  }
});
