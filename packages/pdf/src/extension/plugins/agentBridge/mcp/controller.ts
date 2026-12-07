/**
 * Agent bridge controller: decides when the local MCP server runs. It is
 * light on purpose; the server, the MCP SDK and zod live in a bundle of
 * their own (dist/agent-bridge-server.js) that is loaded only when the
 * server starts.
 *
 * Invariant: the server runs only while `lumiere.pdf.agentBridge.enabled`
 * is on and the folder is trusted. Starts and stops run one at a time.
 *
 * Invariant: the returned `dispose()` resolves only after the bridge has
 * fully stopped (see server.ts): a start still in progress is finished or
 * abandoned and undone first, and a start that has not yet opened its
 * listener never opens it.
 */
import { performance } from "node:perf_hooks";
import * as vscode from "vscode";
import { t } from "@workshop/l10n";
import { AGENT_BRIDGE_COMMAND_IDS } from "../../../../shared/command-ids";
import { setupClients, removeClients } from "./cli-setup";
import { SERVER_NAME } from "./constants";
import type { BridgeDeps } from "./deps";
import type { BridgeLog, RunningBridge, startAgentBridge } from "./server";

/** Whether this window should serve Lumiere context in a trusted workspace. */
export function agentBridgeEnabled(): boolean {
  return (
    vscode.workspace
      .getConfiguration("lumiere.pdf")
      .get<boolean>("agentBridge.enabled", true) === true
  );
}

export interface BridgeOptions {
  extensionUri: vscode.Uri;
  globalStorageUri: vscode.Uri;
  globalState: Pick<vscode.Memento, "get" | "update">;
  /** What the tools read (see `BridgeDeps`). */
  deps: BridgeDeps;
  log: BridgeLog;
  /** See ServerOptions.discoveryDir. */
  discoveryDir?: string;
  shutdownGraceMs?: number;
  /** Activation can still be awaiting another plugin when the warm-up timer fires. */
  isActivated?: () => boolean;
}

/** The running controller; `dispose()` is awaited by the plugin runtime. */
export interface AgentBridgeController {
  dispose(): Promise<void>;
}

type LoadServer = () => Promise<{ startAgentBridge: typeof startAgentBridge }>;

/** Runs the bridge (see the invariants above) and registers Copy MCP Setup. */
export function registerAgentBridge(
  options: BridgeOptions,
  loadServer: LoadServer = () => import("./server"),
): AgentBridgeController {
  const shim = vscode.Uri.joinPath(
    options.globalStorageUri,
    "bridge-stdio.js",
  ).fsPath;
  const bridge = new BridgeController(options, shim, loadServer);
  const focus = vscode.window.onDidChangeWindowState(({ focused }) => {
    if (focused) {
      bridge.lastFocusedAt = Date.now();
    }
  });
  const warmup = scheduleIdleStart(
    () => void bridge.requestStart(),
    options.deps.panels.all.length > 0,
    options.isActivated ?? (() => true),
  );
  const subscriptions = vscode.Disposable.from(
    focus,
    warmup,
    options.deps.panels.onDidOpen(() => void bridge.requestStart()),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("lumiere.pdf.agentBridge.enabled")) {
        void bridge.sync();
      }
    }),
    vscode.commands.registerCommand(
      AGENT_BRIDGE_COMMAND_IDS.removeMcpSetup,
      () => bridge.removeSetup(),
    ),
    vscode.workspace.onDidGrantWorkspaceTrust(() => void bridge.sync()),
    vscode.commands.registerCommand(AGENT_BRIDGE_COMMAND_IDS.copyMcpSetup, () =>
      bridge.copySetup(),
    ),
  );
  let disposing: Promise<void> | undefined;
  return {
    dispose: () =>
      (disposing ??= (async () => {
        subscriptions.dispose();
        await bridge.stop();
      })()),
  };
}

/** A busy extension host gets another quiet interval before loading the SDK. */
function scheduleIdleStart(
  start: () => void,
  pdfAlreadyOpen: boolean,
  isActivated: () => boolean,
): vscode.Disposable {
  let sample = performance.eventLoopUtilization();
  function check() {
    const busy = performance.eventLoopUtilization(sample).utilization > 0.5;
    if (!isActivated() || busy) {
      sample = performance.eventLoopUtilization();
      timer = setTimeout(check, 500);
    } else {
      start();
    }
  }
  // Restored panels can precede plugin registration. Yield activation even then.
  let timer = pdfAlreadyOpen ? setTimeout(start, 0) : setTimeout(check, 3000);
  return new vscode.Disposable(() => clearTimeout(timer));
}

/** Starts and stops the bridge, one step at a time, towards the wanted state. */
class BridgeController {
  lastFocusedAt = vscode.window.state.focused ? Date.now() : 0;
  private running: RunningBridge | undefined;
  private setup = Promise.resolve();
  private stopped = false;
  private requested = false;
  private queue = Promise.resolve();

  constructor(
    private readonly options: BridgeOptions,
    private readonly shim: string,
    private readonly loadServer: LoadServer,
  ) {}

  requestStart(): Promise<void> {
    this.requested = true;
    return this.sync();
  }

  private get clientOptions() {
    return {
      state: this.options.globalState,
      canWrite: () => this.wanted(),
      shim: this.shim,
      warn: (message: string) => this.options.log.warn(message),
    };
  }

  async copySetup(): Promise<void> {
    // In an untrusted folder the setting does not take effect, so there is nothing to turn on.
    if (!vscode.workspace.isTrusted) {
      void vscode.window.showInformationMessage(
        t(
          "The agent bridge runs only in a trusted folder. Trust this folder to use it.",
        ),
      );
      return;
    }
    if (await bridgeTurnedOn()) {
      await this.requestStart();
      await copyMcpSetup(this.shim);
    }
  }

  async removeSetup(): Promise<void> {
    await this.queue;
    this.setup = this.setup.then(() =>
      removeClients({
        ...this.clientOptions,
        canWrite: () => !this.stopped && vscode.workspace.isTrusted,
        notify: (message) => void vscode.window.showInformationMessage(message),
      }),
    );
    await this.setup;
  }

  /** Stop for good; waits for a start in progress, then stops what it started. */
  stop(): Promise<void> {
    this.stopped = true;
    return this.sync().then(() => this.setup);
  }

  /** Queue one step towards the wanted state; the queue never rejects. */
  sync(): Promise<void> {
    const { log } = this.options;
    this.queue = this.queue.then(async () => {
      if (this.requested && this.wanted() && !this.running) {
        await this.start().catch((error) =>
          log.error(`Agent bridge failed to start: ${String(error)}`),
        );
      } else if (!this.wanted() && this.running) {
        const running = this.running;
        this.running = undefined;
        await running
          .dispose()
          .then(() => log.info("Agent bridge stopped"))
          .catch((error) =>
            log.error(`Agent bridge failed to stop: ${String(error)}`),
          );
      }
    });
    return this.queue;
  }

  private wanted(): boolean {
    return !this.stopped && agentBridgeEnabled() && vscode.workspace.isTrusted;
  }

  private async start(): Promise<void> {
    // A restored PDF or an early setup command can precede the end of activation.
    while (this.options.isActivated?.() === false && this.wanted()) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!this.wanted()) {
      return;
    }
    const { startAgentBridge } = await this.loadServer();
    // Stopped, or turned off, while the server code loaded: do not listen.
    if (!this.wanted()) {
      return;
    }
    const bridge = await startAgentBridge({
      ...this.options,
      shim: this.shim,
      lastFocusedAt: () => this.lastFocusedAt,
    });
    // The setting may have changed, or the plugin stopped, while it started.
    if (this.wanted()) {
      this.running = bridge;
      if (bridge.shim === this.shim && vscode.env.remoteName === undefined) {
        this.setup = this.setup
          .then(() =>
            setupClients({
              ...this.clientOptions,
              info: (message) => this.options.log.info(message),
            }),
          )
          .catch((error) =>
            this.options.log.warn(`MCP client setup failed: ${String(error)}`),
          );
      }
    } else {
      await bridge.dispose();
    }
  }
}

/** Whether the bridge is on, after offering to turn it on if it is off. */
async function bridgeTurnedOn(): Promise<boolean> {
  if (agentBridgeEnabled()) {
    return true;
  }
  const turnOn = t("Turn On");
  const choice = await vscode.window.showInformationMessage(
    t(
      "The agent bridge is off. It serves the PDF selection to coding agents over a local MCP server (127.0.0.1, token-protected). Turn it on?",
    ),
    turnOn,
  );
  if (choice !== turnOn) {
    return false;
  }
  await vscode.workspace
    .getConfiguration("lumiere.pdf")
    .update("agentBridge.enabled", true, vscode.ConfigurationTarget.Global);
  return true;
}

export interface McpSetupOption {
  label: string;
  detail: string;
}

type Shell = "posix" | "powershell" | "cmd";

/**
 * Quote a filesystem path so the shell passes it on as written. Single quotes
 * are literal in POSIX shells (VS Code's globalStorage lives under
 * 'Application Support', and double quotes would still expand `$` and `\`) and
 * in PowerShell (double quotes expand `$` and the backtick). `cmd.exe` does
 * not treat single quotes as quoting; inside double quotes it expands only
 * `%NAME%`, which it cannot escape.
 */
function quoteShellPath(path: string, shell: Shell): string {
  if (shell === "cmd") {
    return `"${path.replace(/"/gu, '\\"')}"`;
  }
  if (shell === "powershell") {
    // PowerShell reads U+2018 to U+201B as single quotes too; doubling one keeps it.
    return `'${path.replace(/['\u2018-\u201b]/gu, "$&$&")}'`;
  }
  return `'${path.replace(/'/gu, "'\\''")}'`;
}

/** The `claude` and `codex` commands with the shim path quoted for one shell. */
function cliOptions(shim: string, shell: Shell): McpSetupOption[] {
  const quotedShim = quoteShellPath(shim, shell);
  const suffix = { posix: "", powershell: " (PowerShell)", cmd: " (cmd)" }[
    shell
  ];
  return [
    {
      label: `Claude Code${suffix}`,
      detail: `claude mcp add --scope user ${SERVER_NAME} -- node ${quotedShim}`,
    },
    {
      label: `Codex${suffix}`,
      detail: `codex mcp add ${SERVER_NAME} -- node ${quotedShim}`,
    },
  ];
}

/** Build the CLI commands and config snippets that wire MCP clients to the shim. */
export function mcpSetupOptions(
  shim: string,
  platform: NodeJS.Platform = process.platform,
): McpSetupOption[] {
  const node = "node";
  // Windows has two shells and no quoting that is literal in both. cmd.exe
  // cannot be given a path with `%NAME%` unexpanded, so it is not offered one.
  const commands =
    platform === "win32"
      ? [
          ...cliOptions(shim, "powershell"),
          ...(shim.includes("%") ? [] : cliOptions(shim, "cmd")),
        ]
      : cliOptions(shim, "posix");
  // JSON.stringify escapes `\` and `"` and every control character below DEL,
  // but a TOML basic string needs DEL escaped as well.
  const tomlShim = JSON.stringify(shim).replace(/\u007f/gu, "\\u007f");
  return [
    ...commands,
    {
      label: "Codex (config.toml)",
      detail: `[mcp_servers.${SERVER_NAME}]\ncommand = "${node}"\nargs = [${tomlShim}]`,
    },
    {
      label: t("Project .mcp.json (Claude Code)"),
      detail: JSON.stringify(
        { mcpServers: { [SERVER_NAME]: { command: node, args: [shim] } } },
        null,
        2,
      ),
    },
  ];
}

/** Let the user wire Claude Code / Codex (and any stdio MCP client) to the bridge. */
async function copyMcpSetup(shim: string): Promise<void> {
  const picked = await vscode.window.showQuickPick(mcpSetupOptions(shim), {
    title: t("Copy MCP setup for…"),
  });
  if (!picked) {
    return;
  }
  await vscode.env.clipboard.writeText(picked.detail);
  void vscode.window.showInformationMessage(
    t(
      "Copied the {0} MCP setup. Run it in a terminal (or paste it into the config).",
      picked.label,
    ),
  );
}
