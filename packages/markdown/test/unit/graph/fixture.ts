import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import type { Disposer } from "@workshop/core";
import { graphHost } from "../../../src/plugins/graph/host";
import { protocol } from "../../../src/plugins/graph/protocol";
import { unpackDrawing } from "../../../src/plugins/graph/columns";
import type { GraphSnapshot } from "../../../src/plugins/graph/snapshot";
import { provideHostServices } from "../../../src/shared/host";
import type { HostServices, VSCodianPanel } from "../../../src/shared/host";
import { contributionId } from "../../../src/shared/setting-schema";
import { Endpoint } from "../../../src/shared/rpc/endpoint";
import type { Clock, Transport } from "../../../src/shared/rpc/endpoint";
import { fakeHost } from "../../support/vscode-fake";
import type { InspectLayout } from "../../../src/plugins/inspectLayout/api";
import { rpcMeter } from "../../../src/plugins/inspectLayout/meter";
import { memoryVaults, uriOf } from "../views/fakes";

export const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * Wait for a state the host reaches in its own time. It builds a drawing in
 * slices, yielding through timers, so no number of turns is sure to be enough.
 */
export async function until(isReached: () => boolean): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!isReached()) {
    assert.ok(Date.now() < deadline, "the state was never reached");
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

const clock: Clock = {
  after(ms, callback) {
    const timer = setTimeout(callback, ms);
    return () => clearTimeout(timer);
  },
};

/** Listeners a panel holds, so a test can see which ones were released. */
class ListenerSet<T> {
  readonly live = new Set<T>();
  add(listener: T): Disposer {
    this.live.add(listener);
    return () => {
      this.live.delete(listener);
    };
  }
}

/** A webview panel whose page is a second RPC endpoint, as the graph's script is. */
type Drawn = Omit<GraphSnapshot, "nodes" | "edges"> &
  ReturnType<typeof unpackDrawing>;

export function fakeGraphPanel() {
  const toWebview = new ListenerSet<(message: unknown) => void>();
  const toHost = new ListenerSet<(message: unknown) => void>();
  const visibility = new ListenerSet<(visible: boolean) => void>();
  const disposal = new ListenerSet<() => void>();
  const deliver = (
    listeners: Set<(message: unknown) => void>,
    message: unknown,
  ) =>
    setImmediate(() => {
      for (const listener of listeners) {
        listener(structuredClone(message));
      }
    });
  let disposed = false;
  const panel: VSCodianPanel = {
    reveal() {},
    setTitle() {},
    visible: true,
    onDidChangeVisibility: (listener) => visibility.add(listener),
    onDispose: (listener) => disposal.add(listener),
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const listener of [...disposal.live]) {
        listener();
      }
    },
    webview: {
      cspSource: "test:",
      asset: (relative) => relative,
      setHTML() {},
      post: (message) => deliver(toWebview.live, message),
      onMessage: (listener) => toHost.add(listener),
    },
  };
  const transport: Transport = {
    send: (message) => deliver(toHost.live, message),
    listen: (receive) => toWebview.add(receive),
  };
  const page = new Endpoint(transport, clock, undefined, { session: "page" });
  // As the page reads them: the columns of each message as dots and lines.
  const snapshots: Drawn[] = [];
  page.on(protocol, "snapshot", (snapshot) => {
    const message = snapshot as GraphSnapshot;
    snapshots.push({ ...message, ...unpackDrawing(message) });
  });
  return {
    panel,
    page,
    snapshots,
    /** Listeners still registered on this panel by the host. */
    listeners: () =>
      visibility.live.size + disposal.live.size + toHost.live.size,
  };
}

export type FakeGraphPanel = ReturnType<typeof fakeGraphPanel>;

/** The drawing that answers `ask`, once it has reached the page. */
export async function nextDrawing(
  panel: FakeGraphPanel,
  ask: () => Promise<unknown>,
) {
  const seen = panel.snapshots.length;
  await ask();
  await until(() => panel.snapshots.length > seen);
  return panel.snapshots.at(-1)!;
}

export const VIEW = {
  mode: "global" as const,
  depth: 1,
  colorBy: "type" as const,
  filters: {
    types: [],
    tags: [],
    folders: [],
    text: "",
    existingOnly: false,
    showOrphans: true,
  },
  saved: false,
};

/** The graph plugin over one in-memory vault, with each opened panel recorded. */
export async function graphFixture(
  notes: Record<string, string>,
  layout: InspectLayout = { open: () => () => {}, meterOver: rpcMeter },
  /** Changes the fake host before the plugin starts, as a test of its listeners needs. */
  configureHost: (host: HostServices) => void = () => {},
) {
  const memory = memoryVaults(notes);
  const panels: FakeGraphPanel[] = [];
  const commands = new Map<string, (...args: unknown[]) => unknown>();
  const host = fakeHost({
    hostCommands: {
      register(id, run) {
        commands.set(id, run);
        return () => {
          commands.delete(id);
        };
      },
    },
    views: {
      panel() {
        const created = fakeGraphPanel();
        panels.push(created);
        return created.panel;
      },
    },
    activeEditor: { note: () => uriOf(Object.keys(notes)[0]!) },
  });
  configureHost(host);
  const root = createRoot({
    logger: { debug() {}, warn() {}, error() {} },
  });
  provideHostServices(root, host);
  root.provide("vaults", memory.vaults);
  root.provide("inspectLayout", layout);
  root.plugin(graphHost);
  await root.settled();
  return {
    root,
    panels,
    memory,
    /** Returns once the panel has its first drawing: none is then on its way. */
    async open(): Promise<FakeGraphPanel> {
      await commands.get(contributionId("graph.open"))!();
      await tick();
      const panel = panels.at(-1)!;
      await until(() => panel.snapshots.length > 0);
      return panel;
    },
    /** Choose Vault for Graph. The command returns while its picker is up. */
    async choose(): Promise<FakeGraphPanel> {
      commands.get(contributionId("graph.chooseVault"))!();
      await tick();
      return panels.at(-1)!;
    },
  };
}
