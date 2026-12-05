import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { announceInspectView, watchInspectViews } from "./inspect-view";

const GLOBALS = ["document", "CustomEvent"] as const;

function inPage(run: (document: Document) => void): void {
  const dom = new JSDOM("<!doctype html><body></body>");
  const globals = globalThis as Record<string, unknown>;
  const previous = GLOBALS.map((name) => globals[name]);
  for (const name of GLOBALS) {
    globals[name] = (dom.window as never)[name];
  }
  try {
    run(dom.window.document);
  } finally {
    GLOBALS.forEach((name, index) => {
      globals[name] = previous[index];
    });
  }
}

test("a view announces itself open, and its finish announces it closed, once", () => {
  inPage((document) => {
    const seen: string[] = [];
    const stop = watchInspectViews(document, {
      opened: () => seen.push("opened"),
      closed: () => seen.push("closed"),
    });
    const finish = announceInspectView({});
    finish();
    finish();
    stop();
    assert.deepEqual(seen, ["opened", "closed"]);
  });
});

test("opened fires for the first view and closed for the last of several", () => {
  inPage((document) => {
    const seen: string[] = [];
    watchInspectViews(document, {
      opened: () => seen.push("opened"),
      closed: () => seen.push("closed"),
    });
    const first = announceInspectView({});
    const second = announceInspectView({});
    first();
    assert.deepEqual(seen, ["opened"]);
    second();
    assert.deepEqual(seen, ["opened", "closed"]);
  });
});

test("a stopped watch hears nothing, and announcing with nobody watching is harmless", () => {
  inPage((document) => {
    const seen: string[] = [];
    const stop = watchInspectViews(document, {
      opened: () => seen.push("opened"),
      closed: () => seen.push("closed"),
    });
    stop();
    announceInspectView({})();
    assert.deepEqual(seen, []);
  });
});

test("outside a page there is nothing to tell", () => {
  const globals = globalThis as Record<string, unknown>;
  const previous = globals.document;
  delete globals.document;
  try {
    assert.doesNotThrow(() => announceInspectView({})());
  } finally {
    globals.document = previous;
  }
});
