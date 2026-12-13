import test from "node:test";
import assert from "node:assert/strict";
import { UndoGroups } from "../../../src/plugins/document/undo-groups";

test("a capped undo log forgets its oldest steps and undoes them one native step at a time", async () => {
  const groups = new UndoGroups<string>((left, right) => left === right, 3);
  for (let n = 1; n <= 5; n++) {
    groups.record(String(n - 1), String(n), "typing");
  }
  let current = "5";
  let natives = 0;
  const native = async () => {
    natives++;
    current = String(Number(current) - 1);
  };
  // Only the three newest steps are grouped; the group undoes them in one run.
  await groups.run("undo", () => current, native);
  assert.equal(natives, 3);
  assert.equal(current, "2");
  // The two forgotten steps are native single-step undos.
  await groups.run("undo", () => current, native);
  assert.equal(natives, 4);
  assert.equal(current, "1");
});
