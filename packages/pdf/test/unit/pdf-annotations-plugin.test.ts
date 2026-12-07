import assert from "node:assert/strict";
import { test } from "node:test";
// First: the plugin imports 'vscode', which this points at the fake.
import "./support/install-fake-vscode";
import * as vscode from "./support/fake-vscode";
import { createRoot } from "@workshop/core";
import { pdfAnnotationsPlugin } from "../../src/extension/plugins/pdfAnnotations/plugin";

/** An editor with the four annotation events the plugin listens to, and a close. */
function fakePanel(viewId: string) {
  const live = new Set<string>();
  const event = (name: string) => () => {
    live.add(name);
    return new vscode.Disposable(() => live.delete(name));
  };
  const closed: (() => void)[] = [];
  return {
    viewId,
    uri: vscode.Uri.file(`/${viewId}.pdf`),
    live,
    webviewPanel: {
      onDidDispose: (listener: () => void) => {
        closed.push(listener);
        return new vscode.Disposable(() => {
          closed.splice(closed.indexOf(listener), 1);
        });
      },
    },
    onAnnotationConflict: event("conflict"),
    onAnnotationSaveFailed: event("failed"),
    onAnnotationExport: event("export"),
    onAnnotationEmbeddedEdit: event("embedded edit"),
    close: () => [...closed].forEach((listener) => listener()),
  };
}

type Panel = ReturnType<typeof fakePanel>;

async function start(open: Panel[]) {
  const root = createRoot({
    logger: { debug() {}, warn() {}, error() {} },
  });
  const opened: ((panel: Panel) => void)[] = [];
  root.provide("extensionContext", {} as never);
  root.provide("pdfPanels", {
    all: open,
    active: undefined,
    onDidOpen: (listener: (panel: Panel) => void) => {
      opened.push(listener);
      return new vscode.Disposable(() => undefined);
    },
  } as never);
  root.plugin(pdfAnnotationsPlugin);
  await root.settled();
  return { root, open: (panel: Panel) => opened.forEach((l) => l(panel)) };
}

const panelResources = (root: Awaited<ReturnType<typeof start>>["root"]) =>
  Object.keys(root.ledger.snapshot()["pdfAnnotations"] ?? {}).filter((kind) =>
    kind.startsWith("panel:"),
  );

test("a closed editor's annotation listeners are released then, not when the plugin stops", async () => {
  const first = fakePanel("first");
  const { root, open } = await start([first]);
  const second = fakePanel("second");
  open(second);
  assert.deepEqual(panelResources(root).sort(), [
    "panel:first",
    "panel:second",
  ]);
  assert.equal(first.live.size, 4);

  first.close();
  await root.settled();
  assert.deepEqual(panelResources(root), ["panel:second"]);
  assert.equal(first.live.size, 0, "the closed editor keeps no listener");
  assert.equal(second.live.size, 4, "the open one is untouched");

  // Many editors opened and closed in a session leave nothing behind.
  for (let n = 0; n < 20; n++) {
    const panel = fakePanel(`again-${n}`);
    open(panel);
    panel.close();
  }
  await root.settled();
  assert.deepEqual(panelResources(root), ["panel:second"]);

  await root.dispose();
  assert.equal(second.live.size, 0, "stopping the plugin releases the rest");
  assert.deepEqual(root.ledger.snapshot(), {});
});
