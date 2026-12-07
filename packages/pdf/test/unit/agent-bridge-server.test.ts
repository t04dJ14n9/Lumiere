import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import type * as NodeCrypto from "node:crypto";
import type * as NodeFsPromises from "node:fs/promises";
import { createRequire } from "node:module";
import * as net from "node:net";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, mock, test } from "node:test";
// First: everything below imports 'vscode', which this points at the fake.
import "./support/install-fake-vscode";
import * as vscode from "./support/fake-vscode";
import {
  mcpSetupOptions,
  registerAgentBridge,
} from "../../src/extension/plugins/agentBridge/mcp/controller";
import {
  routeLabel,
  startAgentBridge,
  type ServerOptions,
} from "../../src/extension/plugins/agentBridge/mcp/server";
import type { BridgeInfo } from "../../src/extension/plugins/agentBridge/mcp/constants";
import {
  chooseBridge,
  readBridgeRecords,
} from "../../src/bridge-stdio/discovery";
import { fakeDeps, fakePanels } from "./support/bridge-tools";

/**
 * The real agent bridge server and its controller, over real loopback
 * sockets: the token never reaches the log, and stopping means stopped
 * (no listener, no discovery file, no registration) when dispose resolves.
 */

let folder: string;
let lines: string[];
const log = {
  info: (message: string) => void lines.push(`info ${message}`),
  warn: (message: string) => void lines.push(`warn ${message}`),
  error: (message: string) => void lines.push(`error ${message}`),
};
/** Deps over `open` PDF editors. */
const depsWith = (open: number) =>
  fakeDeps({
    panels: fakePanels(Array.from({ length: open }, () => ({}))),
  });

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "agent-bridge-"));
  lines = [];
});
afterEach(async () => {
  vscode.configuration.clear();
  vscode.setWorkspaceTrusted(true);
  vscode.forgetAll();
  await rm(folder, { recursive: true, force: true });
});

function options(extra: Partial<ServerOptions> = {}): ServerOptions {
  return {
    extensionUri: vscode.Uri.file("/nonexistent-extension") as never,
    shim: path.join(folder, "shim", "bridge-stdio.js"),
    deps: depsWith(0),
    log,
    discoveryDir: path.join(folder, "bridges"),
    shutdownGraceMs: 100,
    ...extra,
  };
}

/** Send raw HTTP and return the status code. */
async function request(
  port: number,
  method: string,
  url: string,
  headers: Record<string, string> = {},
): Promise<number> {
  const response = await fetch(`http://127.0.0.1:${port}${url}`, {
    method,
    headers,
  });
  await response.arrayBuffer();
  return response.status;
}

function portOf(url: string): number {
  return Number(new URL(url).port);
}

/** The names a bridge started now writes: its port, process id and a random suffix. */
function discoveryFileName(port: number): RegExp {
  return new RegExp(`^${port}-${process.pid}-[0-9a-f]{12}\\.json$`, "u");
}

/** The one discovery file in the folder, as the shim would read it. */
async function discoveryFile(): Promise<string> {
  const bridges = path.join(folder, "bridges");
  const names = (await readdir(bridges)).filter((name) =>
    name.endsWith(".json"),
  );
  assert.equal(names.length, 1, names.join(", "));
  return path.join(bridges, names[0]!);
}

/** Whether something accepts connections on the port. */
function listening(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(port, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

/**
 * Retries `read` until it answers `expected`. The discovery file is replaced
 * by a rename, so a read during the replacement may fail: a failed read is
 * retried too. At the deadline the last answer or error is the failure.
 */
async function eventually<T>(
  read: () => Promise<T>,
  expected: T,
  timeout = 2000,
): Promise<void> {
  const deadline = Date.now() + timeout;
  for (;;) {
    try {
      assert.deepEqual(await read(), expected);
      return;
    } catch (error) {
      if (Date.now() >= deadline) {
        throw new Error(
          `The discovery file did not show ${JSON.stringify(expected)} within ${timeout} ms: ${String(error)}`,
          { cause: error },
        );
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test("routes are logged as fixed labels, never as the URL", () => {
  assert.equal(routeLabel("/mcp/secret?x=1"), "/mcp");
  assert.equal(routeLabel("/secret"), "another path");
  assert.equal(routeLabel("/.well-known/oauth/secret"), "/.well-known");
  assert.equal(routeLabel(undefined), "another path");
});

test("no rejection path writes the token or the Authorization value to the log", async () => {
  const bridge = await startAgentBridge(options());
  const { token } = bridge.info;
  const port = portOf(bridge.info.url);
  const bearer = `Bearer ${token}`;
  try {
    const statuses = [
      // Browser origin, with the token in the path and in the header.
      await request(port, "POST", `/mcp/${token}`, {
        Origin: "http://evil.example",
      }),
      await request(port, "POST", "/mcp", {
        Origin: "http://evil.example",
        Authorization: bearer,
      }),
      await request(port, "GET", `/mcp/${token}?token=${token}`, {
        Origin: `http://${token}.example`,
      }),
      // No valid token, with the token elsewhere in the URL.
      await request(port, "POST", `/mcp/${token}x`),
      await request(port, "POST", `/mcp/x?token=${token}`, {
        Authorization: `Bearer ${token}x`,
      }),
      await request(port, "GET", `/${token}`),
      await request(port, "GET", `/.well-known/${token}`),
      // Valid token, unknown route.
      await request(port, "GET", `/other/${token}`, { Authorization: bearer }),
    ];
    assert.deepEqual(statuses, [403, 403, 403, 401, 401, 404, 404, 404]);
  } finally {
    await bridge.dispose();
  }
  const logged = lines.join("\n");
  assert.ok(
    lines.some((line) => line.includes("rejected")),
    logged,
  );
  assert.ok(!logged.includes(token), logged);
  assert.ok(!logged.includes("Bearer"), logged);
});

test("the token is accepted only in the Authorization header, never in the path", async () => {
  const bridge = await startAgentBridge(options());
  const { token } = bridge.info;
  const port = portOf(bridge.info.url);
  try {
    // The path form Cursor needed while it dropped headers (/mcp/<token>).
    assert.equal(await request(port, "POST", `/mcp/${token}`), 401);
    assert.equal(
      await request(port, "GET", `/mcp/${token}?token=${token}`),
      401,
    );
    // The header on the same route is the one way in: it reaches MCP, which
    // answers a bodiless GET with its own status, not 401.
    const status = await request(port, "GET", "/mcp", {
      Authorization: `Bearer ${token}`,
    });
    assert.notEqual(status, 401);
    assert.notEqual(status, 404);
  } finally {
    await bridge.dispose();
  }
});

test("the token is compared in constant time", async () => {
  // The module object server.ts calls into, not an import's copy of it.
  const crypto: typeof NodeCrypto = createRequire(import.meta.url)(
    "node:crypto",
  );
  const bridge = await startAgentBridge(options());
  const { token } = bridge.info;
  const port = portOf(bridge.info.url);
  const compare = mock.method(crypto, "timingSafeEqual");
  try {
    const statuses = [
      await request(port, "GET", "/other", {
        Authorization: `Bearer ${token}`,
      }),
      // Right length, wrong last character: compared in full, then refused.
      await request(port, "GET", "/mcp", {
        Authorization: `Bearer ${token.slice(0, -1)}x`,
      }),
      await request(port, "GET", "/mcp", { Authorization: "Bearer é" }),
    ];
    assert.deepEqual(statuses, [404, 401, 401]);
    assert.ok(compare.mock.callCount() >= 2, "timingSafeEqual was used");
  } finally {
    compare.mock.restore();
    await bridge.dispose();
  }
});

test("dispose resolves only once the listener is closed, a stalled connection cut and the discovery file removed", async () => {
  const bridge = await startAgentBridge(options());
  const port = portOf(bridge.info.url);
  const names = await readdir(path.join(folder, "bridges"));
  assert.equal(names.length, 1, names.join(", "));
  assert.match(names[0]!, discoveryFileName(port));
  assert.equal(
    vscode.outstanding().filter((kind) => kind.startsWith("mcpProvider:"))
      .length,
    1,
  );
  // A request in progress: headers sent, body never finished.
  const stalled = net.connect(port, "127.0.0.1");
  await new Promise((resolve) => stalled.once("connect", resolve));
  const cut = new Promise((resolve) => stalled.once("close", resolve));
  stalled.on("error", () => undefined);
  stalled.write(
    [
      "POST /mcp HTTP/1.1",
      "Host: 127.0.0.1",
      "Accept: application/json, text/event-stream",
      "Content-Type: application/json",
      `Authorization: Bearer ${bridge.info.token}`,
      "Content-Length: 100",
      "",
      "{",
    ].join("\r\n"),
  );
  // Let the server start handling it.
  await new Promise((resolve) => setTimeout(resolve, 20));
  await bridge.dispose();
  assert.equal(await listening(port), false);
  assert.deepEqual(await readdir(path.join(folder, "bridges")), []);
  assert.deepEqual(vscode.outstanding(), []);
  await cut;
  assert.ok(!lines.some((line) => line.startsWith("error")), lines.join("\n"));
});

test("a folder added to the window or removed from it is in the discovery file the shim reads", async (t) => {
  vscode.workspace.workspaceFolders = [{ uri: vscode.Uri.file("/work/a") }];
  const bridge = await startAgentBridge(options());
  t.after(async () => {
    await bridge.dispose();
    vscode.workspace.workspaceFolders = undefined;
  });
  const folders = async () =>
    (JSON.parse(await readFile(await discoveryFile(), "utf8")) as BridgeInfo)
      .workspaceFolders;
  assert.deepEqual(await folders(), [vscode.Uri.file("/work/a").fsPath]);
  vscode.setWorkspaceFolders([vscode.Uri.file("/work/b")]);
  await eventually(folders, [vscode.Uri.file("/work/b").fsPath]);
  await bridge.dispose();
  // A change after the bridge stopped writes no file again.
  vscode.setWorkspaceFolders([vscode.Uri.file("/work/c")]);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(await readdir(path.join(folder, "bridges")), []);
  assert.deepEqual(vscode.outstanding(), []);
});

test("on Windows, a rewrite that finds the discovery file open (EPERM) tries the rename again", async (t) => {
  // The module object discovery-file.ts calls into, not an import's copy of it.
  const fsPromises: typeof NodeFsPromises = createRequire(import.meta.url)(
    "node:fs/promises",
  );
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  vscode.workspace.workspaceFolders = [{ uri: vscode.Uri.file("/work/a") }];
  const bridge = await startAgentBridge(options());
  const realRename = fsPromises.rename;
  let refused = 0;
  const rename = mock.method(
    fsPromises,
    "rename",
    async (...args: Parameters<typeof realRename>) => {
      if (refused === 0) {
        refused++;
        throw Object.assign(new Error("EPERM: operation not permitted"), {
          code: "EPERM",
        });
      }
      return realRename(...args);
    },
  );
  Object.defineProperty(process, "platform", { value: "win32" });
  t.after(async () => {
    Object.defineProperty(process, "platform", platform);
    rename.mock.restore();
    await bridge.dispose();
    vscode.workspace.workspaceFolders = undefined;
  });
  const folders = async () =>
    (JSON.parse(await readFile(await discoveryFile(), "utf8")) as BridgeInfo)
      .workspaceFolders;
  vscode.setWorkspaceFolders([vscode.Uri.file("/work/b")]);
  await eventually(folders, [vscode.Uri.file("/work/b").fsPath]);
  assert.equal(refused, 1, "the first rename was refused");
  assert.ok(rename.mock.callCount() >= 2, "and tried again");
});

test("a window that closes removes its discovery file as its process exits, before any async cleanup could run", async (t) => {
  const before = process.listeners("exit");
  const bridge = await startAgentBridge(options());
  t.after(() => bridge.dispose());
  const bridges = path.join(folder, "bridges");
  // VS Code ends the extension host a few milliseconds after it asks the
  // extensions to stop: only what runs on `exit` itself still happens.
  const onExit = process.listeners("exit").filter((l) => !before.includes(l));
  assert.equal(onExit.length, 1);
  onExit[0]!(0);
  assert.deepEqual(await readdir(bridges), []);
  await bridge.dispose();
  assert.deepEqual(
    process.listeners("exit").filter((l) => !before.includes(l)),
    [],
  );
});

test("a failure after listening (writing the discovery file) closes the listener before the error propagates", async () => {
  // The discovery folder's parent is a file, so creating the folder fails.
  await writeFile(path.join(folder, "blocker"), "");
  await assert.rejects(
    startAgentBridge(
      options({ discoveryDir: path.join(folder, "blocker", "bridges") }),
    ),
  );
  const url = lines
    .map((line) => /listening on (\S+)/u.exec(line)?.[1])
    .find(Boolean)!;
  assert.equal(await listening(portOf(url)), false);
  assert.deepEqual(vscode.outstanding(), []);
});

test("a failing cleanup step is logged and does not stop the others; dispose still resolves", async () => {
  const register = vscode.lm.registerMcpServerDefinitionProvider;
  vscode.lm.registerMcpServerDefinitionProvider = () =>
    Object.assign(new vscode.Disposable(), {
      dispose: () => {
        throw new Error("unregister failed");
      },
    }) as never;
  try {
    const bridge = await startAgentBridge(options());
    const port = portOf(bridge.info.url);
    await bridge.dispose();
    assert.equal(await listening(port), false);
    assert.deepEqual(await readdir(path.join(folder, "bridges")), []);
    assert.ok(
      lines.includes("error Agent bridge cleanup: unregister failed"),
      lines.join("\n"),
    );
  } finally {
    vscode.lm.registerMcpServerDefinitionProvider = register;
  }
});

test("the controller disposed while the server starts leaves no listener, file or registration once dispose resolves", async () => {
  vscode.configuration.set("lumiere.pdf.agentBridge.enabled", true);
  const controller = registerAgentBridge({
    extensionUri: vscode.Uri.file("/nonexistent-extension") as never,
    globalState: { get: () => undefined, update: async () => {} },
    globalStorageUri: vscode.Uri.file(folder) as never,
    deps: depsWith(1),
    log,
    discoveryDir: path.join(folder, "bridges"),
    shutdownGraceMs: 100,
  });
  // The start is queued (loading the server code); stop before it listens.
  await controller.dispose();
  assert.deepEqual(
    await readdir(folder).then((names) =>
      names.filter((name) => name === "bridges"),
    ),
    [],
  );
  assert.deepEqual(vscode.outstanding(), []);
  assert.ok(
    !lines.some((line) => line.includes("listening")),
    lines.join("\n"),
  );
});

test("Copy MCP Setup in an untrusted folder says so, and offers and copies nothing", async () => {
  vscode.setWorkspaceTrusted(false);
  let setupReads = 0;
  const registerCommand = vscode.commands.registerCommand;
  const showInformationMessage = vscode.window.showInformationMessage;
  const showQuickPick = vscode.window.showQuickPick;
  const writeText = vscode.env.clipboard.writeText;
  let runCommand: (() => Promise<void>) | undefined;
  const messages: string[] = [];
  const copied: string[] = [];
  let offered = false;
  vscode.commands.registerCommand = ((id: string, cb: () => Promise<void>) => {
    if (id === "lumiere.pdf.copyMcpSetup") {
      runCommand = cb;
    }
    return registerCommand(id);
  }) as never;
  vscode.window.showInformationMessage = (async (message: string) => {
    messages.push(message);
    return undefined;
  }) as never;
  vscode.window.showQuickPick = (async () => {
    offered = true;
    return undefined;
  }) as never;
  vscode.env.clipboard.writeText = (async (text: string) => {
    copied.push(text);
  }) as never;
  const controller = registerAgentBridge({
    extensionUri: vscode.Uri.file("/nonexistent-extension") as never,
    globalState: {
      get: () => {
        setupReads++;
        return undefined;
      },
      update: async () => {},
    },
    globalStorageUri: vscode.Uri.file(folder) as never,
    deps: depsWith(0),
    log,
    discoveryDir: path.join(folder, "bridges"),
    shutdownGraceMs: 100,
  });
  try {
    await runCommand!();
    assert.deepEqual(messages, [
      "The agent bridge runs only in a trusted folder. Trust this folder to use it.",
    ]);
    assert.equal(offered, false);
    assert.deepEqual(copied, []);
    assert.equal(setupReads, 0);
    assert.deepEqual(await readdir(folder), []);
  } finally {
    await controller.dispose();
    vscode.commands.registerCommand = registerCommand;
    vscode.window.showInformationMessage = showInformationMessage;
    vscode.window.showQuickPick = showQuickPick;
    vscode.env.clipboard.writeText = writeText;
    vscode.setWorkspaceTrusted(true);
  }
});

test("an untrusted folder runs no bridge, and granting trust starts it by default without a PDF", async () => {
  vscode.setWorkspaceTrusted(false);
  const controller = registerAgentBridge({
    extensionUri: vscode.Uri.file("/nonexistent-extension") as never,
    globalState: { get: () => undefined, update: async () => {} },
    globalStorageUri: vscode.Uri.file(folder) as never,
    deps: depsWith(0),
    log,
    discoveryDir: path.join(folder, "bridges"),
    shutdownGraceMs: 100,
  });
  try {
    // Time for a start that should not happen to run its course.
    await new Promise((done) => setTimeout(done, 300));
    assert.ok(
      !lines.some((line) => line.includes("listening")),
      lines.join("\n"),
    );
    assert.deepEqual(await readdir(folder), []);
    vscode.setWorkspaceTrusted(true);
    // The bridge logs "listening" before it writes its discovery file, so wait
    // for the file itself: a loaded machine can read the folder in between.
    await eventually(
      async () =>
        (await readdir(path.join(folder, "bridges")).catch(() => [])).filter(
          (name) => name.endsWith(".json"),
        ).length,
      1,
      7000,
    );
    await discoveryFile();
  } finally {
    // A failure above must not leave a listener that keeps the run alive.
    await controller.dispose();
  }
  assert.deepEqual(vscode.outstanding(), []);
});

test("the controller disposed while the bridge runs waits for it to stop", async () => {
  vscode.configuration.set("lumiere.pdf.agentBridge.enabled", true);
  const controller = registerAgentBridge({
    extensionUri: vscode.Uri.file("/nonexistent-extension") as never,
    globalState: { get: () => undefined, update: async () => {} },
    globalStorageUri: vscode.Uri.file(folder) as never,
    deps: depsWith(1),
    log,
    discoveryDir: path.join(folder, "bridges"),
    shutdownGraceMs: 100,
  });
  // Wait until it is running.
  for (
    let i = 0;
    i < 200 && !lines.some((line) => line.includes("Registered with VS Code"));
    i++
  ) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const url = lines
    .map((line) => /listening on (\S+)/u.exec(line)?.[1])
    .find(Boolean)!;
  await controller.dispose();
  assert.equal(await listening(portOf(url)), false);
  assert.deepEqual(await readdir(path.join(folder, "bridges")), []);
  assert.deepEqual(vscode.outstanding(), []);
  assert.ok(lines.includes("info Agent bridge stopped"), lines.join("\n"));
});

test("a registration error quoting the token is scrubbed from the startup error and every log line", async () => {
  const register = vscode.lm.registerMcpServerDefinitionProvider;
  let token = "";
  vscode.lm.registerMcpServerDefinitionProvider = ((
    _id: string,
    provider: {
      provideMcpServerDefinitions(): vscode.McpHttpServerDefinition[];
    },
  ) => {
    const [definition] = provider.provideMcpServerDefinitions();
    token = definition!.headers.Authorization!.replace("Bearer ", "");
    // An adapter that quotes what it was given.
    throw new Error(`rejected ${definition!.headers.Authorization}`);
  }) as never;
  try {
    const error = await startAgentBridge(options()).then(
      () => undefined,
      (failure: unknown) => failure,
    );
    assert.ok(token.length === 48, "the adapter saw the token");
    assert.ok(error instanceof Error);
    assert.ok(!error.message.includes(token), error.message);
    assert.match(error.message, /rejected Bearer <token>/);
    assert.ok(
      lines.every((line) => !line.includes(token)),
      lines.join("\n"),
    );
  } finally {
    vscode.lm.registerMcpServerDefinitionProvider = register;
  }
});

test("copyMcpSetup quotes a globalStorage path containing spaces", async () => {
  vscode.configuration.set("lumiere.pdf.agentBridge.enabled", true);
  const registerCommand = vscode.commands.registerCommand;
  const showQuickPick = vscode.window.showQuickPick;
  let runCommand: (() => Promise<void>) | undefined;
  let pickedOptions: { label: string; detail: string }[] = [];
  vscode.commands.registerCommand = ((id: string, cb: () => Promise<void>) => {
    if (id === "lumiere.pdf.copyMcpSetup") {
      runCommand = cb;
    }
    return registerCommand(id);
  }) as never;
  vscode.window.showQuickPick = (async (
    items: { label: string; detail: string }[],
  ) => {
    pickedOptions = items;
    return undefined;
  }) as never;
  const storage =
    "/Users/alice/Library/Application Support/Code/User/globalStorage/t04dj14n9.lumiere";
  const controller = registerAgentBridge({
    extensionUri: vscode.Uri.file("/nonexistent-extension") as never,
    globalState: { get: () => undefined, update: async () => {} },
    globalStorageUri: vscode.Uri.file(storage) as never,
    deps: depsWith(0),
    log,
    discoveryDir: path.join(folder, "bridges"),
    shutdownGraceMs: 100,
  });
  try {
    await runCommand!();
    const windows = process.platform === "win32";
    const quote = windows ? '"' : "'";
    const label = windows ? "Claude Code (cmd)" : "Claude Code";
    const claude = pickedOptions.find((item) => item.label === label)?.detail;
    assert.equal(
      claude,
      `claude mcp add --scope user agent-pdf-viewer -- node ${quote}${storage}/bridge-stdio.js${quote}`,
    );
  } finally {
    await controller.dispose();
    vscode.commands.registerCommand = registerCommand;
    vscode.window.showQuickPick = showQuickPick;
  }
});

test("MCP setup snippets quote paths with spaces or apostrophes for POSIX shells", () => {
  const macShim =
    "/Users/alice/Library/Application Support/Code/User/globalStorage/t04dj14n9.lumiere/bridge-stdio.js";
  const byLabel = new Map(
    mcpSetupOptions(macShim, "darwin").map((item) => [item.label, item.detail]),
  );
  assert.equal(
    byLabel.get("Claude Code"),
    `claude mcp add --scope user agent-pdf-viewer -- node '${macShim}'`,
  );
  assert.equal(
    byLabel.get("Codex"),
    `codex mcp add agent-pdf-viewer -- node '${macShim}'`,
  );
  assert.equal(
    byLabel.get("Codex (config.toml)"),
    `[mcp_servers.agent-pdf-viewer]\ncommand = "node"\nargs = ["${macShim}"]`,
  );

  const apostropheShim = "/Users/alice's/Library/Application Support/shim.js";
  const apostropheClaude = mcpSetupOptions(apostropheShim, "linux").find(
    (item) => item.label === "Claude Code",
  )?.detail;
  assert.equal(
    apostropheClaude,
    "claude mcp add --scope user agent-pdf-viewer -- node '/Users/alice'\\''s/Library/Application Support/shim.js'",
  );
});

test("MCP setup snippets quote Windows paths for each shell and escape backslashes in TOML", () => {
  const winShim =
    "C:\\Users\\Alice Smith\\AppData\\Roaming\\Code\\User\\globalStorage\\t04dj14n9.lumiere\\bridge-stdio.js";
  const byLabel = new Map(
    mcpSetupOptions(winShim, "win32").map((item) => [item.label, item.detail]),
  );
  assert.equal(
    byLabel.get("Claude Code (PowerShell)"),
    `claude mcp add --scope user agent-pdf-viewer -- node '${winShim}'`,
  );
  assert.equal(
    byLabel.get("Codex (PowerShell)"),
    `codex mcp add agent-pdf-viewer -- node '${winShim}'`,
  );
  assert.equal(
    byLabel.get("Claude Code (cmd)"),
    `claude mcp add --scope user agent-pdf-viewer -- node "${winShim}"`,
  );
  assert.equal(
    byLabel.get("Codex (cmd)"),
    `codex mcp add agent-pdf-viewer -- node "${winShim}"`,
  );
  assert.equal(
    byLabel.get("Codex (config.toml)"),
    `[mcp_servers.agent-pdf-viewer]\ncommand = "node"\nargs = [${JSON.stringify(winShim)}]`,
  );
});

test("MCP setup commands for Windows leave no path character to the shell", () => {
  // PowerShell expands `$` and the backtick inside double quotes, and reads the
  // typographic single quotes as quotes; cmd.exe expands `%NAME%` in them.
  const shim = "C:\\Users\\Jo$hn `x` O'Br\u2019ien\\bridge-stdio.js";
  const byLabel = new Map(
    mcpSetupOptions(shim, "win32").map((item) => [item.label, item.detail]),
  );
  assert.equal(
    byLabel.get("Claude Code (PowerShell)"),
    "claude mcp add --scope user agent-pdf-viewer -- node 'C:\\Users\\Jo$hn `x` O''Br\u2019\u2019ien\\bridge-stdio.js'",
  );
  const percent = new Map(
    mcpSetupOptions("C:\\Users\\%USERNAME%\\bridge-stdio.js", "win32").map(
      (item) => [item.label, item.detail],
    ),
  );
  assert.ok(percent.has("Claude Code (PowerShell)"));
  assert.ok(percent.has("Codex (config.toml)"));
  assert.equal(percent.has("Claude Code (cmd)"), false);
  assert.equal(percent.has("Codex (cmd)"), false);
});

test("the Codex config.toml snippet escapes DEL, which a TOML basic string may not hold", () => {
  const toml = mcpSetupOptions("/tmp/a\u007fb/bridge-stdio.js", "linux").find(
    (item) => item.label === "Codex (config.toml)",
  )?.detail;
  assert.equal(
    toml,
    '[mcp_servers.agent-pdf-viewer]\ncommand = "node"\nargs = ["/tmp/a\\u007fb/bridge-stdio.js"]',
  );
});

/** An extension folder that holds the built shim, as `dist/pdf/bridge-stdio.js`. */
async function extensionWithShim(): Promise<vscode.Uri> {
  const extension = path.join(folder, "extension");
  await mkdir(path.join(extension, "dist", "pdf"), { recursive: true });
  await writeFile(path.join(extension, "dist", "pdf", "bridge-stdio.js"), "//");
  return vscode.Uri.file(extension);
}

/** Run as Cursor: its own `vscode.cursor.mcp`, recording what is registered. */
function asCursor(t: { after(fn: () => void): void }) {
  const registered: unknown[] = [];
  const unregistered: string[] = [];
  vscode.cursor.mcp = {
    registerServer: (config) => void registered.push(config),
    unregisterServer: (name) => void unregistered.push(name),
  };
  t.after(() => {
    vscode.cursor.mcp = undefined as never;
  });
  return { registered, unregistered };
}

test("in Cursor the bridge registers its stdio shim for this window, with no token", async (t) => {
  const cursor = asCursor(t);
  const shim = path.join(folder, "shim", "bridge-stdio.js");
  const bridge = await startAgentBridge(
    options({ extensionUri: (await extensionWithShim()) as never }),
  );
  t.after(() => bridge.dispose());
  const env = {
    ELECTRON_RUN_AS_NODE: "1",
    AGENT_PDF_BRIDGE_PID: String(process.pid),
    AGENT_PDF_BRIDGE_DIR: path.join(folder, "bridges"),
  };
  assert.deepEqual(cursor.registered, [
    {
      name: "agent-pdf-viewer",
      server: { command: process.execPath, args: [shim], env },
    },
  ]);
  assert.ok(
    !JSON.stringify(cursor.registered).includes(bridge.info.token),
    "the registration holds no token",
  );
  // Not also as a VS Code provider, which Cursor stubs.
  assert.deepEqual(
    vscode.outstanding().filter((kind) => kind.startsWith("mcpProvider:")),
    [],
  );
  // The shim, started with that environment, serves this window and no other.
  const choice = chooseBridge(readBridgeRecords(env.AGENT_PDF_BRIDGE_DIR), {
    cwd: "/not/a/workspace",
    alive: () => true,
    pid: env.AGENT_PDF_BRIDGE_PID,
  });
  assert.ok("bridge" in choice, JSON.stringify(choice));
  assert.equal(choice.bridge.url, bridge.info.url);
  assert.equal(choice.bridge.pid, process.pid);
  assert.equal((await readFile(shim, "utf8")).length > 0, true);
  await bridge.dispose();
  assert.deepEqual(cursor.unregistered, ["agent-pdf-viewer"]);
});

test("in Cursor, a shim that cannot be copied is started from the extension itself", async (t) => {
  const cursor = asCursor(t);
  // The shim's folder is a file, so the copy fails.
  await writeFile(path.join(folder, "blocker"), "");
  const bridge = await startAgentBridge(
    options({
      extensionUri: (await extensionWithShim()) as never,
      shim: path.join(folder, "blocker", "bridge-stdio.js"),
    }),
  );
  t.after(() => bridge.dispose());
  const [config] = cursor.registered as { server: { args: string[] } }[];
  // The extension's own file, however the platform spells its path.
  assert.equal(config!.server.args.length, 1);
  assert.equal(
    await realpath(config!.server.args[0]!),
    await realpath(
      path.join(folder, "extension", "dist", "pdf", "bridge-stdio.js"),
    ),
  );
  assert.ok(
    lines.some((line) => line.startsWith("warn Could not copy the stdio shim")),
    lines.join("\n"),
  );
});

test("outside Cursor, or with a Cursor API that cannot register, VS Code's provider gets the token in a header", async (t) => {
  vscode.cursor.mcp = {} as never;
  t.after(() => {
    vscode.cursor.mcp = undefined as never;
  });
  const bridge = await startAgentBridge(options());
  t.after(() => bridge.dispose());
  assert.deepEqual(
    vscode.outstanding().filter((kind) => kind.startsWith("mcpProvider:")),
    ["mcpProvider:lumiere.pdf.agentBridge"],
  );
});
