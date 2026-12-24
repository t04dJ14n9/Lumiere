import type { Context, Disposer, Infer } from "@workshop/core";
import { t } from "@workshop/l10n";
import type { VSCodianWebviewView } from "../../shared/host";
import { Endpoint } from "../../shared/rpc/endpoint";
import type { Clock } from "../../shared/rpc/endpoint";
import { contributionId } from "../../shared/setting-schema";
import { versionStamp } from "../../shared/version-stamp";
import type { Vault, VaultIndex } from "../vault/api";
import { graphPanelHtml } from "./html";
import { openDot } from "./open-dot";
import { defaultLocalOptions, readLocalOptions } from "./local-options";
import type { LocalGraphOptions } from "./local-options";
import { localProtocol } from "./local-protocol";
import {
  emptyLocalSnapshot,
  localSnapshot,
  signatureOf,
  withinPayload,
} from "./local-snapshot";
import type { LocalSnapshot } from "./local-snapshot";
import type { LocalNodeKind } from "./neighbourhood";
import { readGraphSettings } from "./settings";

export const LOCAL_GRAPH_VIEW = contributionId("localGraph");
const DEBOUNCE_MS = 300;
const INDEXING_PREVIEW_MS = 150;

type OpenParams = Infer<(typeof localProtocol.requests)["open"]["params"]>;

/** The vault and note a drawing was made from, and what it let a click open. */
interface Drawn {
  vault: Vault;
  index: VaultIndex;
  stamp: string | undefined;
  admitted: Map<string, LocalNodeKind>;
}

interface PaneState {
  ctx: Context;
  /** The pane's Filters for this window; unset until a page first asks. */
  options: LocalGraphOptions | undefined;
  view: VSCodianWebviewView | undefined;
  endpoint: Endpoint | undefined;
  release: (() => void) | undefined;
  /**
   * Owns the drawing in progress. A note switch, a hide or a close moves it,
   * so a drawing that waited for `locate` or `settled` is dropped.
   */
  ticket: number;
  generation: number;
  /** The note the last drawing followed. */
  focusUri: string | undefined;
  drawn: Drawn | undefined;
  /** What the page shows, generation aside, so an equal drawing is not sent. */
  signature: string | undefined;
  timer: ReturnType<typeof setTimeout> | undefined;
}

const clock: Clock = {
  after(ms, callback) {
    const timer = setTimeout(callback, ms);
    return () => clearTimeout(timer);
  },
};

/**
 * The Local graph pane: the active note's neighbourhood in a webview view.
 * Registering it loads nothing; it draws only while it is visible.
 */
export function registerLocalGraph(ctx: Context): void {
  const state: PaneState = {
    ctx,
    options: undefined,
    view: undefined,
    endpoint: undefined,
    release: undefined,
    ticket: 0,
    generation: 0,
    focusUri: undefined,
    drawn: undefined,
    signature: undefined,
    timer: undefined,
  };
  ctx.effect(() =>
    ctx.views.webviewView(LOCAL_GRAPH_VIEW, {
      resolve: (view) => attach(state, view),
    }),
  );
  ctx.effect(() => () => detach(state, state.endpoint));
  ctx.effect(() =>
    ctx.hostCommands.register(contributionId("graph.openLocal"), () =>
      ctx.hostCommands.execute(`${LOCAL_GRAPH_VIEW}.focus`),
    ),
  );
  ctx.effect(() => ctx.activeEditor.onNoteChanged(() => noteChanged(state)));
  ctx.on("vault/changed", (root) => vaultChanged(state, root));
  ctx.on("vault/resolved", (root) => vaultChanged(state, root));
  // The node and link caps are settings; the pane's own Filters are not.
  ctx.effect(() =>
    ctx.settings.onChange(() => {
      if (state.view?.visible) {
        void refresh(state);
      }
    }),
  );
}

function attach(state: PaneState, view: VSCodianWebviewView): void {
  detach(state, state.endpoint);
  const endpoint = new Endpoint(
    {
      send: (message) => view.webview.post(message),
      listen: (receive) => view.webview.onMessage(receive),
    },
    clock,
    state.ctx.logger,
    {
      session: crypto.getRandomValues(new Uint32Array(4)).join("-"),
      restartOn: "localGraph/ready",
    },
  );
  state.view = view;
  state.endpoint = endpoint;
  const stops = listen(state, view, endpoint);
  state.release = () => {
    for (const stop of stops.splice(0)) {
      void stop();
    }
    void endpoint.dispose();
  };
  view.webview.setHTML(
    graphPanelHtml({
      cspSource: view.webview.cspSource,
      script: view.webview.asset("webview/graph.js"),
      style: view.webview.asset("webview/graph.css"),
      worker: view.webview.asset("webview/graph-layout.js"),
      surface: "sidebar",
    }),
  );
}

function listen(
  state: PaneState,
  view: VSCodianWebviewView,
  endpoint: Endpoint,
): Disposer[] {
  return [
    // Fires before the new page's `ready` is handled: its first drawing is
    // sent even if it equals what the old page showed.
    view.onPageReady(() => {
      state.signature = undefined;
    }),
    endpoint.handle(localProtocol, "ready", (params) => {
      state.options ??= readLocalOptions(params.saved, defaults(state));
      void refresh(state);
      return { options: state.options };
    }),
    endpoint.handle(localProtocol, "options", (params) => {
      state.options = readLocalOptions(params, defaults(state));
      void refresh(state);
      return {};
    }),
    endpoint.handle(localProtocol, "open", async (params) => {
      await openNode(state, params);
      return {};
    }),
    view.onDidChangeVisibility((visible) => {
      if (!visible) {
        invalidate(state);
        endpoint.notify(localProtocol, "stopLayout", {});
      }
    }),
    view.onDispose(() => detach(state, endpoint)),
  ];
}

function defaults(state: PaneState): LocalGraphOptions {
  return defaultLocalOptions(readGraphSettings(state.ctx.settings).depth);
}

function noteChanged(state: PaneState): void {
  // A hidden pane's drawing was already dropped when it hid, and the next
  // page's `ready` reads the note in front.
  if (!state.view?.visible || !state.endpoint) {
    return;
  }
  // Fires for any tab or group change; only another note moves the focus.
  if (state.ctx.activeEditor.note() === state.focusUri) {
    return;
  }
  void refresh(state);
}

/**
 * A vault event redraws only when the counters a drawing reads moved: a
 * typing pause that changes no link, tag, property or file returns here,
 * before any work. A hidden pane does nothing at all.
 */
function vaultChanged(state: PaneState, root: string): void {
  const drawn = state.drawn;
  if (!drawn || !state.view?.visible || drawn.index.root !== root) {
    return;
  }
  if (
    drawn.vault.index === drawn.index &&
    drawn.stamp !== undefined &&
    stampOf(drawn.index) === drawn.stamp
  ) {
    return;
  }
  if (state.timer) {
    clearTimeout(state.timer);
  }
  state.timer = setTimeout(() => {
    state.timer = undefined;
    void refresh(state);
  }, DEBOUNCE_MS);
}

/** Links, tags, files and whether a note is parsed: what a local drawing reads. */
function stampOf(index: VaultIndex): string | undefined {
  return versionStamp(index, "paths", "links", "tags", "properties");
}

function invalidate(state: PaneState): void {
  state.ticket += 1;
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = undefined;
  }
}

async function refresh(state: PaneState): Promise<void> {
  invalidate(state);
  const ticket = state.ticket;
  const options = state.options;
  if (!state.endpoint || !state.view?.visible || !options) {
    return;
  }
  const uri = state.ctx.activeEditor.note();
  state.focusUri = uri;
  try {
    const target = uri ? await state.ctx.vaults.locate(uri) : undefined;
    if (ticket !== state.ticket) {
      return;
    }
    if (!target) {
      deliver(state, emptyLocalSnapshot(emptyReason(uri)), undefined);
      return;
    }
    // An idle vault still takes a few turns to say so: only a vault that is
    // really indexing gets a drawing while it waits.
    const preview = setTimeout(() => {
      if (ticket === state.ticket) {
        draw(state, { ...target, options, completeness: "indexing" });
      }
    }, INDEXING_PREVIEW_MS);
    try {
      await target.vault.settled();
    } finally {
      clearTimeout(preview);
    }
    if (ticket === state.ticket) {
      draw(state, { ...target, options, completeness: "ready" });
    }
  } catch (error) {
    state.ctx.logger.error("Local graph update failed", error);
  }
}

function emptyReason(uri: string | undefined): string {
  if (!uri) {
    return t("Open a note to see its local graph.");
  }
  return t("This note is in no workspace folder, so it has no vault to graph.");
}

function draw(
  state: PaneState,
  target: {
    vault: Vault;
    path: string;
    options: LocalGraphOptions;
    completeness: LocalSnapshot["completeness"];
  },
): void {
  const index = target.vault.index;
  const stamp = stampOf(index);
  const settings = readGraphSettings(state.ctx.settings);
  const snapshot = localSnapshot({
    index,
    scopeId: index.root,
    focusPath: target.path,
    options: target.options,
    completeness: target.completeness,
    maxNodes: settings.maxNodes,
    maxEdges: settings.maxEdges,
  });
  deliver(state, snapshot, {
    vault: target.vault,
    index,
    stamp,
    admitted: new Map(),
  });
}

/** Send a drawing unless the page already shows it; an equal one keeps the generation, so clicks still open. */
function deliver(
  state: PaneState,
  snapshot: LocalSnapshot,
  drawn: Drawn | undefined,
): void {
  const endpoint = state.endpoint;
  if (!endpoint) {
    return;
  }
  const signature = signatureOf(snapshot);
  if (signature === state.signature) {
    if (drawn && state.drawn) {
      state.drawn.index = drawn.index;
      state.drawn.stamp = drawn.stamp;
    }
    return;
  }
  state.generation += 1;
  const sent = withinPayload(
    { ...snapshot, generation: state.generation },
    signature,
  );
  state.signature = signature;
  state.drawn = drawn && {
    ...drawn,
    admitted: new Map(sent.nodes.map((node) => [node.id, node.kind])),
  };
  endpoint.notify(localProtocol, "snapshot", sent, { coalesce: true });
}

async function openNode(state: PaneState, params: OpenParams): Promise<void> {
  const drawn = state.drawn;
  if (
    !drawn ||
    params.scopeId !== drawn.index.root.slice(0, 2048) ||
    params.generation !== state.generation
  ) {
    return;
  }
  const kind = drawn.admitted.get(params.nodeId);
  // A tag is not a file; Obsidian searches it, which the pane does not.
  if (kind === undefined || kind === "tag") {
    return;
  }
  // The pane follows the note that opens; it does not refocus by itself.
  await openDot(state.ctx, {
    vault: drawn.vault,
    nodeId: params.nodeId,
    newTab: params.newTab,
  });
}

function detach(state: PaneState, endpoint: Endpoint | undefined): void {
  if (!endpoint || state.endpoint !== endpoint) {
    return;
  }
  invalidate(state);
  const release = state.release;
  state.view = undefined;
  state.endpoint = undefined;
  state.release = undefined;
  state.drawn = undefined;
  state.signature = undefined;
  release?.();
}
