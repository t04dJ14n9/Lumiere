import assert from "node:assert/strict";
import { test } from "node:test";
import {
  keyboardTaker,
  SETTLE_MS,
  type FocusWindow,
} from "../../src/webview/keyboard-taker";

/** A window whose focus the test sets, counting the page's own focus() calls. */
function fakeWindow(focused = false) {
  const listeners: (() => void)[] = [];
  const win = {
    focused,
    focusCalls: 0,
    document: { hasFocus: () => win.focused },
    focus() {
      win.focusCalls += 1;
    },
    addEventListener(_type: "focus", listener: () => void) {
      listeners.push(listener);
    },
    fireFocus() {
      win.focused = true;
      for (const listener of listeners) {
        listener();
      }
    },
  };
  return win;
}

/** A clock the test runs by hand. */
function clock() {
  let next: { run: () => void; ms: number } | undefined;
  return {
    schedule: (run: () => void, ms: number) => {
      next = { run, ms };
      return next;
    },
    unschedule: (handle: unknown) => {
      if (handle === next) {
        next = undefined;
      }
    },
    fire() {
      const due = next;
      next = undefined;
      if (due) {
        assert.equal(due.ms, SETTLE_MS);
        due.run();
      }
    },
    get pending() {
      return next !== undefined;
    },
  };
}

function setup() {
  const page = fakeWindow();
  const frame = fakeWindow();
  const time = clock();
  const taker = keyboardTaker(page, time.schedule, time.unschedule);
  return { page, frame, time, taker };
}

test("VS Code's late focus left the keyboard in its frame: the page takes it back", () => {
  const { page, frame, time, taker } = setup();
  taker.expect(frame);
  frame.focused = true; // the frame holds it, the page does not
  time.fire();
  assert.equal(page.focusCalls, 1);
});

test("the keyboard left the webview within the wait (Quick Open): the page leaves it there", () => {
  const { page, frame, time, taker } = setup();
  page.focused = true; // the page had it when "refocused" came
  taker.expect(frame);
  page.focused = false; // then the reader opened Quick Open: no focus event
  frame.focused = false;
  time.fire();
  assert.equal(page.focusCalls, 0);
});

test("the page got the keyboard meanwhile: nothing more is done", () => {
  const { page, frame, time, taker } = setup();
  taker.expect(frame);
  page.fireFocus();
  assert.equal(time.pending, false);
  frame.focused = true;
  page.focused = false;
  time.fire();
  assert.equal(page.focusCalls, 0);
});

test("a frame the page cannot reach, or none, takes nothing", () => {
  const { page, time, taker } = setup();
  taker.expect(null);
  assert.equal(time.pending, false);
  taker.expect(page);
  assert.equal(time.pending, false);
  const foreign = {
    get document(): FocusWindow["document"] {
      throw new DOMException("cross-origin", "SecurityError");
    },
  };
  taker.expect(foreign);
  time.fire();
  assert.equal(page.focusCalls, 0);
});
