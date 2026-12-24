import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
// First: everything below imports 'vscode', which this points at the fake.
import "./support/install-fake-vscode";
import * as vscode from "./support/fake-vscode";
import { AGENT_COMMANDS } from "../../src/shared/agent-target";
import { pageReferenceText } from "../../src/shared/agent-text";
import { AgentHandoff } from "../../src/extension/plugins/agentBridge/handoff";
import type { PdfPanel } from "../../src/extension/plugins/pdf/panel";

let clipboard: string[];
let warnings: string[];
let info: string[];
let executed: string[];
const original = {
  writeText: vscode.env.clipboard.writeText,
  showWarningMessage: vscode.window.showWarningMessage,
  showInformationMessage: vscode.window.showInformationMessage,
  asRelativePath: vscode.workspace.asRelativePath,
  executeCommand: vscode.commands.executeCommand,
  getCommands: vscode.commands.getCommands,
};

beforeEach(() => {
  clipboard = [];
  warnings = [];
  info = [];
  executed = [];
  vscode.env.clipboard.writeText = async (text: string) => {
    clipboard.push(text);
    return undefined;
  };
  vscode.window.showWarningMessage = async (message: string) => {
    warnings.push(message);
    return undefined;
  };
  vscode.window.showInformationMessage = async (message: string) => {
    info.push(message);
    return undefined;
  };
  vscode.workspace.asRelativePath = () => "papers/attention.pdf";
  vscode.commands.getCommands = async () => [
    AGENT_COMMANDS.claudeCodeOpen,
    AGENT_COMMANDS.codexOpen,
    AGENT_COMMANDS.codexAddFile,
  ];
  vscode.commands.executeCommand = async (id: string, ..._args: unknown[]) => {
    executed.push(id);
    if (id === "setContext") {
      return undefined;
    }
    return undefined;
  };
  vscode.configuration.set(
    "vscodian.pdf.copyLinkForAgent.target",
    "claudeCode",
  );
  vscode.env.appName = "Cursor";
});

afterEach(() => {
  vscode.env.clipboard.writeText = original.writeText;
  vscode.window.showWarningMessage = original.showWarningMessage;
  vscode.window.showInformationMessage = original.showInformationMessage;
  vscode.workspace.asRelativePath = original.asRelativePath;
  vscode.commands.executeCommand = original.executeCommand;
  vscode.commands.getCommands = original.getCommands;
  vscode.configuration.delete("vscodian.pdf.copyLinkForAgent.target");
  vscode.env.appName = "Visual Studio Code";
});

test("copyLinkForAgent with no selection copies pageReferenceText for readingPage", async () => {
  const panel = {
    uri: vscode.Uri.file("/work/papers/attention.pdf"),
    selectionSnapshot: () => undefined,
    view: { readingPage: 4, page: 5 },
  } as unknown as PdfPanel;

  const handoff = new AgentHandoff(() => undefined);
  assert.equal(await handoff.copyLinkForAgent(panel), true);

  assert.deepEqual(clipboard, [
    pageReferenceText({ path: "papers/attention.pdf" }, 4),
  ]);
  assert.deepEqual(
    executed.filter((id) =>
      Object.values(AGENT_COMMANDS).includes(
        id as (typeof AGENT_COMMANDS)[keyof typeof AGENT_COMMANDS],
      ),
    ),
    [],
    "no agent may open",
  );
  assert.deepEqual(info, [], "no paste / chat hint");
  assert.deepEqual(warnings, []);
});

test("Copy Link for Agents only copies, even when the setting names an agent", async () => {
  vscode.configuration.set("vscodian.pdf.copyLinkForAgent.target", "codex");
  const panel = {
    uri: vscode.Uri.file("/work/papers/attention.pdf"),
    selectionSnapshot: () => undefined,
    view: { readingPage: 4, page: 5 },
  } as unknown as PdfPanel;

  assert.equal(
    await new AgentHandoff(() => undefined).copyLinkForAgent(panel),
    true,
  );
  assert.deepEqual(clipboard, [
    pageReferenceText({ path: "papers/attention.pdf" }, 4),
  ]);
  assert.deepEqual(
    executed.filter((id) =>
      Object.values(AGENT_COMMANDS).includes(
        id as (typeof AGENT_COMMANDS)[keyof typeof AGENT_COMMANDS],
      ),
    ),
    [],
    "no agent may open",
  );
});

test("copyLinkForAgent with no page warns and copies nothing", async () => {
  const panel = {
    uri: vscode.Uri.file("/work/papers/attention.pdf"),
    selectionSnapshot: () => undefined,
    view: undefined,
  } as unknown as PdfPanel;

  const handoff = new AgentHandoff(() => undefined);
  assert.equal(await handoff.copyLinkForAgent(panel), false);
  assert.deepEqual(clipboard, []);
  assert.deepEqual(warnings, ["Open a PDF page to copy a link."]);
  assert.deepEqual(
    executed.filter((id) =>
      Object.values(AGENT_COMMANDS).includes(
        id as (typeof AGENT_COMMANDS)[keyof typeof AGENT_COMMANDS],
      ),
    ),
    [],
  );
});

const selected = {
  selection: {
    kind: "text" as const,
    text: "Scaled dot-product attention",
    pages: [
      {
        page: 3,
        rects: [
          [72, 83, 150, 95],
          [72, 95, 206, 104],
        ] as [number, number, number, number][],
      },
    ],
  },
  sha256: "ab".repeat(32),
};

test("copyLinkForAgent with a selection copies its locator and quote", async () => {
  const panel = {
    uri: vscode.Uri.file("/work/papers/attention.pdf"),
    selectionSnapshot: () => selected,
  } as unknown as PdfPanel;

  const handoff = new AgentHandoff(() => undefined);
  assert.equal(await handoff.copyLinkForAgent(panel), true);

  assert.deepEqual(clipboard, [
    "@papers/attention.pdf#page=3\n\n> Scaled dot-product attention\n",
  ]);
});

// The snapshot awaits region storage. A selection change during that wait must
// not pair the old text with the new selection's file hash.
test("snapshot keeps one selection when the pane changes while it is made", async () => {
  for (const clear of [false, true]) {
    let current: typeof selected | undefined = selected;
    const panel = {
      uri: vscode.Uri.file("/work/papers/attention.pdf"),
      selectionSnapshot: () => current,
    } as unknown as PdfPanel;
    const pending = new AgentHandoff(() => undefined).snapshot(panel);
    current = clear
      ? undefined
      : {
          selection: { ...selected.selection, text: "Another selection" },
          sha256: "ef".repeat(32),
        };
    const snapshot = await pending;
    assert.equal(snapshot?.selection, selected.selection);
    assert.equal(snapshot?.sha256, selected.sha256);
  }
});

const longText = `${"word ".repeat(200)}and the last words`;
const long = {
  selection: {
    kind: "text" as const,
    text: longText,
    pages: [
      { page: 3, rects: selected.selection.pages[0]!.rects },
      { page: 4, rects: selected.selection.pages[0]!.rects },
    ],
  },
  sha256: "ab".repeat(32),
  // The viewer could not tell page 4's passage from another.
  passages: [
    {
      page: 3,
      fragment: { textStart: "First words", textEnd: "last words" },
    },
  ],
};

test("a long selection is copied as locators that name the passage; an agent that asks gets the words", async () => {
  const panel = {
    uri: vscode.Uri.file("/work/papers/attention.pdf"),
    selectionSnapshot: () => long,
  } as unknown as PdfPanel;

  const handoff = new AgentHandoff(() => undefined);
  assert.equal(await handoff.copyLinkForAgent(panel), true);

  assert.deepEqual(clipboard, [
    "@papers/attention.pdf#page=3:~:text=First%20words,last%20words\n" +
      "@papers/attention.pdf#page=4\n",
  ]);
  const snapshot = await handoff.snapshot(panel);
  assert.equal(
    snapshot?.agentText,
    `@papers/attention.pdf#page=3\n@papers/attention.pdf#page=4\n\n> ${longText}\n`,
  );
});
