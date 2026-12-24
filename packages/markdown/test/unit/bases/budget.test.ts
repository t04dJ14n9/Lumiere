import test from "node:test";
import assert from "node:assert/strict";
import type { BaseNoteEntry } from "../../../src/markdown/bases";
import { Budget } from "../../../src/markdown/bases/budget";
import { show, view } from "./vault";

/** `count` notes, each with a long text property. */
function longNotes(count: number, length: number): BaseNoteEntry[] {
  const summary = "some long text ".repeat(Math.ceil(length / 15));
  return Array.from({ length: count }, (_, index) => ({
    path: `n${index}.md`,
    basename: `n${index}`,
    extension: "md",
    mtime: 0,
    ctime: 0,
    size: length,
    frontmatter: { title: `N${index}`, summary: summary.slice(0, length) },
    tags: [],
    links: [],
    embeds: [],
    backlinks: [],
  }));
}

test("ordinary text work over thousands of long notes is not too much", () => {
  const shown = view(
    {
      formulas: { line: 'title + ": " + summary.replace("s", "S")' },
      filters: '(title + " " + summary).lower().contains("s")',
    },
    { order: ["file.name", "formula.line"] },
    longNotes(10_000, 3000),
  );
  assert.deepEqual(shown.problems, []);
  assert.equal(shown.rows.length, 10_000);
  assert.deepEqual(
    shown.rows.filter((row) => row.cells["formula.line"]!.kind === "error"),
    [],
  );
});

const TOO_MUCH = "Error: This formula does too much work.";
const RUNAWAY = {
  big: '"a".repeat(90000).split("")',
  long: '"a".repeat(100000)',
};

test("work done inside a call counts, so a call in a long loop stops", () => {
  const sources = [
    'formula.big.filter(formula.big.contains("z")).length',
    "formula.big.map(formula.big == formula.big)",
    "formula.big.map(formula.big.sum())",
    "formula.big.map(formula.long.lower())",
    "formula.big.map(formula.long)",
  ];
  for (const source of sources) {
    assert.equal(show(source, { formulas: RUNAWAY }), TOO_MUCH, source);
  }
});

test("a list a formula builds is limited in size and in depth", () => {
  const steps = '"a".repeat(20000).split("")';
  assert.equal(
    show(`${steps}.reduce([acc], 0)`),
    "Error: This formula nests lists too deeply.",
  );
  // Each step doubles what the list holds, though not what it takes to make.
  assert.equal(show(`${steps}.reduce([acc, acc], 0)`), TOO_MUCH);
});

test("`$'` in a replacement counts what it copies", () => {
  assert.equal(
    show('"a".repeat(3000).replace(/a/g, "$\'").length'),
    "Error: This formula makes a value longer than 100000.",
  );
  assert.equal(show('"a-b".replace(/-/, "$\'")'), "abb");
});

test("a view has a limit of its own over all its cells", () => {
  const budget = new Budget(1);
  const cell = () => {
    budget.begin();
    budget.spend(999_999);
  };
  for (let index = 0; index < 10; index++) {
    cell();
  }
  assert.throws(cell, { message: "This formula does too much work." });
});

test("what a view keeps of its formulas' results is limited", () => {
  const shown = view(
    { formulas: { big: RUNAWAY.big } },
    { order: ["formula.big"] },
    longNotes(20, 10),
  );
  const kinds = shown.rows.map((row) => row.cells["formula.big"]!.kind);
  assert.deepEqual(kinds.slice(0, 2), ["list", "list"]);
  assert.equal(kinds.at(-1), "error");
});
