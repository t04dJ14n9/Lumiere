import test from "node:test";
import assert from "node:assert/strict";
import {
  MentionFilter,
  keptMentions,
  type LineEvaluator,
} from "../../../src/plugins/backlinks/filter";
import { BacklinksTree } from "../../../src/plugins/backlinks/tree";
import { linkedLines } from "../../../src/markdown/mentions";
import { compileSearch } from "../../../src/markdown/search/evaluate";
import { parseSearch } from "../../../src/markdown/search/query";
import { searchVerdict } from "../../../src/workers/search-worker";
import { SearchTimeoutError } from "../../../src/plugins/search/api";
import type { Vaults } from "../../../src/plugins/vault/api";
import { memoryVaults, render, uriOf } from "../views/fakes";

/** The search worker's evaluation, run in this process. */
function inProcess(query: string): LineEvaluator & {
  disposed: boolean;
  sent: string[];
} {
  const sent: string[] = [];
  let parsed: ReturnType<typeof parseSearch> | undefined;
  let ready: Promise<void>;
  try {
    parsed = parseSearch(query);
    ready = Promise.resolve();
  } catch (error) {
    ready = Promise.reject(error as Error);
    void ready.catch(() => {});
  }
  const matches = parsed ? compileSearch(parsed) : () => false;
  const evaluator = {
    disposed: false,
    sent,
    ready,
    matches: async (document: { path: string; text: string }) => {
      sent.push(document.text);
      return searchVerdict(parsed!, document, matches);
    },
    dispose: async () => {
      evaluator.disposed = true;
    },
  };
  return evaluator;
}

const filterOf = (query: string) => new MentionFilter(query, inProcess(query));

const linesOf = (text: string) =>
  linkedLines(text, (linkpath) => /^target$/i.test(linkpath));

const NOTE = [
  "Alpha [[Target]] here",
  "Beta [[Target]] there",
  "Gamma [[Target]] too",
].join("\n");

async function keptTexts(query: string, path = "Notes/Plain.md") {
  const kept = await filterOf(query).kept(path, linesOf(NOTE));
  return kept.map((line) => line.text.split(" ")[0]);
}

test("the filter keeps the lines that match the query", async () => {
  assert.deepEqual(await keptTexts("beta"), ["Beta"]);
  assert.deepEqual(await keptTexts("/^(alpha|gamma)/"), ["Alpha", "Gamma"]);
  assert.deepEqual(await keptTexts("-beta"), ["Alpha", "Gamma"]);
  assert.deepEqual(await keptTexts("delta"), []);
});

test("a query that matches the note's name keeps all its lines", async () => {
  assert.deepEqual(await keptTexts("journal", "Daily/Journal.md"), [
    "Alpha",
    "Beta",
    "Gamma",
  ]);
  assert.deepEqual(await keptTexts("file:journal", "Daily/Journal.md"), [
    "Alpha",
    "Beta",
    "Gamma",
  ]);
  assert.deepEqual(await keptTexts("path:daily beta", "Daily/Journal.md"), [
    "Beta",
  ]);
});

test("a line is matched as written, indentation included", async () => {
  const text = "- [[Target]] top\n  - [[Target]] nested";
  const kept = await filterOf("/^- /").kept("A.md", linesOf(text));
  assert.deepEqual(
    kept.map((line) => line.text),
    ["- [[Target]] top"],
  );
});

test("a line failed by another line's timeout is sent again; a timed-out one is not", async () => {
  const sent: string[] = [];
  const evaluator: LineEvaluator = {
    ready: Promise.resolve(),
    matches: async ({ text }) => {
      sent.push(text);
      if (text.startsWith("Alpha")) {
        throw new SearchTimeoutError("A.md");
      }
      if (sent.filter((line) => line === text).length === 1) {
        throw new Error("Search evaluation was interrupted");
      }
      return { matched: true };
    },
    dispose: async () => {},
  };
  const kept = await new MentionFilter("x", evaluator).kept(
    "A.md",
    linesOf(NOTE),
  );
  assert.deepEqual(
    kept.map((line) => line.text.split(" ")[0]),
    ["Beta", "Gamma"],
  );
  assert.equal(sent.filter((line) => line.startsWith("Alpha")).length, 1);
});

test("each line is matched alone: a query spanning two lines keeps neither", async () => {
  assert.deepEqual(await keptTexts('"here Beta"'), []);
});

test("the filter matches a long line in full, not the shortened text shown", async () => {
  const text = `[[Target]] ${"x ".repeat(300)}needle`;
  const [line] = linesOf(text);
  assert.ok(!line!.text.includes("needle"), "the row text is cut");
  const kept = await filterOf("needle").kept("A.md", [line!]);
  assert.equal(kept.length, 1);
});

test("a line is sent to the worker once per query", async () => {
  const evaluator = inProcess("beta");
  const filter = new MentionFilter("beta", evaluator);
  await filter.kept("A.md", linesOf(NOTE));
  await filter.kept("A.md", linesOf(NOTE));
  assert.equal(evaluator.sent.length, 3);
});

test("a line that fails to evaluate counts as no match and is tried again", async () => {
  let fail = true;
  const evaluator: LineEvaluator = {
    ready: Promise.resolve(),
    matches: async () => {
      if (fail) {
        throw new Error("timed out");
      }
      return { matched: true };
    },
    dispose: async () => {},
  };
  const filter = new MentionFilter("x", evaluator);
  assert.equal((await filter.kept("A.md", linesOf(NOTE))).length, 0);
  fail = false;
  assert.equal((await filter.kept("A.md", linesOf(NOTE))).length, 3);
});

test("kept mentions stop when the view moves on", async () => {
  let current = true;
  const read: string[] = [];
  const kept = await keptMentions(filterOf("alpha"), ["A.md", "B.md"], {
    linesOf: async (path) => {
      read.push(path);
      current = false;
      return linesOf(NOTE);
    },
    isCurrent: () => current,
  });
  assert.deepEqual(read, ["A.md"]);
  assert.equal(kept.size, 0);
});

const notes = {
  "Target.md": "# Target",
  "A.md": "First [[Target]] alpha\nSecond [[Target]] beta",
  "B.md": "Only [[Target]] gamma",
  "C.md": "Mentions Target beta, no link.",
  "D.md": "Mentions Target delta, no link.",
};

function countingVaults(texts: Record<string, string>) {
  const memory = memoryVaults(texts);
  const reads: string[] = [];
  const vaults: Vaults = {
    ...memory.vaults,
    text: async (uri) => {
      reads.push(uri);
      return memory.vaults.text(uri);
    },
  };
  return { vaults, reads };
}

test("the tree shows only the notes and lines the filter keeps, in both groups", async () => {
  const tree = new BacklinksTree(memoryVaults(notes).vaults);
  await tree.setTarget(uriOf("Target.md"));
  tree.setFilter(filterOf("beta"));
  assert.deepEqual(await render(tree), [
    ["Linked mentions (2)", [["A (1)", ["Second [[Target]] beta"]]]],
    ["Unlinked mentions", [["C (1)", ["Mentions Target beta, no link."]]]],
  ]);
  tree.setFilter(undefined);
  assert.deepEqual(await render(tree, 1), [
    ["Linked mentions (2)", ["A (2)", "B (1)"]],
    ["Unlinked mentions", ["C (1)", "D (1)"]],
  ]);
});

test("a new query reads no note again, and does not scan Unlinked mentions", async () => {
  const { vaults, reads } = countingVaults(notes);
  const tree = new BacklinksTree(vaults);
  await tree.setTarget(uriOf("Target.md"));
  const [linked] = await tree.roots();
  await tree.children(linked!);
  const before = reads.length;
  assert.equal(before, 2, "the linking notes only");
  tree.setFilter(filterOf("alpha"));
  assert.deepEqual(
    (await tree.children(linked!)).map((node) => node.label),
    ["A"],
  );
  tree.setFilter(filterOf("gamma"));
  assert.deepEqual(
    (await tree.children(linked!)).map((node) => node.label),
    ["B"],
  );
  assert.equal(reads.length, before);
});

test("the filter applies to a PDF's backlinks, reading each note once", async () => {
  const pdfNotes = {
    "papers/a.pdf": "",
    "N1.md": "See [p. 1](papers/a.pdf#page=1)\nAlso ![[a.pdf#page=3]] later",
    "N2.md": "![[a.pdf#page=2]]",
  };
  const { vaults, reads } = countingVaults(pdfNotes);
  const tree = new BacklinksTree(vaults);
  await tree.setTarget(uriOf("papers/a.pdf"), "pdf");
  tree.setFilter(filterOf("later"));
  assert.deepEqual(await render(tree), [
    [
      "Linked mentions (2)",
      [["N1 (1)", ["Also ![[a.pdf#page=3]] later (p. 3)"]]],
    ],
  ]);
  const before = reads.length;
  tree.setFilter(filterOf("see"));
  await render(tree);
  assert.equal(reads.length, before);
});

test("following another note stops the Unlinked scan, and what it read stays cached", async () => {
  const many: Record<string, string> = { "Target.md": "", "Other.md": "" };
  for (let index = 0; index < 20; index++) {
    many[`N${index}.md`] = "Mentions Target and Other.";
  }
  const memory = memoryVaults(many);
  const reads: string[] = [];
  const vaults: Vaults = {
    ...memory.vaults,
    text: async (uri) => {
      reads.push(uri);
      if (reads.length === 3) {
        await tree.setTarget(uriOf("Other.md"));
      }
      return memory.vaults.text(uri);
    },
  };
  const tree = new BacklinksTree(vaults);
  await tree.setTarget(uriOf("Target.md"));
  const [, unlinked] = await tree.roots();
  assert.deepEqual(await tree.children(unlinked!), []);
  assert.equal(reads.length, 3, "the scan stopped at the switch");
  await tree.setTarget(uriOf("Target.md"));
  const [, again] = await tree.roots();
  assert.equal((await tree.children(again!)).length, 20);
  assert.equal(reads.length, 3 + 21 - 3, "the three notes read are kept");
});
