import test from "node:test";
import assert from "node:assert/strict";
import { labelRange } from "./selection";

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
