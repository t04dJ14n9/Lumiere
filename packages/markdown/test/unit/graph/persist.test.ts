import test from "node:test";
import assert from "node:assert/strict";
import { HARD_MAX_NODES } from "../../../src/plugins/graph/admission";
import {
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
