import test from "node:test";
import assert from "node:assert/strict";
import { labelRange, nextDiagramSourceMemory } from "./selection";

const SOURCE = `flowchart LR
  intake[Intake request] --> review[Review the draft]`;

const slice = (range: { from: number; to: number } | undefined) =>
  range && SOURCE.slice(range.from, range.to);

test("a label selected in the diagram maps to its source", () => {
  assert.equal(slice(labelRange(SOURCE, "Intake request")), "Intake request");
});

test("a wrapped label, drawn as lines with no space between, still maps", () => {
  assert.equal(
    slice(labelRange(SOURCE, "Review thedraft")),
    "Review the draft",
  );
});

test("text written more than once, or not at all, maps to nothing", () => {
  assert.equal(labelRange(SOURCE, "e"), undefined);
  assert.equal(labelRange(SOURCE, "Publish"), undefined);
  assert.equal(labelRange(SOURCE, "  \n"), undefined);
});

test("a collapsed DOM selection still yields the last mermaid label", () => {
  const live = { from: 22, to: 36, text: "Intake request" };
  const remembered = nextDiagramSourceMemory({
    live,
    foreignSelection: false,
    doc: SOURCE,
    previous: undefined,
  });
  assert.deepEqual(remembered, live);
  assert.deepEqual(
    nextDiagramSourceMemory({
      live: undefined,
      foreignSelection: false,
      doc: SOURCE,
      previous: remembered,
    }),
    live,
  );
});

test("a later typographic label replaces a stale remembered passage", () => {
  const first = { from: 22, to: 36, text: "Intake request" };
  const second = { from: 49, to: 65, text: "Review the draft" };
  const remembered = nextDiagramSourceMemory({
    live: second,
    foreignSelection: false,
    doc: SOURCE,
    previous: first,
  });
  assert.deepEqual(remembered, second);
});

test("a typographic selection outside the diagram drops the memory", () => {
  assert.equal(
    nextDiagramSourceMemory({
      live: undefined,
      foreignSelection: true,
      doc: SOURCE,
      previous: { from: 22, to: 36, text: "Intake request" },
    }),
    undefined,
  );
});

test("a document change that moves the label drops the memory", () => {
  assert.equal(
    nextDiagramSourceMemory({
      live: undefined,
      foreignSelection: false,
      doc: "flowchart LR\n  x[Other]",
      previous: { from: 22, to: 36, text: "Intake request" },
    }),
    undefined,
  );
});
