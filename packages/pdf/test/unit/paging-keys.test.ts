import assert from "node:assert/strict";
import { test } from "node:test";
import {
  keyMove,
  swappedArrow,
  type KeyContext,
  type Modifiers,
} from "../../src/shared/paging-keys";

const view = (
  patch: Omit<Partial<KeyContext>, "room"> & {
    room?: Partial<KeyContext["room"]>;
  } = {},
): KeyContext => ({
  mode: "continuous",
  direction: "vertical",
  width: 800,
  height: 600,
  overflowsX: false,
  ...patch,
  room: { left: 0, right: 0, up: 0, down: 0, ...patch.room },
});

test("arrows pan while there is room, at most the room left", () => {
  assert.deepEqual(
    keyMove("ArrowRight", view({ overflowsX: true, room: { right: 500 } })),
    { type: "pan", x: 40, y: 0 },
  );
  assert.deepEqual(
    keyMove("ArrowRight", view({ overflowsX: true, room: { right: 10 } })),
    { type: "pan", x: 10, y: 0 },
  );
  assert.deepEqual(
    keyMove("ArrowLeft", view({ overflowsX: true, room: { left: 500 } })),
    { type: "pan", x: -40, y: 0 },
  );
  assert.deepEqual(keyMove("ArrowDown", view({ room: { down: 500 } })), {
    type: "pan",
    x: 0,
    y: 40,
  });
  assert.deepEqual(keyMove("ArrowUp", view({ room: { up: 500 } })), {
    type: "pan",
    x: 0,
    y: -40,
  });
});

test("Left/Right turn the page when the page fits across or pages are single, never on a zoomed continuous page", () => {
  assert.deepEqual(keyMove("ArrowRight", view()), { type: "page", delta: 1 });
  assert.deepEqual(keyMove("ArrowLeft", view()), { type: "page", delta: -1 });
  assert.equal(keyMove("ArrowRight", view({ overflowsX: true })), undefined);
  assert.deepEqual(
    keyMove("ArrowRight", view({ mode: "paged", overflowsX: true })),
    { type: "page", delta: 1 },
  );
  // Horizontal continuous: along the reading direction, stopping at the end.
  assert.deepEqual(
    keyMove(
      "ArrowRight",
      view({ direction: "horizontal", overflowsX: true, room: { right: 900 } }),
    ),
    { type: "pan", x: 40, y: 0 },
  );
  assert.equal(
    keyMove("ArrowRight", view({ direction: "horizontal", overflowsX: true })),
    undefined,
  );
});

test("Up/Down turn the page only in paged mode, out of room", () => {
  assert.equal(keyMove("ArrowDown", view()), undefined);
  assert.deepEqual(keyMove("ArrowDown", view({ mode: "paged" })), {
    type: "page",
    delta: 1,
  });
  assert.deepEqual(keyMove("ArrowUp", view({ mode: "paged" })), {
    type: "page",
    delta: -1,
  });
});

test("PageDown/PageUp pan a screen along the reading direction, then turn the page in paged mode", () => {
  assert.deepEqual(keyMove("PageDown", view({ room: { down: 5000 } })), {
    type: "pan",
    x: 0,
    y: 525,
  });
  assert.deepEqual(keyMove("PageUp", view({ room: { up: 100 } })), {
    type: "pan",
    x: 0,
    y: -100,
  });
  assert.deepEqual(
    keyMove(
      "PageDown",
      view({ direction: "horizontal", room: { right: 5000 } }),
    ),
    { type: "pan", x: 700, y: 0 },
  );
  assert.deepEqual(keyMove("PageDown", view({ mode: "paged" })), {
    type: "page",
    delta: 1,
  });
  assert.deepEqual(keyMove("PageUp", view({ mode: "paged" })), {
    type: "page",
    delta: -1,
  });
  assert.equal(keyMove("PageDown", view()), undefined);
  assert.equal(keyMove("Tab", view()), undefined);
});

test("Home and End go to the first and the last page", () => {
  assert.deepEqual(keyMove("Home", view()), { type: "end", delta: -1 });
  assert.deepEqual(keyMove("End", view({ mode: "paged" })), {
    type: "end",
    delta: 1,
  });
});

const keys = (modifiers: Partial<Modifiers> = {}): Modifiers => ({
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...modifiers,
});

test("with arrowsKeepPlace, plain Left/Right turn the page keeping the place", () => {
  for (const mac of [true, false]) {
    assert.deepEqual(swappedArrow("ArrowLeft", keys(), mac), {
      type: "keepPlace",
      delta: -1,
    });
    assert.deepEqual(swappedArrow("ArrowRight", keys(), mac), {
      type: "keepPlace",
      delta: 1,
    });
  }
});

test("with arrowsKeepPlace, ⌥Left/Right (Ctrl+Alt off macOS) do what the plain keys do by default", () => {
  assert.deepEqual(swappedArrow("ArrowRight", keys({ altKey: true }), true), {
    type: "usual",
  });
  assert.deepEqual(
    swappedArrow("ArrowLeft", keys({ altKey: true, ctrlKey: true }), false),
    { type: "usual" },
  );
  // Plain Alt+Left/Right stay VS Code's Go Back / Forward off macOS.
  assert.equal(
    swappedArrow("ArrowLeft", keys({ altKey: true }), false),
    undefined,
  );
  assert.equal(
    swappedArrow("ArrowLeft", keys({ altKey: true, ctrlKey: true }), true),
    undefined,
  );
});

test("arrowsKeepPlace leaves Up/Down, Page keys and other modifiers alone", () => {
  for (const key of ["ArrowUp", "ArrowDown", "PageDown", "Home"]) {
    assert.equal(swappedArrow(key, keys(), true), undefined);
  }
  for (const modifiers of [
    { shiftKey: true },
    { metaKey: true },
    { ctrlKey: true },
    { altKey: true, shiftKey: true },
  ]) {
    assert.equal(swappedArrow("ArrowRight", keys(modifiers), true), undefined);
  }
});
