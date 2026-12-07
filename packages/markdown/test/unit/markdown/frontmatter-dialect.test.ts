import assert from "node:assert/strict";
import test from "node:test";
import { EditorState, type ChangeSpec } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { TreeFragment, type Input, type Tree } from "@lezer/common";
import {
  markdownLanguageSupport,
  markdownParser,
} from "../../../src/markdown/dialect";
import { unfinishedFence } from "../../../src/markdown/dialect/frontmatter";
import { headerParts } from "../../../src/markdown/properties/header-parts";
import { note } from "../../support/perf-note";

/** The top-level blocks of `source` as `Name:from-to`. */
function blocks(source: string): string[] {
  const names: string[] = [];
  for (
    let node = markdownParser.parse(source).topNode.firstChild;
    node;
    node = node.nextSibling
  ) {
    names.push(`${node.name}:${node.from}-${node.to}`);
  }
  return names;
}

test("an opening fence with no closing fence is a rule, and the note's blocks parse", () => {
  assert.deepEqual(blocks("---\n# Visible body"), [
    "HorizontalRule:0-3",
    "ATXHeading1:4-18",
  ]);
  assert.deepEqual(blocks("---\ntitle: a\n\n# Heading\n"), [
    "HorizontalRule:0-3",
    "Paragraph:4-12",
    "ATXHeading1:14-23",
  ]);
  assert.deepEqual(blocks("---"), ["HorizontalRule:0-3"]);
  assert.deepEqual(blocks("---\n"), ["HorizontalRule:0-3"]);
});

test("only a whole `---` or `...` line closes a fence", () => {
  assert.deepEqual(blocks("---\nfoo\n\n--- x\n\n...x\n\n----\n"), [
    "HorizontalRule:0-3",
    "Paragraph:4-7",
    "Paragraph:9-14",
    "Paragraph:16-20",
    "HorizontalRule:22-26",
  ]);
});

test("a closed fence is frontmatter, closed by `---` or by `...`", () => {
  assert.deepEqual(blocks("---\ntitle: a\n---\n\n# H\n"), [
    "Frontmatter:0-16",
    "ATXHeading1:18-21",
  ]);
  assert.deepEqual(blocks("---\ntitle: a\n...\n\n# H\n"), [
    "Frontmatter:0-16",
    "ATXHeading1:18-21",
  ]);
  assert.deepEqual(blocks("---\n---"), ["Frontmatter:0-7"]);
  assert.deepEqual(blocks("---\ntitle: a\n--- \t\n# H"), [
    "Frontmatter:0-18",
    "ATXHeading1:19-22",
  ]);
});

test("a fence after a byte order mark or with CRLF line ends is frontmatter", () => {
  assert.deepEqual(blocks("\uFEFF---\ntitle: a\n---\n# H"), [
    "Frontmatter:0-17",
    "ATXHeading1:18-21",
  ]);
  assert.deepEqual(blocks("---\r\ntitle: a\r\n---\r\n\r\n# H\r\n"), [
    "Frontmatter:0-19",
    "ATXHeading1:22-26",
  ]);
  assert.deepEqual(blocks("---\r\n# Visible body\r\n"), [
    "HorizontalRule:0-4",
    "ATXHeading1:5-20",
  ]);
});

test("an unclosed opener is the same rule after a byte order mark as without one", () => {
  assert.deepEqual(blocks("---\nFirst paragraph"), [
    "HorizontalRule:0-3",
    "Paragraph:4-19",
  ]);
  assert.deepEqual(blocks("\uFEFF---\nFirst paragraph"), [
    "HorizontalRule:0-4",
    "Paragraph:5-20",
  ]);
  assert.deepEqual(blocks("\uFEFF---\r\n# H\r\n"), [
    "HorizontalRule:0-5",
    "ATXHeading1:6-10",
  ]);
  assert.deepEqual(blocks("\uFEFF---"), ["HorizontalRule:0-4"]);
});

test("a closing fence is found wherever it falls among the text the search reads", () => {
  // Around the 4096-character window the search reads at a time, so the
  // closing line starts, ends and straddles it in turn, with any blanks after.
  for (const tail of ["", " ", "\t \t", "\r", " \r"]) {
    for (let length = 4080; length < 4110; length++) {
      const source = `---\n${"x".repeat(length)}\n---${tail}`;
      assert.deepEqual(
        blocks(source),
        [`Frontmatter:0-${source.length}`],
        `${length} ${JSON.stringify(tail)}`,
      );
    }
  }
  for (const separator of ["\r", "\u2028", "\u2029"]) {
    for (let length = 4088; length <= 4098; length++) {
      const source = `---\n${"x".repeat(length)}${separator}---${separator}# H`;
      const body = source.indexOf("# H");
      assert.deepEqual(blocks(source), [
        `Frontmatter:0-${body - 1}`,
        `ATXHeading1:${body}-${source.length}`,
      ]);
    }
  }
  const long = `---\n${"title: a\n".repeat(3000)}...`;
  assert.deepEqual(blocks(long), [`Frontmatter:0-${long.length}`]);
});

test("a line the search is partway through is kept only while it can still be a closing fence, and in no more than three characters", () => {
  assert.equal(unfinishedFence(""), "");
  assert.equal(unfinishedFence("--"), "--");
  assert.equal(unfinishedFence("..."), "...");
  assert.equal(unfinishedFence(`---${" \t".repeat(5000)}`), "---");
  assert.equal(unfinishedFence(`...${" \u00A0".repeat(5000)}\r`), "...");
  for (const line of [
    "x",
    "----",
    "-.",
    "--- x",
    "---\r x",
    "...\u00A0.",
    "\r",
  ]) {
    assert.equal(unfinishedFence(line), undefined, JSON.stringify(line));
  }
});

test("a closing fence right after a line that starts like one is found", () => {
  for (const source of [
    "---\n---x\n---",
    "---\nx\n---x\n---\nmore\n",
    "---\nx\n....\n...\nmore\n",
    "---\n....\n...\n",
    "---\n---x\n....\n---x\n...",
    `---\n${"x".repeat(4090)}\n---x\n---\n`,
  ]) {
    assert.equal(blocks(source)[0]!.startsWith("Frontmatter"), true, source);
  }
  assert.equal(blocks("---\n---x\n....\n")[0], "HorizontalRule:0-3");
});

test("the windowed search finds the closing fence headerParts finds, in random notes with lines around the window edge", () => {
  let seed = 20261207;
  const next = (below: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 8) % below;
  };
  const pieces = [
    "---",
    "...",
    "--- ",
    "---\u00A0",
    "...\t",
    "...\r# Body",
    "# comment\r---",
    "# comment\u2028...\u2029# Body",
    "--",
    "..",
    "-",
    "---x",
    "....",
    "",
    "text",
    "- item",
    "x".repeat(4093),
    "x".repeat(4094),
    "x".repeat(4095),
    "x".repeat(4096),
    "---".padEnd(4093, " "),
    "---".padEnd(4097, " "),
    "...".padEnd(4094, "\u00A0"),
    "-".repeat(4095),
  ];
  for (let note = 0; note < 400; note++) {
    const lines = ["---"];
    for (let count = 1 + next(8); count > 0; count--) {
      lines.push(pieces[next(pieces.length)]!);
    }
    const source = lines.join(next(4) === 0 ? "\r\n" : "\n");
    assert.equal(
      blocks(source)[0]!.startsWith("Frontmatter"),
      headerParts(source) !== undefined,
      `${note}: ${lines.map((line) => line.length).join(" ")}`,
    );
  }
});

/** The windows the parser reads `source` in, and the tree it makes. */
function readsOf(source: string) {
  const reads: number[] = [];
  const input: Input = {
    length: source.length,
    lineChunks: false,
    chunk: (from) => source.slice(from),
    read(from, to) {
      reads.push(to - from);
      return source.slice(from, to);
    },
  };
  const tree = markdownParser.parse(input);
  return {
    first: tree.topNode.firstChild!.name,
    longest: Math.max(0, ...reads),
    total: reads.reduce((sum, length) => sum + length, 0),
  };
}

test("a long line is read once, in windows, however long it is", () => {
  const MiB = 1024 * 1024;
  // A closed header, an unclosed one, and a closing line of blanks: each line
  // is looked at once, and the reads are windows that add up to no more than
  // the text.
  for (const [source, first] of [
    [`---\ntitle: ${"x".repeat(MiB)}\n---\n\n# H\n`, "Frontmatter"],
    [`---\ntitle: ${"x".repeat(MiB)}\n\n# H\n`, "HorizontalRule"],
    [`---\nx: y\n---${" ".repeat(MiB)}\n`, "Frontmatter"],
    [`---\nx: y\n--${" ".repeat(MiB)}\n`, "HorizontalRule"],
  ] as const) {
    const result = readsOf(source);
    assert.equal(result.first, first);
    assert.ok(result.longest <= 4096, `${result.longest}`);
    assert.ok(result.total <= source.length, `${result.total} read in all`);
  }
  // A line of blanks after the fence is no longer than a line of value.
  const blank = `---\n${"x: y\n".repeat(10)}---${" ".repeat(MiB)}\n`;
  assert.deepEqual(blocks(blank), [`Frontmatter:0-${blank.length - 1}`]);
});

test("a note is frontmatter to the parser exactly when its header is one to headerParts", () => {
  const closings = [
    "---",
    "--- ",
    "---\t",
    "...",
    "... \t",
    "---\u00A0",
    "...\u00A0",
    "---\u2028",
    "---\r",
    "---\r# Body",
    "--- x",
    "----",
    "-- -",
    " ---",
    "\u00A0---",
  ];
  for (const eol of ["\n", "\r\n"]) {
    for (const closing of closings) {
      const source = ["---", "# Visible body", closing, "after"].join(eol);
      const isFrontmatter = blocks(source)[0]!.startsWith("Frontmatter");
      assert.equal(
        isFrontmatter,
        headerParts(source) !== undefined,
        JSON.stringify(source),
      );
    }
  }
  // A no-break space closes the header, as the parser always read it, and
  // a later rule does not move its end.
  const nbsp = "---\ntitle: a\n---\u00A0\n# Heading\n\n---\nmore\n";
  assert.deepEqual(blocks(nbsp).slice(0, 2), [
    "Frontmatter:0-17",
    "ATXHeading1:18-27",
  ]);
  assert.equal(headerParts(nbsp)?.end, 18);
});

/** `source` after each edit in turn, parsed by CodeMirror's incremental parse. */
function afterEdits(source: string, edits: ChangeSpec[]) {
  let state = EditorState.create({
    doc: source,
    extensions: [markdownLanguageSupport()],
  });
  const whole = (tree: Tree) => {
    const names: string[] = [];
    tree.iterate({ enter: (node) => void names.push(node.name + node.from) });
    return names.join(" ");
  };
  return edits.map((changes) => {
    ensureSyntaxTree(state, state.doc.length, 1e9);
    state = state.update({ changes }).state;
    const tree = ensureSyntaxTree(state, state.doc.length, 1e9)!;
    const fresh = markdownParser.parse(state.doc.toString());
    assert.equal(whole(tree), whole(fresh), JSON.stringify(changes));
    return tree.topNode.firstChild?.name;
  });
}

/** More than a reuse gap (128) of text, with blank lines for reuse to stop at. */
const body = `${"word ".repeat(40)}\n\n${"more ".repeat(40)}\n\n# Heading\n\ntext\n`;

test("adding the closing fence, far below an unclosed opener, makes frontmatter", () => {
  const source = `---\n${body}`;
  assert.deepEqual(
    afterEdits(source, [
      { from: source.length, insert: "---\n" },
      { from: source.length, to: source.length + 4 },
      { from: source.length, insert: "...\n" },
    ]),
    ["Frontmatter", "HorizontalRule", "Frontmatter"],
  );
});

test("adding or removing a closing fence inside the frontmatter of a long note reparses it", () => {
  const source = `---\ntitle: a\n---\n\n${body}`;
  assert.deepEqual(
    afterEdits(source, [
      { from: 13, to: 17 },
      { from: 13, insert: "---\n" },
      { from: 4, insert: "---\n" },
    ]),
    ["HorizontalRule", "Frontmatter", "Frontmatter"],
  );
});

test("an edit that makes a closing fence of a line, however small, is found under an unclosed opener", () => {
  // Lines that are one character from a closing fence, or that an edit joins.
  const source = `---\n${body}\n--\n\n---x\n\ny---\n\ntail\n`;
  const edits = [
    { from: source.indexOf("--\n\n---x") + 2, insert: "-" },
    { from: source.indexOf("---x") + 3, to: source.indexOf("---x") + 4 },
    { from: source.indexOf("y---") + 1, insert: "\n" },
    { from: source.indexOf("--\n\n---x") + 2, insert: "\n---\n" },
  ];
  for (const edit of edits) {
    assert.deepEqual(
      afterEdits(source, [edit]),
      ["Frontmatter"],
      `${edit.from}`,
    );
  }
});

/** An input that counts the characters read through `read`, as the search for a closing fence does. */
function countingInput(text: string) {
  const input: Input & { read: Input["read"]; chars: number } = {
    length: text.length,
    lineChunks: false,
    chars: 0,
    chunk: (from) => text.slice(from),
    read(from, to) {
      input.chars += to - from;
      return text.slice(from, to);
    },
  };
  return input;
}

/** An edit of the text `note(count)`, parsed as CodeMirror does, with the characters read for it. */
function readsForEdit(source: string) {
  const { parser } = markdownLanguageSupport().language;
  const at = source.indexOf("Paragraph", source.length / 2);
  const after = `${source.slice(0, at)}x${source.slice(at)}`;
  const fragments = TreeFragment.applyChanges(
    TreeFragment.addTree(parser.parse(source)),
    [{ fromA: at, toA: at, fromB: at, toB: at + 1 }],
  );
  const input = countingInput(after);
  const tree = parser.parse(input, fragments);
  assert.equal(tree.length, after.length);
  return { first: tree.topNode.firstChild!.name, chars: input.chars };
}

test("an ordinary edit below an unclosed opener reads the rest of the note once", () => {
  for (const count of [4000, 8000]) {
    const source = `---\n${note(count)}`;
    const { first, chars } = readsForEdit(source);
    assert.equal(first, "HorizontalRule");
    // The search for a closing fence reads to the end of the note, once.
    assert.ok(chars <= source.length + 4096, `${chars} of ${source.length}`);
  }
});

test("an ordinary edit below a closed header reads the header, and not the rest", () => {
  const header = `---\n${"title: a\n".repeat(20)}---\n\n`;
  const { first, chars } = readsForEdit(`${header}${note(6000)}`);
  assert.equal(first, "Frontmatter");
  // The search stops at the closing fence, within its window.
  assert.ok(chars <= 2 * 4096, `${chars}`);
});
