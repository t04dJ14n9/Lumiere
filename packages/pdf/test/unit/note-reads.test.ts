import test from "node:test";
import assert from "node:assert/strict";
import { NoteReads } from "../../src/extension/plugins/pdfBacklinks/note-reads";

/** A read that finishes when the test says so, counting reads in flight. */
function gatedJob(
  state: { active: number; peak: number; started: string[] },
  key: string,
) {
  const gate: { open?: () => void } = {};
  const finished = new Promise<void>((resolve) => {
    gate.open = resolve;
  });
  return {
    open: gate.open!,
    job: async () => {
      state.started.push(key);
      state.active += 1;
      state.peak = Math.max(state.peak, state.active);
      await finished;
      state.active -= 1;
      return true;
    },
  };
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

test("a burst of change events never has more reads in flight than the limit", async () => {
  const reads = new NoteReads(3);
  const state = { active: 0, peak: 0, started: [] as string[] };
  const gates = Array.from({ length: 20 }, (_, index) =>
    gatedJob(state, `note-${index}`),
  );
  const results = gates.map((gate, index) =>
    reads.read(`note-${index}`, gate.job),
  );
  await tick();
  assert.equal(state.active, 3, "the first reads fill the limit");
  assert.equal(state.started.length, 3);
  for (const gate of gates) {
    gate.open();
    await tick();
  }
  assert.deepEqual(await Promise.all(results), Array(20).fill(true));
  assert.equal(state.peak, 3);
  assert.equal(state.started.length, 20, "every queued note is read once");
});

test("a note waiting for its turn is read once however many events name it", async () => {
  const reads = new NoteReads(1);
  const state = { active: 0, peak: 0, started: [] as string[] };
  const blocker = gatedJob(state, "blocker");
  const first = reads.read("blocker", blocker.job);
  let runs = 0;
  const repeated = Array.from({ length: 5 }, () =>
    reads.read("note", async () => {
      runs += 1;
      return true;
    }),
  );
  blocker.open();
  await first;
  assert.deepEqual(await Promise.all(repeated), [true, true, true, true, true]);
  assert.equal(runs, 1);
});

test("a change during a read is read again, not shared with the read in flight", async () => {
  const reads = new NoteReads(2);
  const state = { active: 0, peak: 0, started: [] as string[] };
  const first = gatedJob(state, "note");
  const inFlight = reads.read("note", first.job);
  await tick();
  const second = gatedJob(state, "note");
  const later = reads.read("note", second.job);
  first.open();
  assert.equal(await inFlight, true);
  await tick();
  assert.deepEqual(
    state.started,
    ["note", "note"],
    "the later change starts its own read",
  );
  second.open();
  assert.equal(await later, true);
});

test("a read that fails counts as unchanged and frees its slot", async () => {
  const reads = new NoteReads(1);
  const failed = reads.read("broken", async () => {
    throw new Error("gone");
  });
  const next = reads.read("next", async () => true);
  assert.equal(await failed, false);
  assert.equal(await next, true);
});

test("stopping resolves the reads not yet started as unchanged, without running them", async () => {
  const reads = new NoteReads(1);
  const state = { active: 0, peak: 0, started: [] as string[] };
  const running = gatedJob(state, "running");
  const inFlight = reads.read("running", running.job);
  let ran = false;
  const waiting = reads.read("waiting", async () => {
    ran = true;
    return true;
  });
  reads.stop();
  assert.equal(await waiting, false);
  running.open();
  assert.equal(await inFlight, true, "a read in flight finishes");
  assert.equal(ran, false);
  assert.equal(
    await reads.read("after", async () => true),
    false,
    "a stopped queue reads nothing more",
  );
});
