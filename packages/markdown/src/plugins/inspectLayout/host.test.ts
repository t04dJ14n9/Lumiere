import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import type { EditorPanel } from "../editor/api";
import type { InspectLayout } from "./api";
import { rpcPair } from "../../../test/support/rpc-pair";
import { LayoutScreen } from "../../../test/support/layout-screen";
import type { ScreenPart } from "../../../test/support/layout-screen";
import { serveViewSize } from "../../webview/ui/view-size";
import type { SizedWindow } from "../../webview/ui/view-size";
import { inspectLayoutHost } from "./host";
import { LAYOUT_PARTS } from "./parts";
import { protocol } from "./protocol";

const ALL_OPEN = { sideBar: true, auxiliaryBar: true, panel: true };

async function settle(): Promise<void> {
  for (let turn = 0; turn < 50; turn++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function openParts(screen: LayoutScreen): ScreenPart[] {
  return (Object.keys(screen.open) as ScreenPart[]).filter(
    (part) => screen.open[part],
  );
}

/** A note panel whose webview reports the screen's size, as VS Code would resize it. */
function notePanel(id: string, screen: LayoutScreen) {
  const pair = rpcPair();
  let reads = 0;
  const view = {
    get innerWidth() {
      reads += 1;
      return screen.size().width;
    },
    get innerHeight() {
      return screen.size().height;
    },
    addEventListener() {},
    removeEventListener() {},
  } as unknown as SizedWindow;
  serveViewSize(pair.client, view);
  const panel = { id, rpc: pair.host } as unknown as EditorPanel;
  return { panel, webview: pair.client, pair, asked: () => reads };
}

async function windowWith(screen: LayoutScreen) {
  const root = createRoot();
  const panels: EditorPanel[] = [];
  root.provide("editors", {
    all: () => panels,
    active: () => panels[0],
    capture: async () => {
      throw new Error("unused");
    },
    restore: async () => {},
  });
  root.provide("hostCommands", {
    register: () => () => {},
    execute: async (command: string) => screen.run(command),
  } as never);
  const host = root.plugin(inspectLayoutHost);
  await root.settled();
  const open = (panel: EditorPanel) => {
    panels.push(panel);
    root.emit("editor/opened", panel);
  };
  const close = (panel: EditorPanel) => {
    panels.splice(panels.indexOf(panel), 1);
    root.emit("editor/closed", panel);
  };
  return { root, host, open, close };
}

test("a note's Inspect view closes the parts and its closing opens them again", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { root, open } = await windowWith(screen);
  const note = notePanel("note", screen);
  open(note.panel);
  note.webview.notify(protocol, "opened", {});
  await settle();
  assert.deepEqual(openParts(screen), []);
  note.webview.notify(protocol, "closed", {});
  await settle();
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
  await root.dispose();
});

test("a panel that reports its view open twice counts it once", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { root, open } = await windowWith(screen);
  const note = notePanel("note", screen);
  open(note.panel);
  note.webview.notify(protocol, "opened", {});
  note.webview.notify(protocol, "opened", {});
  await settle();
  note.webview.notify(protocol, "closed", {});
  await settle();
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
  await root.dispose();
});

test("a close with no open view does nothing", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { root, open } = await windowWith(screen);
  const note = notePanel("note", screen);
  open(note.panel);
  note.webview.notify(protocol, "closed", {});
  await settle();
  assert.deepEqual(screen.commands, []);
  await root.dispose();
});

test("closing the note while its view is open opens the parts again, without asking its webview", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { root, open, close } = await windowWith(screen);
  const note = notePanel("note", screen);
  open(note.panel);
  note.webview.notify(protocol, "opened", {});
  await settle();
  // The reader had opened the side bar again; opening it must not close it.
  screen.open.sideBar = true;
  const asked = note.asked();
  close(note.panel);
  await settle();
  assert.equal(note.asked(), asked, "a closing note is not asked its size");
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
  assert.ok(!screen.commands.some((command) => command.includes("toggle")));
  await root.dispose();
});

test("a webview that starts over has no view open: its dialog is gone", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { root, open } = await windowWith(screen);
  const note = notePanel("note", screen);
  open(note.panel);
  note.webview.notify(protocol, "opened", {});
  await settle();
  root.emit("editor/ready", note.panel);
  await settle();
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
  await root.dispose();
});

test("two notes' views share one closing and one opening", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { root, open } = await windowWith(screen);
  const first = notePanel("first", screen);
  const second = notePanel("second", screen);
  open(first.panel);
  open(second.panel);
  first.webview.notify(protocol, "opened", {});
  await settle();
  second.webview.notify(protocol, "opened", {});
  await settle();
  const closes = LAYOUT_PARTS.map((part) => part.close);
  assert.deepEqual(screen.commands, closes);
  first.webview.notify(protocol, "closed", {});
  await settle();
  assert.deepEqual(openParts(screen), []);
  second.webview.notify(protocol, "closed", {});
  await settle();
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
  await root.dispose();
});

test("other plugins reach the same record through the inspectLayout service", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { root } = await windowWith(screen);
  let layout: InspectLayout | undefined;
  root.plugin({
    name: "graphLike",
    inject: { required: ["inspectLayout"] },
    apply(ctx) {
      layout = ctx.inspectLayout;
    },
  });
  await root.settled();
  assert.ok(layout);
  const finish = layout.open(screen.meter());
  await settle();
  assert.deepEqual(openParts(screen), []);
  finish();
  await settle();
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
  await root.dispose();
});
