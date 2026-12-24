import test from "node:test";
import assert from "node:assert/strict";
import { HARD_MAX_NODES } from "../../../src/plugins/graph/admission";
import {
  carryPositions,
  newRenames,
  readPersisted,
  rememberPositions,
} from "../../../src/webview/graph/persist";
import { place } from "../../../src/webview/graph/placement";

test("a saved graph keeps Show orphans off; an old orphans-only panel gets the default", () => {
  assert.equal(
    readPersisted({ filters: { showOrphans: false } }).filters.showOrphans,
    false,
  );
  // `orphans: true` used to mean "only orphans"; it has no new equivalent.
  assert.equal(
    readPersisted({ filters: { orphans: true } }).filters.showOrphans,
    true,
  );
  assert.equal(readPersisted(undefined).filters.showOrphans, true);
});

test("notes a filter hides keep their laid-out coordinates", () => {
  const all = [{ id: "a.md" }, { id: "b.md" }, { id: "c.md" }];
  const edges = [{ source: "a.md", target: "b.md" }];
  const laidOut = new Map([
    ["a.md", { x: 100, y: 0 }],
    ["b.md", { x: -100, y: 0 }],
    ["c.md", { x: 0, y: 200 }],
  ]);
  const drawn = new Map(laidOut);
  for (const subset of [all.slice(0, 1), [], all]) {
    rememberPositions(laidOut, drawn);
    place(subset, edges, laidOut, drawn);
  }
  assert.deepEqual(drawn, laidOut);
  assert.equal(drawn.size, 3);
});

test("the remembered positions are bounded, dropping those drawn longest ago", () => {
  const laidOut = new Map([["old.md", { x: 0, y: 0 }]]);
  const drawn = new Map(
    Array.from({ length: 2 * HARD_MAX_NODES }, (_, i) => [
      `${i}.md`,
      { x: i, y: i },
    ]),
  );
  rememberPositions(laidOut, drawn);
  assert.equal(laidOut.size, 2 * HARD_MAX_NODES);
  assert.equal(laidOut.has("old.md"), false);
});

test("a saved graph keeps Existing files only, off unless chosen", () => {
  assert.equal(
    readPersisted({ filters: { existingOnly: true } }).filters.existingOnly,
    true,
  );
  assert.equal(readPersisted({ filters: {} }).filters.existingOnly, false);
});

test("a renamed, created or deleted note keeps its place under its new id", () => {
  const at = (x: number) => ({ x, y: 0 });
  const laidOut = new Map([
    ["old.md", at(1)],
    ["/unresolved/area/Plan", at(2)],
    ["Dropped.md", at(3)],
  ]);
  const drawing = [
    { id: "new.md" },
    { id: "area/Plan.md" },
    { id: "/unresolved/Dropped", missing: true },
  ];
  carryPositions(laidOut, drawing, ["old.md", "new.md"]);
  assert.deepEqual(laidOut.get("new.md"), at(1), "renamed");
  assert.equal(laidOut.has("old.md"), false);
  assert.deepEqual(laidOut.get("area/Plan.md"), at(2), "created from its dot");
  assert.deepEqual(laidOut.get("/unresolved/Dropped"), at(3), "deleted");
  // The host repeats its renames: a second time changes nothing.
  carryPositions(laidOut, drawing, ["old.md", "new.md"]);
  assert.deepEqual(laidOut.get("new.md"), at(1));
});

const at = (x: number) => ({ x, y: 0 });

test("each rename moves a dot once, though every drawing repeats it", () => {
  const laidOut = new Map([["A.md", at(1)]]);
  // A became B, B became C, and a new note took the name A.
  const renamed = ["A.md", "B.md", "B.md", "C.md"];
  carryPositions(laidOut, [{ id: "C.md" }], newRenames(renamed, 2, 0));
  assert.deepEqual(laidOut.get("C.md"), at(1));
  laidOut.set("A.md", at(7));
  carryPositions(laidOut, [{ id: "A.md" }], newRenames(renamed, 2, 2));
  assert.deepEqual(laidOut.get("A.md"), at(7));
  assert.deepEqual([...laidOut.keys()].sort(), ["A.md", "C.md"]);
});

test("a page applies the renames numbered after the last one it applied", () => {
  const renamed = ["c", "d", "e", "f"];
  // The host has forgotten the first three of its five.
  assert.deepEqual(newRenames(renamed, 5, 0), renamed);
  assert.deepEqual(newRenames(renamed, 5, 4), ["e", "f"]);
  assert.deepEqual(newRenames(renamed, 5, 5), []);
  // The number is saved with the positions it was applied to.
  assert.equal(readPersisted({ renamedThrough: 4 }).renamedThrough, 4);
  assert.equal(readPersisted({}).renamedThrough, 0);
});

test("a renamed note takes its place to a name still remembered", () => {
  const laidOut = new Map([
    ["A.md", at(1)],
    ["Deleted.md", at(2)],
  ]);
  carryPositions(laidOut, [{ id: "Deleted.md" }], ["A.md", "Deleted.md"]);
  assert.deepEqual([...laidOut], [["Deleted.md", at(1)]]);
});

test("a note made from a missing dot, then deleted, leaves the dot where the note was", () => {
  const laidOut = new Map([["/unresolved/X", at(0)]]);
  carryPositions(laidOut, [{ id: "X.md" }], []);
  rememberPositions(laidOut, new Map([["X.md", at(900)]]));
  carryPositions(laidOut, [{ id: "/unresolved/X", missing: true }], []);
  assert.deepEqual(laidOut.get("/unresolved/X"), at(900));
});

test("a canvas takes its own missing dot's place, not a missing note's", () => {
  const laidOut = new Map([
    ["/unresolved/board.canvas", at(1)],
    ["/unresolved/Plan", at(2)],
  ]);
  carryPositions(laidOut, [{ id: "board.canvas" }, { id: "Plan.canvas" }], []);
  assert.deepEqual(laidOut.get("board.canvas"), at(1));
  assert.equal(laidOut.has("Plan.canvas"), false);
});
