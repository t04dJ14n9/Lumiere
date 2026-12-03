import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mock, test } from "node:test";
import { PdfViewerPanel } from "../../src/host/viewer/panel";
import { REFOCUS_CHECK_MS } from "../../src/host/viewer/panel-refocus";
import type { PdfFiles, PdfWebview } from "../../src/shared/host";
import type { HostMessage } from "../../src/shared/messages";
import { parseViewSettings } from "../../src/shared/view-settings";

/** The portable panel on a fake page and fake files: no VS Code. */
function open(files: Partial<PdfFiles> = {}) {
  const posted: HostMessage[] = [];
  const errors: string[] = [];
  const delivered: { size: number; load: number }[] = [];
  let receive: ((message: unknown) => unknown) | undefined;
  let html = "";
  let refocused = 0;
  const webview: PdfWebview = {
    cspSource: "'self'",
    asset: (name) => `/lumiere/pdf/viewer/${name}`,
    setHTML: (value) => {
      html = value;
    },
    post: (message) => posted.push(message),
    onMessage: (listener) => {
      receive = listener;
      return () => {
        receive = undefined;
      };
    },
    deliver: (bytes, load) => {
      delivered.push({ size: bytes.byteLength, load });
      return { url: `/lumiere/pdf/bytes?panel=p&load=${load}` };
    },
  };
  const panel = new PdfViewerPanel(
    "file:///papers/paper.pdf",
    webview,
    {
      files: {
        read: async () => new Uint8Array([37, 80, 68, 70]),
        watch: () => () => undefined,
        displayPath: () => "papers/paper.pdf",
        ...files,
      },
      error: (message) => errors.push(message),
      openExternal: async () => undefined,
      refocus: () => {
        refocused++;
      },
    },
    {
      toolbar: { mode: "chrome", dock: "bottom" },
      settings: parseViewSettings({}),
      position: undefined,
      savePosition: () => undefined,
      route: async () => undefined,
    },
  );
  return {
    panel,
    posted,
    errors,
    delivered,
    html: () => html,
    refocused: () => refocused,
    receive: (message: unknown) => receive?.(message),
  };
}

test("the page's files come from the host's asset URLs", () => {
  const { html } = open();
  assert.match(html(), /src="\/lumiere\/pdf\/viewer\/viewer\.js"/);
  assert.match(
    html(),
    /data-pdfium-wasm="\/lumiere\/pdf\/viewer\/embedpdf\.wasm"/,
  );
  assert.match(html(), /data-toolbar="chrome"/);
});

test("a load carries the bytes the way the host delivers them", async () => {
  const { posted, delivered, receive } = open();
  await receive({ type: "ready" });
  const load = posted.find((message) => message.type === "load");
  assert.ok(load && "url" in load);
  assert.equal(load.url, "/lumiere/pdf/bytes?panel=p&load=1");
  assert.equal("data" in load, false);
  assert.deepEqual(delivered, [{ size: 4, load: 1 }]);
});

test("a file that cannot be read is reported with its display path, and nothing loads", async () => {
  const { posted, errors, receive } = open({
    read: async () => {
      throw new Error("EACCES");
    },
  });
  await receive({ type: "ready" });
  assert.deepEqual(errors, ["Could not read papers/paper.pdf: Error: EACCES"]);
  assert.equal(
    posted.some((message) => message.type === "load"),
    false,
  );
});

test("a change on disk reloads once the writes settle, with the next load number", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let changed: (() => void) | undefined;
  let disk = new Uint8Array([37, 80, 68, 70]);
  const { posted, receive } = open({
    read: async () => disk,
    watch: (_uri, onChange) => {
      changed = onChange;
      return () => undefined;
    },
  });
  await receive({ type: "ready" });
  // Another program writes the file: the watcher fires twice as it settles.
  disk = new Uint8Array([37, 80, 68, 70, 45, 50]);
  changed?.();
  changed?.();
  t.mock.timers.tick(150);
  for (let tick = 0; tick < 5; tick++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  const loads = posted
    .filter((message) => message.type === "load")
    .map((message) => message.load);
  assert.deepEqual(loads, [1, 2]);
});

test("the panel's hash is that of the bytes the viewer was given, for the bookmark file they name", async () => {
  const { panel, receive } = open();
  assert.equal(panel.sha256, undefined);
  await receive({ type: "ready" });
  assert.equal(
    panel.sha256,
    createHash("sha256")
      .update(new Uint8Array([37, 80, 68, 70]))
      .digest("hex"),
  );
});

test("a page, the point of it and how far across it are sent as a deliberate jump once the viewer has the PDF", async () => {
  const { panel, posted, receive } = open();
  // Asked for before the PDF is open: held, and sent right after the bytes.
  panel.goTo({ page: 3 }, 120, 40);
  assert.equal(
    posted.some((message) => message.type === "goTo"),
    false,
  );
  await receive({ type: "ready" });
  const sent = posted.filter((message) => message.type === "goTo");
  assert.equal(sent.length, 1);
  assert.deepEqual(
    { ...sent[0], requestId: undefined },
    {
      type: "goTo",
      location: { page: 3 },
      top: 120,
      left: 40,
      requestId: undefined,
    },
  );
  panel.goTo({ page: 5 });
  const [, second] = posted.filter((message) => message.type === "goTo");
  assert.equal(second?.type === "goTo" && second.left, undefined);
});

test("a view action asks VS Code once more for the keyboard when the page never says it got it", async (t) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => mock.timers.reset());
  const { panel, refocused } = open();
  panel.act({ action: "fitPage" });
  assert.equal(refocused(), 1);
  mock.timers.tick(REFOCUS_CHECK_MS);
  assert.equal(refocused(), 2);
  // Once: the second request goes through (see `refocus` in panel.ts).
  mock.timers.tick(REFOCUS_CHECK_MS * 4);
  assert.equal(refocused(), 2);
  panel.dispose();
});

test("a view action asks only once when the page says it has the keyboard, then or already", async (t) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => mock.timers.reset());
  const { panel, refocused, receive } = open();
  panel.act({ action: "fitPage" });
  await receive({ type: "focus", focused: true });
  mock.timers.tick(REFOCUS_CHECK_MS);
  assert.equal(refocused(), 1);
  // Still has it: a key-driven action asks once.
  panel.act({ action: "fitWidth" });
  mock.timers.tick(REFOCUS_CHECK_MS);
  assert.equal(refocused(), 2);
  // Lost it, and a new page starts without it.
  await receive({ type: "focus", focused: false });
  panel.act({ action: "fitPage" });
  mock.timers.tick(REFOCUS_CHECK_MS);
  assert.equal(refocused(), 4);
  await receive({ type: "focus", focused: true });
  await receive({ type: "ready" });
  panel.act({ action: "fitWidth" });
  mock.timers.tick(REFOCUS_CHECK_MS);
  assert.equal(refocused(), 6);
  panel.dispose();
});

test("Find leaves the keyboard in its own box: no refocus", (t) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => mock.timers.reset());
  const { panel, refocused } = open();
  panel.act({ action: "find" });
  mock.timers.tick(REFOCUS_CHECK_MS);
  assert.equal(refocused(), 0);
  panel.dispose();
});
