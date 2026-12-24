import type { Context, Disposer, Infer } from "@workshop/core";
import { Endpoint } from "../../shared/rpc/endpoint";
import type { Clock, Transport } from "../../shared/rpc/endpoint";
import type { WorkbenchViews, VSCodianPanel } from "../../shared/host";
import { contributionId } from "../../shared/setting-schema";
import type { Vault } from "../vault/api";
import { builtFrom, isUnchanged } from "./built-from";
import type { BuiltFrom } from "./built-from";
import { resolveScope } from "./choose";
import type { HeldScope } from "./choose";
import { collectNotes } from "./collect";
import { clampDepth } from "./depth";
import { emptyFilters } from "./filters";
import type { GraphFilters } from "./filters";
import { graphPanelHtml } from "./html";
import { openDot } from "./open-dot";
import { createGraphInspect } from "./inspect";
import type { GraphInspect } from "./inspect";
import { unresolvedName } from "./neighbourhood";
import { protocol } from "./protocol";
import { RenameLog } from "./renames";
import { runSliced } from "./steps";
import { readGraphSettings } from "./settings";
import { emptySnapshot, snapshotSteps } from "./snapshot";
import type { GraphSnapshot } from "./snapshot";
import { t } from "@workshop/l10n";

const VIEW_TYPE = contributionId("graph");
const DEBOUNCE_MS = 300;

type ViewParams = Infer<(typeof protocol.requests)["view"]["params"]>;
type OpenParams = Infer<(typeof protocol.requests)["open"]["params"]>;

interface ViewState {
  mode: "global" | "local";
  depth: number;
  colorBy: "type" | "folder" | "tag";
  filters: GraphFilters;
  focusId?: string;
}

interface SessionState {
  ctx: Context;
  view: ViewState;
  /** Settings are read again at the first open: they may change after startup. */
  opened: boolean;
  scope: HeldScope | undefined;
  panel: VSCodianPanel | undefined;
  endpoint: Endpoint | undefined;
  /** Stops what the host listens to on the current panel. */
  release: (() => void) | undefined;
  generation: number;
  admitted: Set<string>;
  renames: RenameLog;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** A scheduled drawing that must happen even if the vault did not change. */
  forced: boolean;
  /** What the drawing on screen was built from, while nothing else changed it. */
  built: BuiltFrom | undefined;
  ticket: number;
  /** Drawings being built now. */
  building: number;
  /** The panel's claim on the window's side bars and panel while it is open. */
  inspect: GraphInspect;
}

export interface GraphSession {
  open(): Promise<void>;
  choose(): Promise<void>;
  /**
   * Draw again after a pause. A vault event draws only if the graph's own
   * inputs changed; `force` (a setting changed) draws regardless.
   */
  schedule(options?: { force?: boolean }): void;
  renameNote(root: string, from: string, to: string): void;
  dispose(): void;
}

const clock: Clock = {
  after(ms, callback) {
    const timer = setTimeout(callback, ms);
    return () => clearTimeout(timer);
  },
};

/** One graph panel. Scope stays on the vault chosen at open until the user picks again. */
export function createGraphSession(ctx: Context): GraphSession {
  const state: SessionState = {
    ctx,
    view: defaultView(ctx),
    opened: false,
    scope: undefined,
    panel: undefined,
    endpoint: undefined,
    release: undefined,
    generation: 0,
    admitted: new Set(),
    renames: new RenameLog(),
    timer: undefined,
    forced: false,
    built: undefined,
    ticket: 0,
    building: 0,
    inspect: createGraphInspect(ctx.inspectLayout),
  };
  return {
    open: () => openPanel(state, false),
    choose: () => openPanel(state, true),
    schedule: (options) => schedule(state, options?.force === true),
    renameNote: (root, from, to) => renameNote(state, root, from, to),
    dispose: () => dispose(state),
  };
}

function defaultView(ctx: Context): ViewState {
  const { mode, depth, colorBy } = readGraphSettings(ctx.settings);
  return { mode, depth, colorBy, filters: emptyFilters() };
}

async function openPanel(
  state: SessionState,
  explicit: boolean,
): Promise<void> {
  ensurePanel(state, state.ctx.views);
  const endpoint = state.endpoint;
  const chosen = await resolveScope({
    ctx: state.ctx,
    explicit,
    ...(state.scope ? { current: state.scope } : {}),
  });
  // A panel closed while the picker was up has dropped its scope: keep it so.
  if (chosen === "dismissed" || state.endpoint !== endpoint) {
    return;
  }
  if (state.scope?.scope.id !== chosen?.scope.id) {
    state.renames.forget();
  }
  state.scope = chosen;
  state.panel?.setTitle(
    chosen ? t("Graph: {0}", chosen.scope.name) : t("Vault Graph"),
  );
  await publish(state);
}

function ensurePanel(state: SessionState, views: WorkbenchViews): void {
  if (state.panel) {
    state.panel.reveal();
    return;
  }
  if (!state.opened) {
    state.view = defaultView(state.ctx);
    state.opened = true;
  }
  const panel = views.panel(VIEW_TYPE, t("Vault Graph"));
  const endpoint = new Endpoint(
    panelTransport(panel),
    clock,
    state.ctx.logger,
    {
      session: crypto.getRandomValues(new Uint32Array(4)).join("-"),
      restartOn: "graph/ready",
    },
  );
  state.panel = panel;
  state.endpoint = endpoint;
  registerPanel(state, panel, endpoint);
  panel.webview.setHTML(
    graphPanelHtml({
      cspSource: panel.webview.cspSource,
      script: panel.webview.asset("webview/graph.js"),
      style: panel.webview.asset("webview/graph.css"),
      worker: panel.webview.asset("webview/graph-layout.js"),
    }),
  );
}

/**
 * The panel's handlers and listeners last as long as the panel, not the
 * plugin: each reopened panel would otherwise leave its closures behind
 * until the plugin stops. The plugin's own stop disposes the session, which
 * detaches the current panel the same way.
 */
function registerPanel(
  state: SessionState,
  panel: VSCodianPanel,
  endpoint: Endpoint,
): void {
  const stops: Disposer[] = [
    endpoint.handle(protocol, "ready", (params) => {
      if (params.saved) {
        applyView(state, params);
      }
      void publish(state);
      // After the drawing is on its way: the side bars never delay it.
      state.inspect.begin(endpoint);
      return {};
    }),
    endpoint.handle(protocol, "view", (params) => {
      applyView(state, params);
      void publish(state);
      return {};
    }),
    endpoint.handle(protocol, "open", async (params) => {
      await openNode(state, params);
      return {};
    }),
    panel.onDidChangeVisibility((visible) => {
      if (!visible) {
        state.endpoint?.notify(protocol, "stopLayout", {});
        return;
      }
      void publish(state);
    }),
    panel.onDispose(() => detach(state, endpoint)),
  ];
  state.release = () => {
    for (const stop of stops.splice(0)) {
      void stop();
    }
    void endpoint.dispose();
  };
}

function panelTransport(panel: VSCodianPanel): Transport {
  return {
    send: (message) => panel.webview.post(message),
    listen: (receive) => panel.webview.onMessage(receive),
  };
}

function applyView(state: SessionState, params: ViewParams): void {
  state.built = undefined;
  state.view = {
    mode: params.mode,
    depth: clampDepth(params.depth),
    colorBy: params.colorBy,
    filters: copyFilters(params.filters),
    ...(state.view.focusId ? { focusId: state.view.focusId } : {}),
  };
}

function copyFilters(filters: ViewParams["filters"]): GraphFilters {
  return {
    types: filters.types,
    tags: filters.tags,
    folders: filters.folders,
    text: filters.text,
    existingOnly: filters.existingOnly,
    showOrphans: filters.showOrphans,
  };
}

async function publish(state: SessionState): Promise<void> {
  const endpoint = state.endpoint;
  if (!endpoint) {
    return;
  }
  const ticket = ++state.ticket;
  state.building += 1;
  try {
    const built = await buildSnapshot(state, ticket);
    if (!built || ticket !== state.ticket || state.endpoint !== endpoint) {
      return;
    }
    remember(state, built.snapshot);
    state.built = built.from;
    endpoint.notify(protocol, "snapshot", built.snapshot, { coalesce: true });
  } catch (error) {
    state.ctx.logger.error("Vault graph update failed", error);
  } finally {
    state.building -= 1;
  }
}

/** A snapshot and the inputs it was made from. */
interface Built {
  snapshot: GraphSnapshot;
  from: BuiltFrom | undefined;
}

async function buildSnapshot(
  state: SessionState,
  ticket: number,
): Promise<Built | undefined> {
  // Numbered now, counted when sent (`remember`): the drawing on screen stays
  // current, and clickable, while this one waits for the vault.
  const generation = state.generation + 1;
  const scope = state.scope;
  if (!scope) {
    const hasVaults = state.ctx.vaults.all().length > 0;
    return {
      snapshot: emptySnapshot(generation, hasVaults),
      from: undefined,
    };
  }
  await scope.vault.settled();
  if (ticket !== state.ticket) {
    return undefined;
  }
  // Read in the same turn as the notes, so a change after it is seen later,
  // and a rename made during the build waits for the drawing that shows it.
  const from = builtFrom(scope);
  const renames = state.renames.listed();
  const focus = focusOption(state, scope);
  const collected = collectNotes(
    scope.vault,
    state.view.mode === "local" ? focus?.focusPath : undefined,
  );
  const settings = readGraphSettings(state.ctx.settings);
  const steps = snapshotSteps({
    scope: scope.scope,
    notes: collected.notes,
    resolve: (linktext, sourcePath, syntax) =>
      resolve(scope.vault, linktext, sourcePath, syntax),
    completeness: collected.completeness,
    generation,
    mode: state.view.mode,
    depth: state.view.depth,
    colorBy: state.view.colorBy,
    filters: state.view.filters,
    ...(focus ?? {}),
    maxNodes: settings.maxNodes,
    maxEdges: settings.maxEdges,
  });
  // In slices: a vault of thousands of notes must not hold up typing.
  const snapshot = await runSliced(steps, () => ticket !== state.ticket);
  return snapshot && { snapshot: { ...snapshot, ...renames }, from };
}

function focusOption(
  state: SessionState,
  scope: HeldScope,
): { focusPath: string } | undefined {
  const focusPath = state.view.focusId ?? scope.focusPath;
  if (!focusPath) {
    return undefined;
  }
  return { focusPath };
}

function resolve(
  vault: Vault,
  linktext: string,
  sourcePath: string,
  syntax: "markdown" | "wikilink",
): { status: "file" | "missing"; path?: string } {
  const file = vault.index.resolveLink(linktext, sourcePath, syntax);
  if (!file) {
    return { status: "missing" };
  }
  return { status: "file", path: file.path };
}

function remember(state: SessionState, snapshot: GraphSnapshot): void {
  state.generation = snapshot.generation;
  state.admitted = new Set(snapshot.nodes.ids);
}

async function openNode(
  state: SessionState,
  params: OpenParams,
): Promise<void> {
  const scope = state.scope;
  if (!scope || params.scopeId !== scope.scope.id) {
    return;
  }
  if (params.generation !== state.generation) {
    return;
  }
  if (!state.admitted.has(params.nodeId)) {
    return;
  }
  const click = { vault: scope.vault, nodeId: params.nodeId };
  const isOpen = await openDot(state.ctx, { ...click, newTab: params.newTab });
  if (!isOpen || unresolvedName(params.nodeId) !== undefined) {
    return;
  }
  state.built = undefined;
  state.view.focusId = params.nodeId;
  if (state.view.mode === "local") {
    void publish(state);
  }
}

function renameNote(
  state: SessionState,
  root: string,
  from: string,
  to: string,
): void {
  if (state.scope?.vault.index.root === root) {
    state.renames.add(from, to);
  }
}

function schedule(state: SessionState, force: boolean): void {
  // With no panel on screen there is nothing to draw (showing it draws), and
  // every typing pause in the vault calls this.
  if (!state.endpoint || !state.panel?.visible) {
    return;
  }
  if (state.timer) {
    clearTimeout(state.timer);
  }
  state.forced ||= force;
  state.timer = setTimeout(() => {
    state.timer = undefined;
    // A newer drawing would throw away the one being built, and with changes
    // coming all the time none would be sent.
    if (state.building > 0) {
      schedule(state, false);
      return;
    }
    const isForced = state.forced;
    state.forced = false;
    if (!isForced && isUnchanged(state.built, state.scope)) {
      return;
    }
    void publish(state);
  }, DEBOUNCE_MS);
}

function dispose(state: SessionState): void {
  if (state.timer) {
    clearTimeout(state.timer);
  }
  state.ticket += 1;
  const panel = state.panel;
  detach(state, state.endpoint);
  panel?.dispose();
}

function detach(state: SessionState, endpoint: Endpoint | undefined): void {
  if (state.endpoint !== endpoint) {
    return;
  }
  const release = state.release;
  state.built = undefined;
  state.scope = undefined;
  delete state.view.focusId;
  // The next page starts with blank controls, and may draw another vault.
  state.view.filters = emptyFilters();
  state.inspect.end();
  state.renames.forget();
  state.panel = undefined;
  state.endpoint = undefined;
  state.release = undefined;
  release?.();
}
