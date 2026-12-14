import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { PdfViewerPanel } from "../../src/host/viewer/panel";
import type { ViewerPanelOptions } from "../../src/host/viewer/panel-types";
import type { PdfFiles, PdfWebview } from "../../src/shared/host";
import type { HostMessage } from "../../src/shared/messages";
import { parseViewSettings } from "../../src/shared/view-settings";

/** The portable panel on a fake page and fake files: no VS Code. */
function open(
  files: Partial<PdfFiles> = {},
  extra: Partial<ViewerPanelOptions> = {},
) {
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
      refocus: async () => {
        refocused++;
      },
    },
    {
      toolbar: { mode: "chrome", dock: "bottom" },
      settings: parseViewSettings({}),
      position: undefined,
      savePosition: () => undefined,
      route: async () => undefined,
      ...extra,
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
  await receive({ type: "ready", mac: false });
  const load = posted.find((message) => message.type === "load");
  assert.ok(load && "url" in load);
  assert.equal(load.url, "/lumiere/pdf/bytes?panel=p&load=1");
  assert.equal("data" in load, false);
  assert.deepEqual(delivered, [{ size: 4, load: 1 }]);
});

test("a ready message says whether the viewer runs on macOS, before the load it is answered with", async () => {
  const { panel, posted, receive } = open();
  assert.equal(panel.lookUp.clientIsMac, false);
  const heard: { mac: boolean; loaded: boolean }[] = [];
  panel.lookUp.onDidReportClient(() =>
    heard.push({
      mac: panel.lookUp.clientIsMac,
      loaded: posted.some((message) => message.type === "load"),
    }),
  );
  await receive({ type: "ready", mac: true });
  assert.equal(panel.lookUp.clientIsMac, true);
  // A new page says it again; the viewer may be on another machine's OS next time.
  await receive({ type: "ready", mac: false });
  assert.equal(panel.lookUp.clientIsMac, false);
  assert.deepEqual(heard, [
    { mac: true, loaded: false },
    { mac: false, loaded: true },
  ]);
});

test("Look Up is switched on in a viewer, and a page that opens later gets it back", async () => {
  const { panel, posted, receive } = open();
  const lookUps = () =>
    posted
      .filter((message) => message.type === "lookUp")
      .map((message) => (message as { enabled: boolean }).enabled);
  panel.lookUp.set(true);
  assert.equal(panel.lookUp.on, true);
  assert.deepEqual(lookUps(), [true]);
  // The page that loads next starts with Look Up off: the panel re-sends it.
  await receive({ type: "ready", mac: true });
  assert.deepEqual(lookUps(), [true, true]);
  const order = posted.map((message) => message.type);
  assert.ok(
    order.lastIndexOf("lookUp") > order.indexOf("load"),
    "after the load",
  );
  panel.lookUp.set(false);
  await receive({ type: "ready", mac: true });
  assert.deepEqual(lookUps(), [true, true, false]);
});

test("a Look Up request goes to the viewer only when Look Up is on and the PDF has loaded", async () => {
  const { panel, posted, receive } = open();
  const requests = () =>
    posted.filter((message) => message.type === "lookUpRequest").length;
  panel.lookUp.request();
  assert.equal(requests(), 0, "off");
  panel.lookUp.set(true);
  await receive({ type: "ready", mac: true });
  panel.lookUp.request();
  assert.equal(requests(), 1, "on and loaded");
  panel.lookUp.set(false);
  panel.lookUp.request();
  assert.equal(requests(), 1, "switched off again");
});

test("a file that cannot be read is reported with its display path, and nothing loads", async () => {
  const { posted, errors, receive } = open({
    read: async () => {
      throw new Error("EACCES");
    },
  });
  await receive({ type: "ready", mac: false });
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
  await receive({ type: "ready", mac: false });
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
  await receive({ type: "ready", mac: false });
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
  await receive({ type: "ready", mac: false });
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

test("a view action gives the keyboard back, then tells the page to make sure it has it", async () => {
  const { panel, posted, refocused } = open();
  panel.act({ action: "fitPage" });
  assert.equal(refocused(), 1);
  // Only once the host's refocus has settled: VS Code has focused the webview.
  assert.equal(
    posted.some((message) => message.type === "refocused"),
    false,
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    posted.filter((message) => message.type === "refocused").length,
    1,
  );
  // Find keeps the keyboard in its own box.
  panel.act({ action: "find" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(refocused(), 1);
  assert.equal(
    posted.filter((message) => message.type === "refocused").length,
    1,
  );
  panel.dispose();
});

test("the page colors the extension sets, the setting and the paper it makes, go to the viewer, and again to a viewer made anew", async () => {
  const { panel, posted, receive } = open();
  await receive({ type: "ready", mac: false });
  const sent = () => posted.filter((message) => message.type === "pageColors");
  // Before the extension says anything: Follow, on white paper.
  assert.deepEqual(sent().at(-1), {
    type: "pageColors",
    setting: "follow",
    effective: "normal",
  });
  panel.setPageColors({ setting: "follow", effective: "dark" });
  assert.deepEqual(sent().at(-1), {
    type: "pageColors",
    setting: "follow",
    effective: "dark",
  });
  panel.setPageColors({ setting: "normal", effective: "normal" });
  assert.deepEqual(panel.pageColors, {
    setting: "normal",
    effective: "normal",
  });
  await receive({ type: "ready", mac: false });
  assert.deepEqual(sent().at(-1), {
    type: "pageColors",
    setting: "normal",
    effective: "normal",
  });
});

test("a viewer message that is not well-formed changes nothing and is logged by its type alone", async () => {
  const logged: string[] = [];
  const routed: unknown[] = [];
  const { panel, errors, receive } = open(
    {},
    {
      log: (message) => logged.push(message),
      route: async (message) => void routed.push(message),
    },
  );
  await receive({ type: "ready", mac: false });
  const secret = "SECRET-PAYLOAD";
  for (const bad of [
    { type: "floatingDock", dock: secret },
    { type: "patch", version: "1", load: 1, patch: {} },
    { type: "openExternal", url: `javascript:${secret}` },
    { type: "constructor", note: secret },
    { type: "__proto__", note: secret },
    { type: secret },
    { nothing: secret },
    "ready",
    null,
  ]) {
    await receive(bad);
  }
  assert.deepEqual(routed, []);
  assert.deepEqual(errors, []);
  assert.equal(panel.view, undefined);
  assert.equal(logged.length, 9);
  assert.match(logged[0]!, /floatingDock/);
  assert.equal(logged.join("\n").includes(secret), false);
  // A message that is fine still goes through.
  await receive({ type: "toggleOutline" });
  assert.equal(routed.length, 1);
});
