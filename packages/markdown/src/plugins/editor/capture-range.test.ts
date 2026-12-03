import test from "node:test";
import assert from "node:assert/strict";
import { projectedRange } from "./capture-range";

const diagram = { from: 49, to: 65 };
const table = { from: 10, to: 30 };
const none = () => undefined;

test("Copy link and agent captures read the diagram's range", () => {
  assert.deepEqual(
    projectedRange({}, none, () => diagram),
    diagram,
  );
  assert.deepEqual(
    projectedRange({ project: true }, none, () => diagram),
    diagram,
  );
});

test("a writer that opts out never reads the diagram's range", () => {
  let asked = false;
  const range = projectedRange({ project: false }, none, () => {
    asked = true;
    return diagram;
  });
  assert.equal(range, undefined);
  assert.equal(asked, false);
});

test("a table's grid selection counts for every caller, writers included", () => {
  assert.deepEqual(
    projectedRange(
      { project: false },
      () => table,
      () => diagram,
    ),
    table,
  );
  assert.deepEqual(
    projectedRange(
      {},
      () => table,
      () => diagram,
    ),
    table,
  );
});

test("with nothing projected, the editor's own selection stands", () => {
  assert.equal(projectedRange({}, none, none), undefined);
});
