import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { bindDiagramInspector } from "../../../src/plugins/diagrams/diagram-dialog";
import { inspectImage } from "../../../src/plugins/embeds/image-dialog";
import {
  INSPECT_VIEW_CLOSED,
  INSPECT_VIEW_OPENED,
} from "../../../src/webview/ui/inspect-view";

const DIAGRAM = `<section class="hybrid-block hybrid-diagram"><div class="markdown-rendered"><pre data-fence="mermaid"><svg viewBox="0 0 400 100"><g><rect></rect></g></svg></pre></div></section>`;

// jsdom accepts only its own AbortSignal in addEventListener.
const GLOBALS = [
  "document",
  "window",
  "Element",
  "HTMLElement",
  "AbortController",
  "CustomEvent",
  "getComputedStyle",
  "ResizeObserver",
] as const;

/** A page where every Inspect view's opening and closing is recorded. */
function inPage(
  run: (page: { window: JSDOM["window"]; seen: string[] }) => void,
): void {
  const dom = new JSDOM(`<!doctype html><body>${DIAGRAM}</body>`);
  const globals = globalThis as Record<string, unknown>;
  const previous = GLOBALS.map((name) => globals[name]);
  for (const name of GLOBALS) {
    globals[name] =
      name === "window" ? dom.window : (dom.window as never)[name];
  }
  // jsdom has no layout observers or modal dialogs.
  globals.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  const dialog = dom.window.HTMLDialogElement.prototype;
  dialog.showModal ??= function showModal() {
    this.setAttribute("open", "");
  };
  dialog.close ??= function close() {
    this.removeAttribute("open");
  };
  const seen: string[] = [];
  dom.window.document.addEventListener(INSPECT_VIEW_OPENED, () =>
    seen.push("opened"),
  );
  dom.window.document.addEventListener(INSPECT_VIEW_CLOSED, () =>
    seen.push("closed"),
  );
  try {
    run({ window: dom.window, seen });
  } finally {
    GLOBALS.forEach((name, index) => {
      globals[name] = previous[index];
    });
  }
}

function diagramInspector(window: JSDOM["window"]) {
  const controller = new window.AbortController();
  const host = window.document.querySelector("pre") as HTMLElement;
  const inspect = bindDiagramInspector(host, controller.signal)!;
  return { inspect, controller, window };
}

function dialogOf(window: JSDOM["window"]): HTMLDialogElement {
  return window.document.querySelector("dialog")!;
}

function button(window: JSDOM["window"], label: string): HTMLButtonElement {
  return [...window.document.querySelectorAll("dialog button")].find(
    (candidate) => candidate.textContent === label,
  ) as HTMLButtonElement;
}

test("a diagram's Inspect announces its dialog open, and Close announces it closed", () => {
  inPage(({ window, seen }) => {
    const { inspect } = diagramInspector(window);
    assert.deepEqual(seen, []);
    inspect.click();
    assert.deepEqual(seen, ["opened"]);
    button(window, "Close").click();
    assert.deepEqual(seen, ["opened", "closed"]);
  });
});

test("Escape, a click on the backdrop and the note closing each announce the diagram dialog closed once", () => {
  inPage(({ window, seen }) => {
    const first = diagramInspector(window);
    first.inspect.click();
    dialogOf(window).dispatchEvent(
      new window.Event("cancel", { cancelable: true }),
    );
    assert.deepEqual(seen, ["opened", "closed"]);

    first.inspect.click();
    dialogOf(window).click();
    assert.deepEqual(seen, ["opened", "closed", "opened", "closed"]);

    first.inspect.click();
    first.controller.abort();
    assert.deepEqual(seen.slice(4), ["opened", "closed"]);
    assert.equal(window.document.querySelector("dialog"), null);
  });
});

test("an Inspect click while the dialog is open announces nothing more", () => {
  inPage(({ window, seen }) => {
    const { inspect } = diagramInspector(window);
    inspect.click();
    inspect.click();
    assert.deepEqual(seen, ["opened"]);
  });
});

function imageInspector(window: JSDOM["window"], openFile = () => {}) {
  const trigger = window.document.createElement("button");
  window.document.body.append(trigger);
  const stop = inspectImage(
    trigger,
    "https://example.test/a.png",
    "a.png",
    openFile,
  );
  return { trigger, stop };
}

test("an image's Inspect announces its dialog open, and Close announces it closed", () => {
  inPage(({ window, seen }) => {
    const { trigger } = imageInspector(window);
    trigger.click();
    assert.deepEqual(seen, ["opened"]);
    button(window, "Close").click();
    assert.deepEqual(seen, ["opened", "closed"]);
  });
});

test("Open image file, Escape and the note closing each announce the image dialog closed", () => {
  inPage(({ window, seen }) => {
    let opened = 0;
    const { trigger, stop } = imageInspector(window, () => (opened += 1));
    trigger.click();
    button(window, "Open image file").click();
    assert.equal(opened, 1);
    assert.deepEqual(seen, ["opened", "closed"]);

    trigger.click();
    dialogOf(window).dispatchEvent(
      new window.Event("cancel", { cancelable: true }),
    );
    assert.deepEqual(seen.slice(2), ["opened", "closed"]);

    trigger.click();
    stop();
    assert.deepEqual(seen.slice(4), ["opened", "closed"]);
  });
});
