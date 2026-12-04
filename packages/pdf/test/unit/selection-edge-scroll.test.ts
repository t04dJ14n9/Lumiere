import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EDGE_TURN_DWELL_MS,
  EDGE_TURN_REPEAT_MS,
  EDGE_ZONE_PX,
  SelectionEdgeScroller,
  edgePush,
  startOnce,
  type EdgeInput,
} from "../../src/shared/selection-edge-scroll";

const size = { width: 800, height: 600 };

/** A scroller whose drag began away from the edges, as most do. */
function armedScroller(): SelectionEdgeScroller {
  const scroller = new SelectionEdgeScroller();
  scroller.next(input({ x: 400, y: 300 }), 0);
  return scroller;
}

function input(
  pointer: { x: number; y: number },
  options: Partial<Omit<EdgeInput, "pointer">> & {
    back?: number;
    forward?: number;
    canTurn?: { back: boolean; forward: boolean };
  } = {},
): EdgeInput {
  return {
    pointer,
    view: {
      ...size,
      room: { back: options.back ?? 0, forward: options.forward ?? 0 },
      canTurn: options.canTurn ?? { back: true, forward: true },
    },
    mode: options.mode ?? "paged",
    direction: options.direction ?? "vertical",
  };
}

test("edgePush is zero in the middle and signed in the edge zones", () => {
  assert.equal(edgePush({ x: 400, y: 300 }, size, "vertical"), 0);
  assert.equal(edgePush({ x: 400, y: EDGE_ZONE_PX }, size, "vertical"), 0);
  assert.ok(edgePush({ x: 400, y: 5 }, size, "vertical") < 0);
  assert.ok(edgePush({ x: 400, y: 595 }, size, "vertical") > 0);
  // Past the viewer's edge the push keeps growing.
  assert.ok(
    edgePush({ x: 400, y: 700 }, size, "vertical") >
      edgePush({ x: 400, y: 599 }, size, "vertical"),
  );
});

test("edgePush reads the x axis when the pages run horizontally", () => {
  assert.equal(edgePush({ x: 400, y: 599 }, size, "horizontal"), 0);
  assert.ok(edgePush({ x: 795, y: 300 }, size, "horizontal") > 0);
  assert.ok(edgePush({ x: 3, y: 300 }, size, "horizontal") < 0);
});

test("a drag that starts in the edge zone, and stays there, does not scroll or turn", () => {
  const scroller = new SelectionEdgeScroller();
  const inZone = { x: 400, y: 590 };
  assert.equal(scroller.holds(inZone, size, "vertical"), false);
  assert.deepEqual(scroller.next(input(inZone, { forward: 500 }), 0), {
    type: "none",
  });
  // Along the line, still in the zone, and held for a long while.
  assert.deepEqual(
    scroller.next(input({ x: 600, y: 590 }, { forward: 500 }), 16),
    { type: "none" },
  );
  assert.deepEqual(
    scroller.next(input(inZone, { mode: "paged" }), 10 * EDGE_TURN_DWELL_MS),
    { type: "none" },
  );
});

test("a drag that starts in the zone scrolls once it has been out of it", () => {
  const scroller = new SelectionEdgeScroller();
  const inZone = { x: 400, y: 590 };
  scroller.next(input(inZone, { forward: 500 }), 0);
  scroller.next(input({ x: 400, y: 400 }, { forward: 500 }), 16);
  const back = scroller.next(input(inZone, { forward: 500 }), 32);
  assert.ok(back.type === "scroll" && back.dy > 0);
});

test("a drag that starts in the zone scrolls once it is past the view's edge", () => {
  const scroller = new SelectionEdgeScroller();
  scroller.next(input({ x: 400, y: 590 }, { forward: 500 }), 0);
  const past = scroller.next(input({ x: 400, y: 630 }, { forward: 500 }), 16);
  assert.ok(past.type === "scroll" && past.dy > 0);
  // Back inside the zone: it is armed for the rest of the drag.
  assert.equal(scroller.holds({ x: 400, y: 590 }, size, "vertical"), true);
});

test("a drag that starts in the leading zone is armed the same way", () => {
  const scroller = new SelectionEdgeScroller();
  assert.equal(scroller.holds({ x: 400, y: 10 }, size, "vertical"), false);
  assert.equal(scroller.holds({ x: 400, y: -20 }, size, "vertical"), true);
  const horizontal = new SelectionEdgeScroller();
  assert.equal(horizontal.holds({ x: 790, y: 300 }, size, "horizontal"), false);
  horizontal.holds({ x: 400, y: 300 }, size, "horizontal");
  assert.equal(horizontal.holds({ x: 790, y: 300 }, size, "horizontal"), true);
});

test("holds is false in the middle of the view even when armed", () => {
  const scroller = new SelectionEdgeScroller();
  assert.equal(scroller.holds({ x: 400, y: 300 }, size, "vertical"), false);
  assert.equal(scroller.holds({ x: 400, y: 599 }, size, "vertical"), true);
  assert.equal(scroller.holds({ x: 400, y: 300 }, size, "vertical"), false);
});

test("a held edge scrolls while there is room, never past it", () => {
  const scroller = armedScroller();
  const down = scroller.next(input({ x: 400, y: 650 }, { forward: 500 }), 0);
  assert.deepEqual(down, { type: "scroll", dx: 0, dy: 24 });
  const little = scroller.next(input({ x: 400, y: 650 }, { forward: 3 }), 16);
  assert.deepEqual(little, { type: "scroll", dx: 0, dy: 3 });
  const up = scroller.next(input({ x: 400, y: 0 }, { back: 100 }), 32);
  assert.equal(up.type, "scroll");
  assert.ok(up.type === "scroll" && up.dy < 0 && up.dx === 0);
});

test("scrolling is faster the deeper the pointer is held", () => {
  const scroller = armedScroller();
  const shallow = scroller.next(
    input({ x: 400, y: 572 }, { forward: 500 }),
    16,
  );
  const deep = scroller.next(input({ x: 400, y: 596 }, { forward: 500 }), 32);
  assert.ok(shallow.type === "scroll" && deep.type === "scroll");
  assert.ok(shallow.dy < deep.dy);
});

test("page by page: the page turns only after a dwell at an edge with no room", () => {
  const scroller = armedScroller();
  const atEnd = input({ x: 400, y: 598 });
  assert.deepEqual(scroller.next(atEnd, 0), { type: "none" });
  assert.deepEqual(scroller.next(atEnd, EDGE_TURN_DWELL_MS - 1), {
    type: "none",
  });
  assert.deepEqual(scroller.next(atEnd, EDGE_TURN_DWELL_MS), {
    type: "turn",
    delta: 1,
  });
  // Held on, the next page turns only after the longer repeat wait.
  assert.deepEqual(scroller.next(atEnd, 2 * EDGE_TURN_DWELL_MS), {
    type: "none",
  });
  assert.deepEqual(
    scroller.next(atEnd, EDGE_TURN_DWELL_MS + EDGE_TURN_REPEAT_MS),
    {
      type: "turn",
      delta: 1,
    },
  );
});

test("page by page: the top edge turns back", () => {
  const scroller = armedScroller();
  const atStart = input({ x: 400, y: 2 });
  scroller.next(atStart, 0);
  assert.deepEqual(scroller.next(atStart, EDGE_TURN_DWELL_MS), {
    type: "turn",
    delta: -1,
  });
});

test("leaving the edge restarts the dwell", () => {
  const scroller = armedScroller();
  const atEnd = input({ x: 400, y: 598 });
  scroller.next(atEnd, 0);
  scroller.next(input({ x: 400, y: 300 }), 300);
  // Back at the edge at 400 ms: the dwell counts from there, not from 0.
  assert.deepEqual(scroller.next(atEnd, 400), { type: "none" });
  assert.deepEqual(scroller.next(atEnd, EDGE_TURN_DWELL_MS), { type: "none" });
  assert.deepEqual(scroller.next(atEnd, 400 + EDGE_TURN_DWELL_MS), {
    type: "turn",
    delta: 1,
  });
});

test("a Fit Width page scrolls to its end before the dwell starts", () => {
  const scroller = armedScroller();
  const atEnd = { x: 400, y: 598 };
  scroller.next(input(atEnd, { forward: 40 }), 0);
  scroller.next(input(atEnd, { forward: 20 }), 400);
  // Reached the page's end at 800 ms: the dwell counts from there.
  assert.deepEqual(scroller.next(input(atEnd), 800), { type: "none" });
  assert.deepEqual(scroller.next(input(atEnd), 800 + EDGE_TURN_DWELL_MS), {
    type: "turn",
    delta: 1,
  });
});

test("leaving the edge after a turn restores the short first dwell", () => {
  const scroller = armedScroller();
  const atEnd = input({ x: 400, y: 598 });
  scroller.next(atEnd, 0);
  scroller.next(atEnd, EDGE_TURN_DWELL_MS);
  scroller.next(input({ x: 400, y: 300 }), 500);
  scroller.next(atEnd, 600);
  assert.deepEqual(scroller.next(atEnd, 600 + EDGE_TURN_DWELL_MS), {
    type: "turn",
    delta: 1,
  });
});

test("after turning onto the last page, the opposite edge needs a fresh dwell", () => {
  const scroller = armedScroller();
  const bottom = { x: 400, y: 598 };
  const top = input({ x: 400, y: 2 });
  scroller.next(input(bottom), 0);
  assert.deepEqual(scroller.next(input(bottom), EDGE_TURN_DWELL_MS), {
    type: "turn",
    delta: 1,
  });
  assert.deepEqual(
    scroller.next(
      input(bottom, {
        canTurn: { back: true, forward: false },
      }),
      EDGE_TURN_DWELL_MS + 16,
    ),
    { type: "sleep" },
  );
  // While asleep the middle move is sampled but schedules no frame.
  scroller.holds({ x: 400, y: 300 }, size, "vertical");
  assert.deepEqual(scroller.next(top, 1500), { type: "none" });
  assert.deepEqual(scroller.next(top, 1500 + EDGE_TURN_DWELL_MS - 1), {
    type: "none",
  });
  assert.deepEqual(scroller.next(top, 1500 + EDGE_TURN_DWELL_MS), {
    type: "turn",
    delta: -1,
  });
});

test("a move straight to the opposite edge cannot inherit a partial dwell", () => {
  const scroller = armedScroller();
  scroller.next(input({ x: 400, y: 598 }), 0);
  const top = input({ x: 400, y: 2 });
  scroller.next(top, 400);
  assert.deepEqual(scroller.next(top, EDGE_TURN_DWELL_MS), { type: "none" });
  assert.deepEqual(scroller.next(top, 400 + EDGE_TURN_DWELL_MS), {
    type: "turn",
    delta: -1,
  });
});

test("continuous scrolling never turns a page at the document's end", () => {
  const scroller = armedScroller();
  const atEnd = input({ x: 400, y: 598 }, { mode: "continuous" });
  scroller.next(atEnd, 0);
  // Nowhere to go and nothing to wait for: it sleeps, and never turns.
  assert.deepEqual(scroller.next(atEnd, 10 * EDGE_TURN_DWELL_MS), {
    type: "sleep",
  });
});

/** The px a hold at the bottom edge scrolls in `ms`, one frame every `frameMs`. */
function scrolledOver(ms: number, frameMs: number): number {
  const scroller = armedScroller();
  const bottom = input({ x: 400, y: 599 }, { forward: 100_000 });
  let total = 0;
  for (let frame = 1; frame <= Math.round(ms / frameMs); frame += 1) {
    const action = scroller.next(bottom, frame * frameMs);
    total += action.type === "scroll" ? action.dy : 0;
  }
  return total;
}

test("the scroll speed is the same at 60, 120 and 144 Hz", () => {
  const at60 = scrolledOver(500, 1000 / 60);
  assert.ok(at60 > 600);
  for (const hertz of [120, 144]) {
    const scrolled = scrolledOver(500, 1000 / hertz);
    assert.ok(
      Math.abs(scrolled - at60) / at60 < 0.05,
      `${hertz} Hz scrolled ${scrolled}, 60 Hz ${at60}`,
    );
  }
});

test("a stalled frame scrolls no further than a short one", () => {
  const scroller = armedScroller();
  const bottom = input({ x: 400, y: 599 }, { forward: 100_000 });
  scroller.next(bottom, 16);
  const stalled = scroller.next(bottom, 16 + 5_000);
  assert.ok(stalled.type === "scroll" && stalled.dy < 100);
});

test("a still hold keeps scrolling over several view-lengths, with no pointer event", () => {
  const scroller = armedScroller();
  const bottom = input({ x: 400, y: 599 }, { forward: 100_000 });
  let total = 0;
  // Five seconds of frames at 60 Hz: far more than one view-length.
  for (let now = 16; now <= 5_000; now += 16) {
    const action = scroller.next(bottom, now);
    assert.equal(action.type, "scroll");
    total += action.type === "scroll" ? action.dy : 0;
  }
  assert.ok(total > 3 * size.height);
});

test("a still hold scrolls sideways over several view-lengths too", () => {
  const scroller = armedScroller();
  scroller.holds({ x: 400, y: 300 }, size, "horizontal");
  const right = input(
    { x: 799, y: 300 },
    { direction: "horizontal", forward: 100_000 },
  );
  let total = 0;
  for (let now = 16; now <= 5_000; now += 16) {
    const action = scroller.next(right, now);
    total += action.type === "scroll" ? action.dx : 0;
  }
  assert.ok(total > 3 * size.width);
});

test("page by page: a still hold keeps turning, one page at a time, at the repeat interval", () => {
  const scroller = armedScroller();
  const atEnd = input({ x: 400, y: 598 });
  const turns: number[] = [];
  for (let now = 0; now <= 6_000; now += 16) {
    if (scroller.next(atEnd, now).type === "turn") {
      turns.push(now);
    }
  }
  // The first after the dwell, then one every repeat interval.
  assert.equal(turns.length, 7);
  assert.ok(turns[0]! >= EDGE_TURN_DWELL_MS);
  assert.ok(turns[0]! < EDGE_TURN_DWELL_MS + 16);
  for (let at = 1; at < turns.length; at += 1) {
    const gap = turns[at]! - turns[at - 1]!;
    assert.ok(gap >= EDGE_TURN_REPEAT_MS && gap < EDGE_TURN_REPEAT_MS + 16);
  }
});

test("page by page: at the last page's bottom edge the loop sleeps instead of waiting to turn", () => {
  const scroller = armedScroller();
  const lastPage = input(
    { x: 400, y: 598 },
    { canTurn: { back: true, forward: false } },
  );
  for (let now = 0; now <= 3_000; now += 16) {
    assert.deepEqual(scroller.next(lastPage, now), { type: "sleep" });
  }
});

test("page by page: at the first page's top edge the loop sleeps instead of waiting to turn", () => {
  const scroller = armedScroller();
  const firstPage = input(
    { x: 400, y: 2 },
    { canTurn: { back: false, forward: true } },
  );
  for (let now = 0; now <= 3_000; now += 16) {
    assert.deepEqual(scroller.next(firstPage, now), { type: "sleep" });
  }
});

test("page by page: a page that cannot turn one way still turns the other", () => {
  const scroller = armedScroller();
  const firstPage = input(
    { x: 400, y: 598 },
    { canTurn: { back: false, forward: true } },
  );
  scroller.next(firstPage, 0);
  assert.deepEqual(scroller.next(firstPage, EDGE_TURN_DWELL_MS), {
    type: "turn",
    delta: 1,
  });
});

test("startOnce starts one load per key until it settles", async () => {
  const pending = new Set<number>();
  const finish = new Map<number, () => void>();
  let started = 0;
  const load = (key: number) => () => {
    started += 1;
    return new Promise<void>((resolve) => {
      finish.set(key, resolve);
    });
  };
  startOnce(pending, 7, load(7));
  startOnce(pending, 7, load(7));
  startOnce(pending, 7, load(7));
  assert.equal(started, 1);
  startOnce(pending, 8, load(8));
  assert.equal(started, 2);
  finish.get(7)!();
  await Promise.resolve();
  startOnce(pending, 7, load(7));
  assert.equal(started, 3);
});

test("startOnce frees the key when the load fails", async () => {
  const pending = new Set<number>();
  startOnce(pending, 1, () => Promise.reject(new Error("no text")));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(pending.size, 0);
});
