import assert from "node:assert/strict";
import { test } from "node:test";
import { ViewerLoads } from "../../src/host/viewer/loads";

test("a load is current only once its bytes are sent", () => {
  const loads = new ViewerLoads();
  loads.begin();
  const load = loads.next();
  assert.equal(loads.isCurrent(load), false);
  loads.finished();
  assert.equal(loads.isCurrent(load), true);
  assert.equal(loads.isCurrent(load - 1), false);
});

test("a failed read keeps the viewer on its load; a superseded one waits for the newer", () => {
  const loads = new ViewerLoads();
  // Nothing was ever sent: there is no load to go on with.
  assert.equal(loads.abandon(loads.begin()), false);
  loads.next();
  loads.finished();
  const older = loads.begin();
  const newer = loads.begin();
  assert.equal(loads.abandon(older), false);
  assert.equal(loads.isCurrent(1), false);
  assert.equal(loads.abandon(newer), true);
  assert.equal(loads.isCurrent(1), true);
});

test("store saves about the shown load are taken until a reload reads the store", () => {
  const loads = new ViewerLoads();
  loads.begin();
  loads.next();
  loads.finished();
  const attempt = loads.begin();
  assert.equal(loads.isCurrent(1), false);
  assert.equal(loads.acceptsStoreSave(1, "shown"), true);
  loads.readingStore(attempt, "shown");
  assert.equal(loads.acceptsStoreSave(1, "shown"), false);
  loads.storeRead(attempt);
  loads.next();
  assert.equal(loads.acceptsStoreSave(1, "shown"), false);
  assert.equal(loads.acceptsStoreSave(2, "shown"), true);
});

test("a store read of a load a newer one replaced no longer holds back the saves of the shown bytes", () => {
  const loads = new ViewerLoads();
  loads.begin();
  loads.next();
  loads.finished();
  const older = loads.begin();
  loads.readingStore(older, "shown");
  const newer = loads.begin();
  // The older one may still send, if the newer read fails: it holds saves back.
  assert.equal(loads.acceptsStoreSave(1, "shown"), false);
  loads.readingStore(newer, "shown");
  loads.storeRead(newer);
  assert.equal(loads.claim(newer), true);
  const delivered = loads.next();
  loads.finished();
  // The older read is still going, but its load will never send.
  assert.equal(loads.acceptsStoreSave(delivered, "shown"), true);
  loads.storeRead(older);
  assert.equal(loads.acceptsStoreSave(delivered, "shown"), true);
});

test("a store read of a load that replaced every older one is not held back by their reads", () => {
  const loads = new ViewerLoads();
  loads.begin();
  loads.next();
  loads.finished();
  const older = loads.begin();
  loads.readingStore(older, "shown");
  const replacing = loads.begin(true);
  assert.equal(loads.acceptsStoreSave(1, "shown"), true);
  loads.readingStore(replacing, "shown");
  assert.equal(loads.acceptsStoreSave(1, "shown"), false);
});

test("a failed newer read does not end the loading while an older load that read is on its way", () => {
  const loads = new ViewerLoads();
  loads.begin();
  loads.next();
  loads.finished();
  loads.begin(); // read the new bytes; now reading their annotation store
  const failed = loads.begin();
  assert.equal(loads.abandon(failed), false);
  assert.equal(loads.isCurrent(1), false, "the file is the older load's now");
  const delivered = loads.next();
  loads.finished();
  assert.equal(loads.isCurrent(delivered), true);
});

test("an older load sent while a newer one reads does not end the loading", () => {
  const loads = new ViewerLoads();
  loads.begin();
  loads.begin();
  const older = loads.next();
  loads.finished();
  assert.equal(loads.isCurrent(older), false, "newer bytes are on their way");
  const newer = loads.next();
  loads.finished();
  assert.equal(loads.isCurrent(newer), true);
});

test("a superseded load is not claimed and must not send bytes", () => {
  const loads = new ViewerLoads();
  const older = loads.begin();
  const newer = loads.begin();
  assert.equal(loads.isLatest(older), false);
  assert.equal(loads.claim(older), false);
  assert.equal(loads.claim(newer), true);
  const load = loads.next();
  loads.finished();
  assert.equal(loads.isCurrent(load), true);
});

test("a newer load whose read failed does not stop an older load that read from sending", () => {
  const loads = new ViewerLoads();
  loads.begin();
  loads.next();
  loads.finished();
  const older = loads.begin(); // read the new bytes, now reading their store
  const failed = loads.begin();
  assert.equal(loads.abandon(failed), false);
  assert.equal(loads.claim(older), true, "the file is the older load's now");
  const delivered = loads.next();
  loads.finished();
  assert.equal(loads.isCurrent(delivered), true);
});

test("a failed attempt between two reads does not hide the newest one", () => {
  const loads = new ViewerLoads();
  const oldest = loads.begin();
  const failed = loads.begin();
  const newest = loads.begin();
  loads.abandon(failed);
  assert.equal(loads.claim(oldest), false);
  assert.equal(loads.claim(newest), true);
});

test("an older load cannot send after a newer one did", () => {
  const loads = new ViewerLoads();
  const older = loads.begin();
  const newer = loads.begin();
  assert.equal(loads.claim(newer), true);
  loads.next();
  loads.finished();
  const failed = loads.begin();
  loads.abandon(failed);
  assert.equal(loads.claim(older), false);
});

test("a load that is sent ends the loading of the older ones it dropped", () => {
  const loads = new ViewerLoads();
  loads.begin();
  loads.next();
  loads.finished();
  const older = loads.begin(); // still reading the annotation store
  const newer = loads.begin();
  assert.equal(loads.claim(newer), true);
  const sent = loads.next();
  loads.finished();
  assert.equal(loads.isCurrent(sent), true, "the older load never sends");
  assert.equal(loads.claim(older), false);
  assert.equal(loads.isCurrent(sent), true);
});

test("a load that replaces the older ones supersedes them even when its read fails", () => {
  const loads = new ViewerLoads();
  loads.begin();
  loads.next();
  loads.finished();
  const older = loads.begin(); // read the file Keep mine then overwrote
  const replacing = loads.begin(true);
  assert.equal(loads.abandon(replacing), true, "the viewer goes on as it is");
  assert.equal(loads.isCurrent(1), true);
  assert.equal(loads.claim(older), false, "the overwritten bytes never go out");
  assert.equal(loads.isCurrent(1), true);
});

test("a load that replaces the older ones, once sent, leaves a later failure to the usual rule", () => {
  const loads = new ViewerLoads();
  loads.begin();
  loads.next();
  loads.finished();
  const older = loads.begin();
  const replacing = loads.begin(true);
  assert.equal(loads.claim(replacing), true);
  loads.next();
  loads.finished();
  const failed = loads.begin();
  assert.equal(loads.abandon(failed), true);
  assert.equal(loads.claim(older), false);
});

test("the last of several loads that fail to read ends the loading, whichever failed last", () => {
  const loads = new ViewerLoads();
  loads.begin();
  loads.next();
  loads.finished();
  const older = loads.begin();
  const newer = loads.begin();
  assert.equal(
    loads.abandon(newer),
    false,
    "the older one is still on its way",
  );
  assert.equal(
    loads.abandon(older),
    true,
    "nothing is left to end the loading",
  );
  assert.equal(loads.isCurrent(1), true);
});

test("the last load to fail ends the loading even when a replacing load was among them", () => {
  const loads = new ViewerLoads();
  loads.begin();
  loads.next();
  loads.finished();
  const replacing = loads.begin(true);
  const newest = loads.begin();
  assert.equal(loads.abandon(newest), false);
  assert.equal(loads.abandon(replacing), true);
  assert.equal(loads.isCurrent(1), true);
});

test("a load already dropped does not end the loading of the one that replaced it", () => {
  const loads = new ViewerLoads();
  loads.begin();
  loads.next();
  loads.finished();
  const older = loads.begin();
  loads.begin(true);
  assert.equal(loads.abandon(older), false);
  assert.equal(
    loads.isCurrent(1),
    false,
    "the replacing load is still reading",
  );
});

test("the viewer is open for the load it reported a view of; a failed reload keeps that, a sent one ends it", () => {
  const loads = new ViewerLoads();
  assert.equal(loads.isOpen, false);
  loads.begin();
  loads.next();
  loads.finished();
  assert.equal(loads.isOpen, false, "sent, but no view reported yet");
  loads.viewReported();
  assert.equal(loads.isOpen, true);
  const failed = loads.begin();
  assert.equal(loads.isOpen, true, "reading the file changes nothing");
  assert.equal(loads.abandon(failed), true);
  assert.equal(loads.isOpen, true, "the viewer still shows the PDF it opened");
  loads.begin();
  loads.next();
  loads.finished();
  assert.equal(loads.isOpen, false, "new bytes: open again once it reports");
});
