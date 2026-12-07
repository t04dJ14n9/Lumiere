import {
  runtimeStates,
  type RuntimePluginState,
} from "../../shared/plugin-state";
import { registerPanelLogging } from "./logging";
import { taggedLogger, createRoot } from "@workshop/core";
import type { Logger, RootContext } from "@workshop/core";
import type { Documents } from "../document/api";
import type { EditorPanel } from "./api";
import type { PanelShell, HostServices } from "../../shared/host";
import { Endpoint, RpcError } from "../../shared/rpc/endpoint";
import { config as editorConfig } from "./manifest";
import { protocol } from "./protocol";
import { platformOf } from "./font";
import { isPropertiesCollapsed } from "../../shared/properties-collapse";
import { workspaceFolderOf } from "../../shared/workspace-path";
import { headerParts } from "../../markdown/properties/header-parts";
import { webviewSnapshot } from "./snapshot";
import { opensAtTop } from "./snapshot-layout";
import { webviewHTML } from "./webview-html";
interface PanelOptions {
  onClose(): void;
  onState(): void;
  configure(context: RootContext, shell: PanelShell): void;
  logger?: Logger;
  rank?: (owner: string) => number;
}

export function createPanel(
  shell: PanelShell,
  documents: Documents,
  host: Pick<HostServices, "settings" | "clipboard" | "workspace" | "storage">,
  options: PanelOptions,
): EditorPanel {
  const { onClose, onState, configure, rank = () => 0 } = options;
  const owned = createRoot({
    rank,
    ...(options.logger && {
      logger: taggedLogger(options.logger, shell.id),
    }),
  });
  const session = documents.session(shell.document);
  const rpc = createPanelEndpoint(shell.transport, owned.logger);
  owned.provide("rpc", rpc);
  registerPanelLogging(
    owned,
    rpc,
    () => host.settings.forNote(shell.document).debugLogging ?? false,
  );
  // Kick off webview HTML (and editor.js fetch/parse) before panel host
  // plugins configure, so download overlaps with host work. ready still
  // waits for owned.settled() and settings prepare.
  const loadPage = () =>
    shell.setHTML(pageHTML(shell, session, host, owned.logger));
  loadPage();
  configure(owned, shell);
  const reporting = panelReporting(owned, rpc, shell.document, host);
  const panel: EditorPanel = {
    ...reporting,
    get ready() {
      return reporting.ready;
    },
    get webviewGeneration() {
      return reporting.webviewGeneration;
    },
    id: shell.id,
    get column() {
      return shell.column;
    },
    document: shell.document,
    ...(shell.openedFromNativeSelection
      ? { openedFromNativeSelection: true }
      : {}),
    session,
    rpc,
    active: () => shell.active(),
    reveal: () => shell.reveal(),
    dispose: () => close(),
  };
  const close = panelShutdown(owned, shell, onClose);
  owned.effect(() => () => documents.release(shell.document));
  owned.effect(() => () => rpc.dispose());
  owned.effect(() => shell.onState(onState));
  registerSessionHandshake(owned, { shell, session, rpc, host });
  registerClipboard(owned, rpc, host.clipboard);
  registerConfiguration(owned, rpc, shell.document, host);
  registerTrustReload(owned, { shell, workspace: host.workspace, loadPage });
  return panel;
}

/**
 * A page loaded in an untrusted workspace has no remote images, media or
 * frames: its Content Security Policy and the `trusted` its ready answer
 * gives were decided then. Once the reader trusts the workspace, the page is
 * loaded again, so both are decided anew (S2). The note's text is the
 * document's, so nothing typed is lost; the page asks for it again.
 */
function registerTrustReload(
  owned: RootContext,
  {
    shell,
    workspace,
    loadPage,
  }: {
    shell: Pick<PanelShell, "trusted">;
    workspace: Pick<HostServices["workspace"], "onDidGrantTrust">;
    loadPage: () => void;
  },
): void {
  let wasTrusted = shell.trusted;
  owned.effect(() =>
    workspace.onDidGrantTrust(() => {
      if (wasTrusted || !shell.trusted || !owned.isLive) {
        return;
      }
      wasTrusted = true;
      loadPage();
    }),
  );
}

/** The page's first HTML: the editor's script, hints and the note's first screen. */
function pageHTML(
  shell: PanelShell,
  session: Pick<EditorPanel["session"], "text">,
  host: Pick<HostServices, "settings" | "storage">,
  logger: Logger,
): string {
  let text: string | undefined;
  const readText = () => (text ??= session.text);
  return webviewHTML(
    shell,
    pageSnapshot(shell, readText, host, logger),
    () => headerParts(readText()) !== undefined,
  );
}

/**
 * The note's first screen for the page's first HTML (snapshot.ts); "" when it
 * has none. A search match or a transferred view opens elsewhere than the top.
 * It only speeds up painting, so a failure must never stop the note opening.
 */
function pageSnapshot(
  shell: PanelShell,
  readText: () => string,
  host: Pick<HostServices, "settings" | "storage">,
  logger: Logger,
): string {
  try {
    // The off switch is read on its own: all the note's settings cost a couple
    // of milliseconds that opening a note should not wait for when it is off.
    const uri = shell.document.uri;
    const isOn = host.settings.get("editor.firstPaintSnapshot", true, uri);
    if (!isOn || !opensAtTop(shell.openingSelection)) {
      return "";
    }
    const note = host.settings.forNote(shell.document);
    return webviewSnapshot(
      readText(),
      note,
      platformOf(hostPlatform()),
      isPropertiesCollapsed(host.storage, uri),
    );
  } catch (error) {
    logger.warn("First-paint snapshot failed", error);
    return "";
  }
}

/**
 * The OS the plugins run on, as Node's `process.platform` names it: "" where
 * there is no Node (the web host, whose plugins are compiled without its types).
 */
function hostPlatform(): string {
  const runtime = (globalThis as unknown as { process?: { platform?: string } })
    .process;
  return runtime?.platform ?? "";
}

/** What the webview is told when it asks for the note: its text, settings and opening state. */
function readyAnswer(
  shell: PanelShell,
  session: EditorPanel["session"],
  host: Pick<HostServices, "settings" | "storage" | "workspace">,
) {
  const config = host.settings.forNote(shell.document);
  return {
    text: session.text,
    version: session.version,
    clientID: shell.id,
    trusted: shell.trusted,
    workspace: workspaceFolderOf(host.workspace.folders(), shell.document.uri),
    source: shell.document.uri,
    ...config,
    debugLogging: config.debugLogging ?? false,
    features: config.features ?? {},
    editor: editorConfig.parse(config.editor ?? {}),
    // The snapshot was drawn for the stored state; a difference drops it.
    propertiesCollapsed: isPropertiesCollapsed(
      host.storage,
      shell.document.uri,
    ),
    ...(shell.openingSelection
      ? { openingSelection: shell.openingSelection }
      : {}),
  };
}

function registerSessionHandshake(
  owned: RootContext,
  options: {
    shell: PanelShell;
    session: EditorPanel["session"];
    rpc: Endpoint;
    host: Pick<
      HostServices,
      "settings" | "clipboard" | "storage" | "workspace"
    >;
  },
): void {
  const { shell, session, rpc, host } = options;
  let detach: (() => void | Promise<void>) | undefined;
  owned.effect(() => () => detach?.());
  owned.effect(() =>
    rpc.handle(protocol, "ready", async (_request, token) => {
      const readyStarted = performance.now();
      owned.emit("editor/loading");
      let settledMs = 0;
      let prepareMs = 0;
      await Promise.all([
        owned.settled().then(() => {
          settledMs = Math.round(performance.now() - readyStarted);
        }),
        host.settings.effective.prepare(shell.document.uri).then(() => {
          prepareMs = Math.round(performance.now() - readyStarted);
        }),
      ]);
      owned.logger.debug(
        `Panel ready: settled ${settledMs} ms, prepare ${prepareMs} ms`,
      );
      if (token.cancelled || !owned.isLive) {
        throw new RpcError("Cancelled", "Renderer replaced");
      }
      await detach?.();
      if (token.cancelled || !owned.isLive) {
        throw new RpcError("Cancelled", "Renderer replaced");
      }
      detach = session.attach(shell.id, rpc);
      const init = readyAnswer(shell, session, host);
      // After the ready payload is built: deferred panel hosts (blame, search,
      // suggest, …) may start without delaying the webview's first paint.
      owned.emit("editor/session-ready");
      return init;
    }),
  );
}

function registerClipboard(
  owned: RootContext,
  rpc: Endpoint,
  clipboard: HostServices["clipboard"],
): void {
  owned.effect(() =>
    rpc.handle(protocol, "clipboardRead", () => clipboard.read()),
  );
  owned.effect(() =>
    rpc.handle(protocol, "clipboardWrite", async ({ text }) => {
      await clipboard.write(text);
      return true;
    }),
  );
}

function registerConfiguration(
  owned: RootContext,
  rpc: Endpoint,
  document: PanelShell["document"],
  host: Pick<HostServices, "settings" | "clipboard">,
): void {
  // The webview reconfigures every plugin on each message: send only news.
  let sent: string | undefined;
  owned.effect(() =>
    host.settings.onChange(() => {
      const configuration = panelConfiguration(document, host);
      const key = JSON.stringify(configuration);
      if (key !== sent) {
        sent = key;
        sendConfiguration(rpc, configuration);
      }
    }),
  );
}

function createPanelEndpoint(
  transport: PanelShell["transport"],
  logger: Logger,
): Endpoint {
  return new Endpoint(
    transport,
    {
      after(ms, callback) {
        const timer = setTimeout(callback, ms);
        return () => clearTimeout(timer);
      },
    },
    logger,
    {
      session: crypto.getRandomValues(new Uint32Array(4)).join("-"),
      restartOn: "editor/ready",
    },
  );
}

function panelReporting(
  owned: RootContext,
  rpc: Endpoint,
  document: PanelShell["document"],
  host: Pick<HostServices, "settings" | "clipboard">,
) {
  let initialized = () => {};
  let ready = new Promise<void>((resolve) => {
    initialized = resolve;
  });
  let remote: readonly RuntimePluginState[] = [];
  let seenLoading = false;
  let webviewGeneration = 0;
  owned.on("editor/loading", () => {
    if (seenLoading) {
      webviewGeneration++;
      initialized();
      ready = new Promise<void>((resolve) => {
        initialized = resolve;
      });
      remote = [];
    }
    seenLoading = true;
  });
  owned.effect(() => rpc.on(protocol, "initialized", () => initialized()));
  owned.effect(() => () => initialized());
  owned.effect(() =>
    rpc.on(protocol, "pluginsChanged", (states) => {
      remote = states;
    }),
  );
  return {
    get ready() {
      return ready;
    },
    get webviewGeneration() {
      return webviewGeneration;
    },
    webviewPluginStates: () => remote,
    pluginStates: () => [...runtimeStates(owned), ...remote],
    async refreshPlugins() {
      await ready;
      owned.emit("editor/configure");
      sendConfiguration(rpc, panelConfiguration(document, host));
      await owned.settled();
      remote = await rpc.call(protocol, "plugins", {});
    },
  };
}
/** What the webview is configured with, from the note's settings. */
function panelConfiguration(
  document: PanelShell["document"],
  host: Pick<HostServices, "settings">,
) {
  const config = host.settings.forNote(document);
  return {
    logging: config.debugLogging ?? false,
    editor: editorConfig.parse(config.editor ?? {}),
    features: config.preset === "minimal" ? {} : (config.features ?? {}),
  };
}
function sendConfiguration(
  rpc: Endpoint,
  configuration: ReturnType<typeof panelConfiguration>,
): void {
  rpc.notify(protocol, "configureLogging", configuration.logging);
  rpc.notify(protocol, "configureEditor", configuration.editor);
  rpc.notify(protocol, "configure", configuration.features);
}

/**
 * One shutdown, shared by the host's dispose and VS Code closing the panel
 * (which re-enters here from `shell.dispose()`): the close notification
 * cannot skip the cleanup, and every caller awaits it. Never rejects.
 *
 * Order and error handling: `onClose` first (the host forgets the panel), then
 * the shell, then the panel's own kernel. A failure in a step is logged and
 * never skips the next, so cleanup always runs. "Closed" as observed through
 * `onClose` means logical removal, not complete disposal: listeners of a
 * synchronous close event can still see the panel's kernel alive.
 */
function panelShutdown(
  owned: RootContext,
  shell: PanelShell,
  onClose: () => void,
): () => Promise<void> {
  let closing: Promise<void> | undefined;
  let shellClosed = false;
  const shutdown = async () => {
    try {
      onClose();
    } catch (error) {
      owned.logger.error("Panel close notification failed", error);
    }
    try {
      if (!shellClosed) {
        shellClosed = true;
        shell.dispose();
      }
    } catch (error) {
      owned.logger.error("Closing the panel failed", error);
    }
    // Never rejects: cleanup errors are logged by the context.
    await owned.dispose();
  };
  const close = (): Promise<void> => {
    if (!closing) {
      let adopt!: (work: Promise<void>) => void;
      closing = new Promise<void>((resolve) => (adopt = resolve));
      adopt(shutdown());
    }
    return closing;
  };
  owned.effect(() =>
    shell.onDispose(() => {
      shellClosed = true;
      void close();
    }),
  );
  return close;
}
