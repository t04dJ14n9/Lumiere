import { createRoot } from "@workshop/core";
import { graphHost } from "../../../src/plugins/graph/host";
import type { LocalGraphOptions } from "../../../src/plugins/graph/local-options";
import { localProtocol } from "../../../src/plugins/graph/local-protocol";
import type { LocalSnapshot } from "../../../src/plugins/graph/local-snapshot";
import { LOCAL_GRAPH_VIEW } from "../../../src/plugins/graph/local-session";
import type { InspectLayout } from "../../../src/plugins/inspectLayout/api";
import type { Vaults } from "../../../src/plugins/vault/api";
import { provideHostServices } from "../../../src/shared/host";
import type { HostServices } from "../../../src/shared/host";
import { Endpoint } from "../../../src/shared/rpc/endpoint";
import { fakeViews, memoryVaults } from "../views/fakes";

export const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

export async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await tick();
  }
}

/** Longer than the pane's debounce. */
export async function pause(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 350));
  await settle();
}

const clock = {
  after(ms: number, callback: () => void) {
    const timer = setTimeout(callback, ms);
    return () => clearTimeout(timer);
  },
};

let pages = 0;

/**
 * The graph plugin over an in-memory vault, with the Local graph pane's
 * webview view and a page endpoint for each page VS Code would load.
 */
export async function localFixture(
  notes: Record<string, string>,
  options: {
    vaults?: Vaults;
    settings?: Record<string, unknown>;
    /** Changes the fake host before the plugin starts. */
    configureHost?: (host: HostServices) => void;
  } = {},
) {
  const memory = memoryVaults(notes);
  const fake = fakeViews(options.settings ?? {});
  let layoutUsed = 0;
  const layout: InspectLayout = {
    open: () => {
      layoutUsed += 1;
      return () => {};
    },
    meterOver: () => {
      layoutUsed += 1;
      return undefined as never;
    },
  };
  options.configureHost?.(fake.host);
  const root = createRoot({ logger: { debug() {}, warn() {}, error() {} } });
  provideHostServices(root, fake.host);
  root.provide("vaults", options.vaults ?? memory.vaults);
  root.provide("inspectLayout", layout);
  root.plugin(graphHost);
  await root.settled();

  /** VS Code shows the pane: its view resolves and the page loads. */
  function show() {
    const shown = fake.resolveWebviewView(LOCAL_GRAPH_VIEW);
    let page = connect(shown);
    return {
      shown,
      get page() {
        return page;
      },
      /** Collapse and expand: VS Code destroys the hidden page and loads a new one. */
      async reload(saved?: LocalGraphOptions) {
        shown.hide();
        await settle();
        shown.show();
        void page.endpoint.dispose();
        page = connect(shown);
        return ready(page, saved);
      },
    };
  }
  return {
    root,
    fake,
    memory,
    show,
    ready,
    layoutUsed: () => layoutUsed,
  };
}

/** A page: an RPC endpoint posting to the host and the drawings it received. */
function connect(
  shown: ReturnType<ReturnType<typeof fakeViews>["resolveWebviewView"]>,
) {
  const listeners = new Set<(message: unknown) => void>();
  shown.bare.webview.post = (message) => {
    setImmediate(() => {
      for (const listener of listeners) {
        listener(structuredClone(message));
      }
    });
  };
  const endpoint = new Endpoint(
    {
      send: (message) =>
        setImmediate(() => shown.send(structuredClone(message))),
      listen: (receive) => {
        listeners.add(receive);
        return () => {
          listeners.delete(receive);
        };
      },
    },
    clock,
    undefined,
    { session: `page-${++pages}` },
  );
  const snapshots: LocalSnapshot[] = [];
  endpoint.on(localProtocol, "snapshot", (snapshot) => {
    snapshots.push(snapshot as LocalSnapshot);
  });
  return { endpoint, snapshots };
}

type Page = ReturnType<typeof connect>;

/** The page's handshake, then whatever the host draws for it. */
async function ready(page: Page, saved?: LocalGraphOptions) {
  const result = await page.endpoint.call(
    localProtocol,
    "ready",
    saved ? { saved } : {},
  );
  await settle();
  return result;
}
