import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, Text } from "@codemirror/state";
import {
  orderedRun,
  renumberAround,
  renumberRuns,
} from "../../../src/markdown/ordered-lists";

const doc = (text: string) => EditorState.create({ doc: text }).doc;

test("a run is one list level: deeper and blank lines inside, others end it", () => {
  const text = doc("1. a\n\t- x\n\n2. b\n\npara\n3. c");
  assert.deepEqual(
    orderedRun(text, 1, 4).map((item) => item.line),
    [1, 4],
  );
  assert.deepEqual(orderedRun(text, 2, 4), []);
  assert.deepEqual(
    orderedRun(doc("1. a\n1) b"), 1, 4).map((item) => item.line),
    [1],
  );
});

const moved = (first: number, last: number) =>
  new Set(Array.from({ length: last - first + 1 }, (_, i) => first + i));

test("runs around moved lines count on, from 1 where a moved item leads", () => {
  const renumbered = (text: string, first: number, last = first) => {
    const state = EditorState.create({ doc: text });
    return state
      .update({ changes: renumberAround(state.doc, moved(first, last), 4) })
      .newDoc.toString();
  };
  assert.equal(renumbered("1. a\n\t2. b\n3. c", 2), "1. a\n\t1. b\n2. c");
  assert.equal(renumbered("1. a\n1. b\n2. c", 2), "1. a\n2. b\n3. c");
  assert.equal(renumbered("5. a\n7. b", 2), "5. a\n6. b");
  assert.equal(renumbered("- a\n- b", 2), "- a\n- b");
});

/** What `renumberRuns` did before it skipped candidates inside a run it had numbered. */
function renumberRunsPerCandidate(
  text: Text,
  candidates: number[],
  restart?: ReadonlySet<number>,
) {
  const changes: { from: number; to: number; insert: string }[] = [];
  const done = new Set<number>();
  for (const candidate of candidates) {
    const run = orderedRun(text, candidate, 4);
    const head = run[0];
    if (!head || done.has(head.line)) {
      continue;
    }
    done.add(head.line);
    let next = restart?.has(head.line) ? 1 : head.number;
    for (const item of run) {
      if (item.number !== next) {
        changes.push({ from: item.from, to: item.to, insert: String(next) });
      }
      next++;
    }
  }
  return changes;
}

test("numbering many candidate lines gives what numbering each did", () => {
  const text = doc(
    [
      "1. a",
      "1. b",
      "\t5. x",
      "\t5. y",
      "",
      "7. c",
      "para",
      "9. d",
      "9. e",
      "1) f",
      "1) g",
      "- h",
      "3. i",
    ].join("\n"),
  );
  const candidates = Array.from({ length: text.lines }, (_, n) => n + 1);
  for (const restart of [undefined, new Set([2, 3, 4])]) {
    assert.deepEqual(
      renumberRuns(text, candidates, 4, restart ? { restart } : {}),
      renumberRunsPerCandidate(text, candidates, restart),
    );
  }
});

test("a paste of many lines into a long list reads the list once, not once per line", () => {
  const items = 2000;
  const text = doc(Array.from({ length: items }, () => "1. item").join("\n"));
  const candidates = Array.from({ length: 200 }, (_, n) => n + 1);
  let reads = 0;
  const line = text.line.bind(text);
  text.line = (n: number) => {
    reads++;
    return line(n);
  };
  const changes = renumberRuns(text, candidates, 4);
  assert.equal(changes.length, items - 1);
  // Walking the run once reads each line about twice; per candidate it was 200 times that.
  assert.ok(reads < items * 6, `${reads} line reads`);
});

test("numbering one line of a long run remembers the run, not each of its items", (t) => {
  const items = 5000;
  const text = doc(Array.from({ length: items }, () => "1. item").join("\n"));
  const added = t.mock.method(Set.prototype, "add");
  const changes = renumberRuns(text, [2500], 4);
  assert.equal(changes.length, items - 1);
  // A set of the run's lines would be `items` additions.
  assert.ok(added.mock.callCount() < 100, `${added.mock.callCount()} adds`);
});

test("unindented text right below an item does not split its list", () => {
  const renumbered = (text: string): string => {
    const doc = Text.of(text.split("\n"));
    const state = EditorState.create({ doc });
    return state
      .update({ changes: renumberRuns(doc, [doc.lines], 4) })
      .state.doc.toString();
  };
  assert.equal(renumbered("1. a\nlazy\n5. c"), "1. a\nlazy\n2. c");
  assert.equal(renumbered("> 1. a\n> lazy\n> 5. c"), "> 1. a\n> lazy\n> 2. c");
  // After a blank line it ends the list, as do a heading, rule or fence.
  for (const text of [
    "1. a\n\ntext\n5. c",
    "1. a\n# h\n5. c",
    "1. a\n---\n5. c",
    "1. a\n```\n```\n5. c",
    "1. a\n$$\n$$\n5. c",
    "1. a\n- b\n5. c",
  ]) {
    assert.equal(renumbered(text), text, text);
  }
});
