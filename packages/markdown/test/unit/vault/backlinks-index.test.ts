import test from "node:test";
import assert from "node:assert/strict";
import type { VaultFile } from "../../../src/plugins/vault/api";
import { LinkMaps } from "../../../src/plugins/vault/link-maps";

const NOTES = 20_000;
const note = (i: number) => `n${String(i).padStart(5, "0")}.md`;

/** Link maps over many notes, each linking to a few others; every link resolves to its path. */
function maps(changed: () => void = () => {}) {
  const links = new LinkMaps((path) => ({ path }) as VaultFile, changed);
  for (let i = 0; i < NOTES; i++) {
    links.setLinks(
      note(i),
      [1, 7, 31].map((step) => ({
        path: note((i * step + step) % NOTES),
        syntax: "wikilink" as const,
      })),
    );
  }
  return links;
}

test("backlinks cost the target's own backlinks, not a scan of every note", () => {
  const links = maps();
  const targets = Array.from({ length: 1_000 }, (_, i) => note(i * 7));
  const runs = [0, 1, 2].map(() => {
    const start = performance.now();
    let found = 0;
    for (const target of targets) {
      found += links.backlinks(target).length;
    }
    assert.ok(found > 0);
    return performance.now() - start;
  });
  const median = runs.sort((a, b) => a - b)[1]!;
  // Scanning 20,000 notes for each of 1,000 targets takes about half a second.
  assert.ok(median < 100, `1,000 backlinks calls took ${median.toFixed(0)} ms`);
});

test("backlinks name each linking note once, with its count, sorted, never the target itself", () => {
  const links = maps();
  const target = note(100);
  const expected = new Map<string, number>();
  for (const source of Array.from({ length: NOTES }, (_, i) => note(i))) {
    const count = links.resolvedLinks(source).get(target);
    if (count && source !== target) {
      expected.set(source, count);
    }
  }
  const backlinks = links.backlinks(target);
  assert.deepEqual(
    backlinks,
    [...expected]
      .map(([path, count]) => ({ path, count }))
      .sort((a, b) => (a.path < b.path ? -1 : 1)),
  );
  assert.ok(backlinks.length > 0);
});

test("the change callback fires when a note's links resolve differently, and only then", () => {
  let changes = 0;
  const links = maps(() => changes++);
  changes = 0;
  const same = [1, 7, 31].map((step) => ({
    path: note((5 * step + step) % NOTES),
    syntax: "wikilink" as const,
  }));
  links.setLinks(note(5), same);
  assert.equal(changes, 0, "the same links again change nothing");
  links.setLinks(note(5), [...same].reverse());
  assert.equal(
    changes,
    1,
    "links in another order change the order readers see",
  );
  links.setLinks(note(5), []);
  assert.equal(changes, 2);
  links.deleteSource(note(5));
  assert.equal(changes, 2, "a note with no links going away changes nothing");
  links.deleteSource(note(6));
  assert.equal(changes, 3);
});
