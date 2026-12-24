/** When the card of a highlight's links shows, and for which highlight. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { BacklinkGroup } from "../../src/shared/backlink-groups";
import { NOTE_OPEN_DELAY_MS } from "../../src/shared/note-hover";
import { createBacklinkCard } from "../../src/webview/backlink-card-state";

function setUp(isNoteBeingWritten = () => false) {
  const timers = new Set<{ run: () => void; ms: number }>();
  const card = createBacklinkCard((run, ms) => {
    const timer = { run, ms };
    timers.add(timer);
    return { cancel: () => void timers.delete(timer) };
  }, isNoteBeingWritten);
  let changes = 0;
  card.subscribe(() => changes++);
  return {
    card,
    changes: () => changes,
    delays: () => [...timers].map(({ ms }) => ms),
    elapse: () => {
      for (const timer of [...timers]) {
        timers.delete(timer);
        timer.run();
      }
    },
  };
}

const target = (key: string, offset = 0) => ({
  group: {
    key,
    rects: [],
    hits: [{ page: 2, linkOffset: offset }],
  } as unknown as BacklinkGroup,
  anchor: {} as Element,
});

test("the card shows once the pointer rests, and closes after it leaves", () => {
  const { card, elapse, delays } = setUp();
  const one = target("a");
  card.pointerOn(one);
  assert.equal(card.shown(), undefined);
  assert.deepEqual(delays(), [NOTE_OPEN_DELAY_MS]);
  elapse();
  assert.equal(card.shown(), one);
  card.pointerOff();
  card.cardEntered();
  elapse();
  assert.equal(card.shown(), one);
  card.cardLeft();
  elapse();
  assert.equal(card.shown(), undefined);
});

test("a click shows it at once, and a dismissal closes it", () => {
  const { card, elapse } = setUp();
  const one = target("a");
  card.openNow(one);
  assert.equal(card.shown(), one);
  card.dismiss();
  elapse();
  assert.equal(card.shown(), undefined);
});

test("a shown card follows its highlight's links, and goes with it", () => {
  const { card, changes } = setUp();
  card.openNow(target("a", 1));
  const moved = target("a", 9).group;
  card.update(moved);
  assert.equal(card.shown()!.group, moved);
  assert.equal(changes(), 2);
  card.update(target("b").group);
  card.gone(target("b").group);
  assert.equal(changes(), 2);
  card.gone(moved);
  assert.equal(card.shown(), undefined);
});

test("a highlight removed while its card waits to open shows none", () => {
  const { card, elapse } = setUp();
  const one = target("a");
  card.pointerOn(one);
  card.gone(one.group);
  elapse();
  assert.equal(card.shown(), undefined);
});

test("no card shows while a mark's note is being written", () => {
  const { card, elapse } = setUp(() => true);
  card.pointerOn(target("a"));
  elapse();
  assert.equal(card.shown(), undefined);
});
