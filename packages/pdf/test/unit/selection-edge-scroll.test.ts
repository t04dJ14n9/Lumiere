import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EDGE_TURN_DWELL_MS,
  EDGE_TURN_REPEAT_MS,
  EDGE_ZONE_PX,
  SelectionEdgeScroller,
  edgePush,
  type EdgeInput,
} from "../../src/shared/selection-edge-scroll";

const size = { width: 800, height: 600 };

function input(
  pointer: { x: number; y: number },
  options: Partial<Omit<EdgeInput, "pointer">> & {
    back?: number;
    forward?: number;
  } = {},
): EdgeInput {
  return {
    pointer,
    view: {
      ...size,
      room: { back: options.back ?? 0, forward: options.forward ?? 0 },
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

test("a held edge scrolls while there is room, never past it", () => {
  const scroller = new SelectionEdgeScroller();
  const down = scroller.next(input({ x: 400, y: 650 }, { forward: 500 }), 0);
  assert.deepEqual(down, { type: "scroll", dx: 0, dy: 24 });
  const little = scroller.next(input({ x: 400, y: 650 }, { forward: 3 }), 16);
  assert.deepEqual(little, { type: "scroll", dx: 0, dy: 3 });
  const up = scroller.next(input({ x: 400, y: 0 }, { back: 100 }), 32);
  assert.equal(up.type, "scroll");
  assert.ok(up.type === "scroll" && up.dy < 0 && up.dx === 0);
});

test("scrolling is faster the deeper the pointer is held", () => {
  const scroller = new SelectionEdgeScroller();
  const shallow = scroller.next(input({ x: 400, y: 572 }, { forward: 500 }), 0);
  const deep = scroller.next(input({ x: 400, y: 596 }, { forward: 500 }), 0);
  assert.ok(shallow.type === "scroll" && deep.type === "scroll");
  assert.ok(shallow.dy < deep.dy);
});

test("page by page: the page turns only after a dwell at an edge with no room", () => {
  const scroller = new SelectionEdgeScroller();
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
  const scroller = new SelectionEdgeScroller();
  const atStart = input({ x: 400, y: 2 });
  scroller.next(atStart, 0);
  assert.deepEqual(scroller.next(atStart, EDGE_TURN_DWELL_MS), {
    type: "turn",
    delta: -1,
  });
});

test("leaving the edge restarts the dwell", () => {
  const scroller = new SelectionEdgeScroller();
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
  const scroller = new SelectionEdgeScroller();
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
  const scroller = new SelectionEdgeScroller();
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

test("continuous scrolling never turns a page at the document's end", () => {
  const scroller = new SelectionEdgeScroller();
  const atEnd = input({ x: 400, y: 598 }, { mode: "continuous" });
  scroller.next(atEnd, 0);
  assert.deepEqual(scroller.next(atEnd, 10 * EDGE_TURN_DWELL_MS), {
    type: "none",
  });
});
