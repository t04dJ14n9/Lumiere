/**
 * Plugin pdfLookUp, run as written against a fake VS Code and the real
 * `PanelLookUp`: Look Up goes by where the viewer runs, not by the extension
 * host's OS, which in a remote window is not the reader's.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import * as commandIds from "../../src/shared/command-ids";
import * as lookUp from "../../src/shared/look-up";
import { PanelLookUp } from "../../src/host/viewer/panel-look-up";
import type { HostMessage } from "../../src/shared/messages";
import { loadModule } from "./support/load-module";

type Listener<T> = (value: T) => void;
const nothing = { dispose: () => undefined };

interface FakePanel {
  lookUp: PanelLookUp;
  posted: HostMessage[];
}

function launch(options: { hostPlatform: string; setting?: boolean }) {
  let setting = options.setting ?? true;
  const opened: string[] = [];
  const commands = new Map<string, () => void>();
  let configurationChanged: Listener<{
    affectsConfiguration(key: string): boolean;
  }> = () => undefined;
  const vscode = {
    Uri: { parse: (value: string) => ({ toString: () => value }) },
    workspace: {
      getConfiguration: () => ({
        get: (_key: string, fallback: boolean) => setting ?? fallback,
      }),
      onDidChangeConfiguration: (listener: typeof configurationChanged) => {
        configurationChanged = listener;
        return nothing;
      },
    },
    env: {
      openExternal: async (uri: { toString(): string }) => {
        opened.push(uri.toString());
        return true;
      },
    },
    commands: {
      registerCommand: (id: string, run: () => void) => {
        commands.set(id, run);
        return nothing;
      },
    },
  };
  const { pdfLookUpPlugin } = loadModule(
    new URL("../../src/extension/plugins/pdfLookUp/plugin.ts", import.meta.url),
    {
      vscode,
      "../../../shared/look-up": lookUp,
      "../../../shared/command-ids": commandIds,
      "./manifest": { default: { id: "pdfLookUp" } },
    },
    { process: { platform: options.hostPlatform } },
  ) as { pdfLookUpPlugin: { apply(ctx: unknown): void } };

  const panels: FakePanel[] = [];
  const onOpen: Listener<FakePanel>[] = [];
  const onReportClient: Listener<FakePanel>[] = [];
  let handler:
    ((panel: FakePanel, message: unknown) => Promise<void>) | undefined;
  let active: FakePanel | undefined;
  const owned: { dispose(): void }[] = [];
  pdfLookUpPlugin.apply({
    pdfPanels: {
      all: panels,
      get active() {
        return active;
      },
      onDidOpen: (listener: Listener<FakePanel>) => {
        onOpen.push(listener);
        return nothing;
      },
      onDidReportClient: (listener: Listener<FakePanel>) => {
        onReportClient.push(listener);
        return nothing;
      },
      handle: (_type: string, listener: typeof handler) => {
        handler = listener;
        return nothing;
      },
    },
    own: (item: { dispose(): void }) => {
      owned.push(item);
      return item;
    },
  });
  return {
    opened,
    /** A viewer opens; its page has not said where it runs yet. */
    open(): FakePanel {
      const posted: HostMessage[] = [];
      const panel = {
        posted,
        lookUp: new PanelLookUp(
          (message) => posted.push(message),
          () => false,
        ),
      };
      panels.push(panel);
      active = panel;
      onOpen.forEach((listener) => listener(panel));
      return panel;
    },
    /** The viewer's page says whether it runs on macOS (`ready`). */
    report(panel: FakePanel, mac: boolean): void {
      panel.lookUp.reportClient(mac);
      onReportClient.forEach((listener) => listener(panel));
    },
    /** The viewer sends a Look Up message. */
    async message(
      panel: FakePanel,
      message: { word: string | null; open: boolean },
    ): Promise<void> {
      await handler?.(panel, { type: "lookUp", ...message });
    },
    runCommand: () => commands.get(commandIds.LOOK_UP_COMMAND_IDS.lookUp)?.(),
    changeSetting(value: boolean): void {
      setting = value;
      configurationChanged({
        affectsConfiguration: (key) => key === "vscodian.pdf.lookUp.enabled",
      });
    },
    stop: () => owned.forEach((item) => item.dispose()),
  };
}

const lookUps = (panel: FakePanel) =>
  panel.posted
    .filter((message) => message.type === "lookUp")
    .map((message) => (message as { enabled: boolean }).enabled);

test("in a remote window the viewer on a Mac gets Look Up although the host is Linux", async () => {
  const plugin = launch({ hostPlatform: "linux" });
  const panel = plugin.open();
  // Not yet known to be on a Mac: off.
  assert.equal(panel.lookUp.on, false);
  plugin.report(panel, true);
  assert.equal(panel.lookUp.on, true);
  assert.deepEqual(lookUps(panel), [false, true]);

  await plugin.message(panel, { word: "serendipity", open: true });
  assert.deepEqual(plugin.opened, ["dict://serendipity"]);

  plugin.runCommand();
  assert.equal(
    panel.posted.filter((message) => message.type === "lookUpRequest").length,
    1,
  );
});

test("a viewer that is not on macOS, on a host that is not either, gets nothing", async () => {
  for (const hostPlatform of ["linux", "win32"]) {
    const plugin = launch({ hostPlatform });
    const panel = plugin.open();
    plugin.report(panel, false);
    assert.equal(panel.lookUp.on, false, hostPlatform);
    await plugin.message(panel, { word: "word", open: true });
    plugin.runCommand();
    assert.deepEqual(plugin.opened, [], hostPlatform);
    assert.ok(
      !panel.posted.some((message) => message.type === "lookUpRequest"),
      hostPlatform,
    );
  }
});

test("a Mac host has Look Up before its viewer has said anything", async () => {
  const plugin = launch({ hostPlatform: "darwin" });
  const panel = plugin.open();
  assert.equal(panel.lookUp.on, true);
  await plugin.message(panel, { word: "word", open: true });
  assert.deepEqual(plugin.opened, ["dict://word"]);
});

test("the setting switches Look Up off and on again for viewers already open", async () => {
  const plugin = launch({ hostPlatform: "linux" });
  const panel = plugin.open();
  plugin.report(panel, true);
  plugin.changeSetting(false);
  assert.equal(panel.lookUp.on, false);
  await plugin.message(panel, { word: "word", open: true });
  assert.deepEqual(plugin.opened, []);
  plugin.changeSetting(true);
  assert.equal(panel.lookUp.on, true);
});

test("only a word to open is opened: no word, or a word that is only for the menu, opens nothing", async () => {
  const plugin = launch({ hostPlatform: "linux" });
  const panel = plugin.open();
  plugin.report(panel, true);
  await plugin.message(panel, { word: null, open: true });
  await plugin.message(panel, { word: "right-clicked", open: false });
  assert.deepEqual(plugin.opened, []);
  await plugin.message(panel, { word: "a b/c", open: true });
  assert.deepEqual(plugin.opened, ["dict://a%20b%2Fc"]);
});

test("the command asks only the active viewer, and each word opens from the message that carries it", async () => {
  const plugin = launch({ hostPlatform: "linux" });
  const first = plugin.open();
  plugin.report(first, true);
  const second = plugin.open();
  plugin.report(second, true);
  plugin.runCommand();
  const requests = (panel: FakePanel) =>
    panel.posted.filter((message) => message.type === "lookUpRequest").length;
  assert.equal(requests(first), 0);
  assert.equal(requests(second), 1);
  await plugin.message(first, { word: "attention", open: true });
  await plugin.message(second, { word: "transformer", open: true });
  assert.deepEqual(plugin.opened, ["dict://attention", "dict://transformer"]);
});

test("stopping the plugin turns Look Up off in every viewer", () => {
  const plugin = launch({ hostPlatform: "linux" });
  const panel = plugin.open();
  plugin.report(panel, true);
  plugin.stop();
  assert.equal(panel.lookUp.on, false);
  assert.equal(lookUps(panel).at(-1), false);
});
