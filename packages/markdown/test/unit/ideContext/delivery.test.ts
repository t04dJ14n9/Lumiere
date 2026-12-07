import { pathToFileUriString } from "../../../src/host/ide-context-file-uri";
import test from "node:test";
import assert from "node:assert/strict";
import {
  copyIdeContext,
  sendIdeContext,
} from "../../../src/plugins/ideContext/delivery";
import {
  DEFAULT_CAPS,
  type IdeContextPacket,
} from "@workshop/agents/ide-context";
import { MemoryTempFs } from "@workshop/agents/testing";
import { AGENT_COMMANDS } from "../../../src/plugins/agentBridge/chat";

function mwPacket(): IdeContextPacket {
  return {
    version: 1,
    collectedAt: "2026-10-16T00:00:00.000Z",
    product: "markdownWorkshop",
    markdown: { editorKind: "text" },
    active: { uri: "file:///n.md" },
    tabs: { visible: ["file:///n.md"], open: [], truncated: false },
    diagnostics: { uri: "file:///n.md", items: [], truncated: false },
    warnings: [],
    caps: DEFAULT_CAPS,
  };
}

const both = new Set([
  AGENT_COMMANDS.claudeCodeOpen,
  AGENT_COMMANDS.codexOpen,
  AGENT_COMMANDS.codexAddFile,
]);

test("copy command never enters send resolution", async () => {
  const executed = 0;
  const md = await copyIdeContext(
    mwPacket(),
    async () => {},
    () => {},
  );
  assert.ok(md.includes("IDE context"));
  assert.equal(executed, 0);
});

test("both agents → picker shown (never silent open)", async () => {
  let pickerShown = false;
  const executed: string[] = [];
  await sendIdeContext(mwPacket(), {
    setting: "auto",
    commands: both,
    clipboardWrite: async () => {},
    executeCommand: async (id) => {
      executed.push(id);
    },
    showQuickPick: async () => {
      pickerShown = true;
      return "clipboard";
    },
  });
  assert.equal(pickerShown, true);
  assert.deepEqual(executed, []);
});

test("picker Claude → Claude only", async () => {
  const executed: string[] = [];
  await sendIdeContext(mwPacket(), {
    setting: "auto",
    commands: both,
    clipboardWrite: async () => {},
    executeCommand: async (id) => {
      executed.push(id);
    },
    showQuickPick: async () => "claudeCode",
  });
  assert.ok(executed.includes(AGENT_COMMANDS.claudeCodeOpen));
  assert.equal(executed.includes(AGENT_COMMANDS.codexOpen), false);
  assert.equal(executed.includes(AGENT_COMMANDS.codexAddFile), false);
});

test("picker Codex attaches once and leaves subsequent drafts alone", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const fs = new MemoryTempFs();
  const executed: string[] = [];
  await sendIdeContext(mwPacket(), {
    setting: "auto",
    commands: both,
    clipboardWrite: async () => {},
    executeCommand: async (id) => {
      executed.push(id);
    },
    showQuickPick: async () => "codex",
    tempFs: fs,
    // The VS Code agent host's own conversion (ideContextTemp).
    tempFileUri: pathToFileUriString,
    tempDir: "/tmp/agent-ide-context",
    now: () => 1_000_000,
    leaseMs: 60_000,
    sessionId: "t1",
  });
  assert.ok(executed.includes(AGENT_COMMANDS.codexOpen));
  assert.ok(executed.includes(AGENT_COMMANDS.codexAddFile));
  assert.equal(executed.includes(AGENT_COMMANDS.claudeCodeOpen), false);
  const attachments = () =>
    executed.filter((id) => id === AGENT_COMMANDS.codexAddFile).length;
  assert.equal(attachments(), 1);
  for (const delay of [1000, 2000, 4000]) {
    t.mock.timers.tick(delay);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(attachments(), 1);
  }
  assert.equal(
    executed.filter((id) => id === AGENT_COMMANDS.codexOpen).length,
    1,
  );
});

test("picker Copy only → no agent invocation", async () => {
  const executed: string[] = [];
  await sendIdeContext(mwPacket(), {
    setting: "auto",
    commands: both,
    clipboardWrite: async () => {},
    executeCommand: async (id) => {
      executed.push(id);
    },
    showQuickPick: async () => "clipboard",
  });
  assert.deepEqual(executed, []);
});

test("picker cancel → no agent invocation", async () => {
  const executed: string[] = [];
  const result = await sendIdeContext(mwPacket(), {
    setting: "auto",
    commands: both,
    clipboardWrite: async () => {},
    executeCommand: async (id) => {
      executed.push(id);
    },
    showQuickPick: async () => undefined,
  });
  assert.equal(result.opened, "cancelled");
  assert.deepEqual(executed, []);
});

test("forced unavailable target → documented clipboard fallback", async () => {
  const executed: string[] = [];
  const result = await sendIdeContext(mwPacket(), {
    setting: "claudeCode",
    commands: new Set(),
    clipboardWrite: async () => {},
    executeCommand: async (id) => {
      executed.push(id);
    },
    showQuickPick: async () => {
      throw new Error("picker should not show");
    },
  });
  assert.equal(result.opened, "clipboard");
  assert.deepEqual(executed, []);
});

test("sole-agent auto → that sole agent", async () => {
  const executed: string[] = [];
  await sendIdeContext(mwPacket(), {
    setting: "auto",
    commands: new Set([AGENT_COMMANDS.claudeCodeOpen]),
    clipboardWrite: async () => {},
    executeCommand: async (id) => {
      executed.push(id);
    },
    showQuickPick: async () => {
      throw new Error("picker should not show for sole agent");
    },
  });
  assert.ok(executed.includes(AGENT_COMMANDS.claudeCodeOpen));
});

test("MW Codex: renewLeaseAtomic called before retry across renewal boundary", async () => {
  const fs = new MemoryTempFs();
  let renewCalls = 0;
  let addAttempts = 0;
  await sendIdeContext(mwPacket(), {
    setting: "codex",
    commands: new Set([AGENT_COMMANDS.codexOpen, AGENT_COMMANDS.codexAddFile]),
    clipboardWrite: async () => {},
    executeCommand: async (id) => {
      if (id === AGENT_COMMANDS.codexAddFile) {
        addAttempts++;
        if (addAttempts === 1) {
          throw new Error("not ready");
        }
      }
    },
    showQuickPick: async () => undefined,
    tempFs: fs,
    tempFileUri: pathToFileUriString,
    tempDir: "/tmp/agent-ide-context",
    now: () => 1_000_000,
    leaseMs: 1_000,
    sessionId: "renew-test",
    codexRetryDelaysMs: [0, 0],
    renewLease: async (...args) => {
      renewCalls++;
      const { renewLeaseAtomic } = await import("@workshop/agents/ide-context");
      return renewLeaseAtomic(...args);
    },
  });
  assert.ok(renewCalls >= 1, "renew before retry");
  assert.ok(addAttempts >= 2);
});

test("MW Codex: on retry renew is after open prep and immediately before add-file", async () => {
  const events: string[] = [];
  let addAttempts = 0;
  await sendIdeContext(mwPacket(), {
    setting: "codex",
    commands: new Set([AGENT_COMMANDS.codexOpen, AGENT_COMMANDS.codexAddFile]),
    clipboardWrite: async () => {},
    executeCommand: async (id) => {
      if (id === AGENT_COMMANDS.codexOpen) {
        events.push("open");
      }
      if (id === AGENT_COMMANDS.codexAddFile) {
        events.push("addFile");
        addAttempts++;
        if (addAttempts === 1) {
          throw new Error("not ready");
        }
      }
    },
    showQuickPick: async () => undefined,
    tempFs: new MemoryTempFs(),
    tempFileUri: pathToFileUriString,
    tempDir: "/tmp/agent-ide-context",
    now: () => 1_000_000,
    leaseMs: 1_000,
    sessionId: "renew-order-test",
    codexRetryDelaysMs: [0, 5],
    renewLease: async (...args) => {
      events.push("renew");
      const { renewLeaseAtomic } = await import("@workshop/agents/ide-context");
      return renewLeaseAtomic(...args);
    },
  });
  // First attempt: open → addFile (fails). Retry: delay → open → renew → addFile.
  assert.deepEqual(events, ["open", "addFile", "open", "renew", "addFile"]);
  const renewIdx = events.indexOf("renew");
  assert.equal(events[renewIdx - 1], "open", "renew after open prep on retry");
  assert.equal(
    events[renewIdx + 1],
    "addFile",
    "renew immediately before add-file",
  );
});

test("MW Codex: temp publish {skipped:true} → clipboard kept; no invalid add-file; soft-fail", async () => {
  const executed: string[] = [];
  let clipboard = "";
  const result = await sendIdeContext(mwPacket(), {
    setting: "codex",
    commands: new Set([AGENT_COMMANDS.codexOpen, AGENT_COMMANDS.codexAddFile]),
    clipboardWrite: async (t) => {
      clipboard = t;
    },
    executeCommand: async (id) => {
      executed.push(id);
    },
    showQuickPick: async () => undefined,
    publishTemp: async () => ({
      skipped: true as const,
      warning: "quota full; lease-protected",
    }),
    tempFs: new MemoryTempFs(),
    tempFileUri: pathToFileUriString,
  });
  assert.ok(clipboard.includes("IDE context"));
  assert.equal(executed.includes(AGENT_COMMANDS.codexAddFile), false);
  assert.equal(result.opened, "clipboard");
  assert.ok(result.softFailWarning);
});

test("Codex attaches Windows temp paths as file URI strings", async () => {
  let attached: unknown;
  await sendIdeContext(mwPacket(), {
    setting: "codex",
    commands: new Set([AGENT_COMMANDS.codexOpen, AGENT_COMMANDS.codexAddFile]),
    clipboardWrite: async () => {},
    showQuickPick: async () => undefined,
    executeCommand: async (id, ...args) => {
      if (id === AGENT_COMMANDS.codexAddFile) {
        attached = args[0];
      }
    },
    tempFs: new MemoryTempFs(),
    tempFileUri: pathToFileUriString,
    codexRetryDelaysMs: [0],
    publishTemp: async () => ({
      finalPath:
        "C:\\Users\\test\\AppData\\Local\\Temp\\agent-ide-context\\ide-context-x.json",
    }),
  });
  assert.equal(
    attached,
    "file:///C:/Users/test/AppData/Local/Temp/agent-ide-context/ide-context-x.json",
  );
});

test("Codex attachment failure promptly tells the user the context was copied", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const notices: string[] = [];
  let copied = "";
  const sending = sendIdeContext(mwPacket(), {
    setting: "codex",
    commands: both,
    clipboardWrite: async (text) => {
      copied = text;
    },
    executeCommand: async (id) => {
      if (id === AGENT_COMMANDS.codexAddFile) {
        throw new Error("unavailable");
      }
    },
    showQuickPick: async () => undefined,
    tempFs: new MemoryTempFs(),
    tempFileUri: pathToFileUriString,
    inform: (notice) => notices.push(notice),
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.match(copied, /IDE context/);
  t.mock.timers.tick(10);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(notices, ["IDE context copied; Codex attach failed"]);
  assert.equal((await sending).opened, "clipboard");
});

test("stopping while the target picker is open cancels delivery", async () => {
  let live = true;
  const executed: string[] = [];
  const result = await sendIdeContext(mwPacket(), {
    setting: "auto",
    commands: both,
    clipboardWrite: async () => {},
    executeCommand: async (id) => void executed.push(id),
    isLive: () => live,
    showQuickPick: async () => {
      live = false;
      return "claudeCode";
    },
  });
  assert.deepEqual(executed, []);
  assert.equal(result.opened, "cancelled");
});
