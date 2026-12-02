import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { ZoomWheel, type WheelZoom } from "./zoom-wheel";

type Listener = (event: WheelEvent) => void;

/** A wheel root that records which registrations are live, and how each was made. */
function fakeRoot() {
  const live: { listener: Listener; passive: boolean; signal: AbortSignal }[] =
    [];
  return {
    addEventListener(
      _type: "wheel",
      listener: Listener,
      options: { passive: boolean; signal: AbortSignal },
    ) {
      live.push({ listener, ...options });
    },
    /** Registrations not yet aborted. */
    get active() {
      return live.filter((entry) => !entry.signal.aborted);
    },
    /** Deliver an event to what is registered now, as a browser would. */
    wheel(init: { ctrlKey?: boolean; metaKey?: boolean; target?: unknown }) {
      const calls = { prevented: 0 };
      const event = {
        ctrlKey: false,
        metaKey: false,
        target: null,
        preventDefault: () => calls.prevented++,
        ...init,
      } as unknown as WheelEvent;
      for (const entry of this.active) {
        entry.listener(event);
      }
      return calls;
    },
  };
}

/** An element that is only a parent chain. */
function element(parentElement: unknown = null) {
  return { parentElement } as unknown as Element;
}

function setup() {
  const root = fakeRoot();
  const zoom = new ZoomWheel();
  const heard: WheelEvent[] = [];
  const host = element();
  const inner = element(host);
  const lifetime = new AbortController();
  const handle: WheelZoom = (event) => heard.push(event);
  zoom.register(host, handle, lifetime.signal);
  const stop = zoom.listen(root);
  return { root, zoom, heard, host, inner, lifetime, stop };
}

test("it listens passively until a zoom gesture begins", () => {
  const { root } = setup();
  assert.deepEqual(
    root.active.map((entry) => entry.passive),
    [true],
  );
});

test("a plain wheel over a zoomable element scrolls the note: not heard, not cancelled, still passive", () => {
  const { root, heard, inner } = setup();
  const calls = root.wheel({ target: inner });
  assert.equal(heard.length, 0);
  assert.equal(calls.prevented, 0);
  assert.deepEqual(
    root.active.map((entry) => entry.passive),
    [true],
  );
});

test("Ctrl or Cmd with the wheel over a zoomable element zooms it", () => {
  const { root, heard, inner } = setup();
  root.wheel({ ctrlKey: true, target: inner });
  root.wheel({ metaKey: true, target: inner });
  assert.equal(heard.length, 2);
});

test("a zoom gesture elsewhere is left alone and stays passive", () => {
  const { root, heard } = setup();
  const calls = root.wheel({ ctrlKey: true, target: element() });
  assert.equal(heard.length, 0);
  assert.equal(calls.prevented, 0);
  assert.equal(root.active[0]?.passive, true);
});

test("the first event of a gesture zooms but cannot be cancelled; the listener then becomes cancelable", () => {
  const { root, heard, inner } = setup();
  const first = root.wheel({ ctrlKey: true, target: inner });
  assert.equal(first.prevented, 0);
  assert.equal(heard.length, 1);
  assert.deepEqual(
    root.active.map((entry) => entry.passive),
    [false],
  );
  const second = root.wheel({ ctrlKey: true, target: inner });
  assert.equal(second.prevented, 1);
  assert.equal(heard.length, 2);
});

test("only the zoom gesture is cancelled: a plain wheel in the cancelable window is not", () => {
  const { root, inner } = setup();
  root.wheel({ ctrlKey: true, target: inner });
  const plain = root.wheel({ target: inner });
  assert.equal(plain.prevented, 0);
});

test("after the gesture pauses the listener is passive again", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { root, inner } = setup();
    root.wheel({ ctrlKey: true, target: inner });
    mock.timers.tick(200);
    root.wheel({ ctrlKey: true, target: inner });
    mock.timers.tick(200);
    assert.equal(root.active[0]?.passive, false);
    mock.timers.tick(100);
    assert.deepEqual(
      root.active.map((entry) => entry.passive),
      [true],
    );
  } finally {
    mock.timers.reset();
  }
});

test("a gesture over an element whose lifetime ended is not heard", () => {
  const { root, heard, inner, lifetime } = setup();
  lifetime.abort();
  root.wheel({ ctrlKey: true, target: inner });
  assert.equal(heard.length, 0);
});

test("stopping removes every registration, whichever kind it is", () => {
  const { root, inner, stop } = setup();
  root.wheel({ ctrlKey: true, target: inner });
  stop();
  assert.equal(root.active.length, 0);
});

test("the nearest zoomable element wins", () => {
  const root = fakeRoot();
  const zoom = new ZoomWheel();
  const heard: string[] = [];
  const outer = element();
  const nested = element(outer);
  const target = element(nested);
  const lifetime = new AbortController();
  zoom.register(outer, () => heard.push("outer"), lifetime.signal);
  zoom.register(nested, () => heard.push("nested"), lifetime.signal);
  zoom.listen(root);
  root.wheel({ ctrlKey: true, target });
  assert.deepEqual(heard, ["nested"]);
});
