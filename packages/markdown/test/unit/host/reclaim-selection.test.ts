import test from "node:test";
import assert from "node:assert/strict";
import type { Tab } from "vscode";
import {
  createReclaimScheduler,
  shouldTransferSelection,
} from "../../../src/host/reclaim-selection";

// Every command-driven selection change in any text editor asks; reading the
// selection copies and splits the whole document, so a file that is not a
// reclaimed note must be ruled out before it is read.
test("a selection change outside a reclaimed note never reads the document", () => {
  let reads = 0;
  const hasTarget = () => {
    reads++;
    return true;
  };
  assert.equal(
    shouldTransferSelection(() => false, hasTarget),
    false,
  );
  assert.equal(reads, 0);
  assert.equal(
    shouldTransferSelection(() => true, hasTarget),
    true,
  );
  assert.equal(reads, 1);
  assert.equal(
    shouldTransferSelection(
      () => true,
      () => false,
    ),
    false,
  );
});

test("a sibling tab's activation and restored caret do not consume its later chat jump", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const tab = { group: { viewColumn: 1 } } as Tab;
  const uri = "file:///notes/Example.md";
  let caret = 0;
  const opens: number[] = [];
  const scheduler = createReclaimScheduler({
    open: () => {
      opens.push(caret);
    },
    readSelection: () => ({ at: caret }),
    waitForTextSelection: () => false,
  });
  t.after(() => scheduler.dispose());

  for (const destination of [38, 0]) {
    const previous = [...opens];
    scheduler.schedule(tab, uri, "command");
    scheduler.ready(tab, uri);
    t.mock.timers.tick(90);
    assert.deepEqual(opens, previous);
    caret = destination;
    assert.equal(scheduler.ready(tab, uri, true), true);
    t.mock.timers.tick(300);
  }
  assert.deepEqual(opens, [38, 0]);
});

test("a sibling open without a selection report completes once, unless disposed", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const tab = { group: { viewColumn: 1 } } as Tab;
  const uri = "file:///notes/Example.md";
  const opens: string[] = [];
  const scheduler = createReclaimScheduler({
    open: (_, target) => {
      opens.push(target);
    },
    readSelection: () => undefined,
    waitForTextSelection: () => false,
  });

  scheduler.schedule(tab, uri, "command");
  scheduler.schedule(tab, uri, "command");
  t.mock.timers.tick(500);
  assert.deepEqual(opens, [uri]);
  scheduler.schedule(tab, uri, "command");
  scheduler.dispose();
  t.mock.timers.tick(500);
  assert.deepEqual(opens, [uri]);
});
