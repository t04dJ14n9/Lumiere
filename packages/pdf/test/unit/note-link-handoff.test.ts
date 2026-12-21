import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
// First: everything below imports 'vscode', which this points at the fake.
import "./support/install-fake-vscode";
import * as vscode from "./support/fake-vscode";
import { AGENT_COMMANDS } from "../../src/shared/agent-target";
import {
  copyLinkForNotes,
  registerCopyLinkForNotes,
} from "../../src/extension/plugins/pdf/note-link";
import type { PdfPanel } from "../../src/extension/plugins/pdf/panel";
import type { PdfPanels } from "../../src/extension/plugins/pdf/panels";
import { NOTE_LINK_COMMAND_IDS } from "../../src/shared/command-ids";

let clipboard: string[];
let warnings: string[];
let executed: string[];
const original = {
  writeText: vscode.env.clipboard.writeText,
  showWarningMessage: vscode.window.showWarningMessage,
  asRelativePath: vscode.workspace.asRelativePath,
  executeCommand: vscode.commands.executeCommand,
  registerCommand: vscode.commands.registerCommand,
  stat: vscode.workspace.fs.stat,
};

beforeEach(() => {
  clipboard = [];
  warnings = [];
  executed = [];
  vscode.env.clipboard.writeText = async (text: string) => {
    clipboard.push(text);
    return undefined;
  };
  vscode.window.showWarningMessage = async (message: string) => {
    warnings.push(message);
    return undefined;
  };
  // As VS Code's: the path in its workspace folder, else the path as it is.
  vscode.workspace.asRelativePath = (uri: unknown) => {
    const { path } = uri as vscode.Uri;
    return path.startsWith("/work/") ? path.slice("/work/".length) : path;
  };
  vscode.commands.executeCommand = async (id: string) => {
    executed.push(id);
    return undefined;
  };
  vscode.setWorkspaceFolders([vscode.Uri.file("/work")]);
});

afterEach(() => {
  vscode.env.clipboard.writeText = original.writeText;
  vscode.window.showWarningMessage = original.showWarningMessage;
  vscode.workspace.asRelativePath = original.asRelativePath;
  vscode.commands.executeCommand = original.executeCommand;
  vscode.commands.registerCommand = original.registerCommand;
  vscode.workspace.fs.stat = original.stat;
  vscode.configuration.delete("vscodian.pdf.regions.enabled");
  vscode.setWorkspaceFolders([]);
});

const panelAt = (path: string, rest: object) =>
  ({ uri: vscode.Uri.file(path), ...rest }) as unknown as PdfPanel;

const snapshot = (selection: object) => ({
  selection,
  sha256: "0".repeat(64),
  selectedAt: "2026-12-05T00:00:00.000Z",
});

test("a text selection copies its quote and page link, and nothing goes to an agent chat", async () => {
  const panel = panelAt("/work/papers/attention.pdf", {
    selectionSnapshot: () =>
      snapshot({
        kind: "text",
        text: "first quoted line\n\nthird quoted line",
        pages: [{ page: 4, rects: [[72, 83, 150, 95]] }],
      }),
    view: { readingPage: 5, page: 5 },
  });
  assert.equal(await copyLinkForNotes(panel), true);
  assert.deepEqual(clipboard, [
    "> first quoted line\n>\n> third quoted line\n\n[p. 4](/papers/attention.pdf#page=4)\n",
  ]);
  assert.deepEqual(
    executed.filter((id) =>
      (Object.values(AGENT_COMMANDS) as string[]).includes(id),
    ),
    [],
    "no agent may open",
  );
  assert.deepEqual(warnings, []);
});

test("a text selection's passages, as the viewer reported them, go into its page links", async () => {
  const panel = panelAt("/work/papers/attention.pdf", {
    selectionSnapshot: () => ({
      ...snapshot({
        kind: "text",
        text: "end of one page and start of the next",
        pages: [
          { page: 4, rects: [[72, 350, 200, 362]] },
          { page: 5, rects: [[72, 40, 180, 52]] },
        ],
      }),
      passages: [
        { page: 4, fragment: { textStart: "end of one page" } },
        { page: 5, fragment: { textStart: "and start", textEnd: "the next" } },
      ],
    }),
    view: { readingPage: 5, page: 5 },
  });
  assert.equal(await copyLinkForNotes(panel), true);
  assert.deepEqual(clipboard, [
    "> end of one page and start of the next\n\n" +
      "[p. 4](/papers/attention.pdf#page=4:~:text=end%20of%20one%20page), " +
      "[p. 5](/papers/attention.pdf#page=5:~:text=and%20start,the%20next)\n",
  ]);
});

test("with nothing selected it copies the reading page's link", async () => {
  const panel = panelAt("/work/papers/my paper (v2).pdf", {
    selectionSnapshot: () => undefined,
    view: { readingPage: 4, page: 5 },
  });
  assert.equal(await copyLinkForNotes(panel), true);
  assert.deepEqual(clipboard, [
    "[p. 4](/papers/my%20paper%20%28v2%29.pdf#page=4)\n",
  ]);
});

test("a region's viewrect is written only when regions are enabled", async () => {
  const panel = panelAt("/work/papers/attention.pdf", {
    selectionSnapshot: () =>
      snapshot({ kind: "region", page: 7, rect: [150, 200, 250, 300] }),
  });
  await copyLinkForNotes(panel);
  vscode.configuration.set("vscodian.pdf.regions.enabled", true);
  await copyLinkForNotes(panel);
  assert.deepEqual(clipboard, [
    "[p. 7](/papers/attention.pdf#page=7)\n",
    "[p. 7](/papers/attention.pdf#page=7&viewrect=150,200,100,100)\n",
  ]);
});

test("with no page it warns and copies nothing", async () => {
  const panel = panelAt("/work/papers/attention.pdf", {
    selectionSnapshot: () => undefined,
    view: undefined,
  });
  assert.equal(await copyLinkForNotes(panel), false);
  assert.deepEqual(clipboard, []);
  assert.deepEqual(warnings, ["Open a PDF page to copy a link."]);
});

test("a PDF outside every workspace folder warns: no link a note could open", async () => {
  const panel = panelAt("/elsewhere/attention.pdf", {
    selectionSnapshot: () =>
      snapshot({
        kind: "text",
        text: "quoted",
        pages: [{ page: 4, rects: [[72, 83, 150, 95]] }],
      }),
    view: { readingPage: 4, page: 4 },
  });
  assert.equal(await copyLinkForNotes(panel), false);
  assert.deepEqual(clipboard, []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!, /Copy Link for Notes needs the PDF to be in one/u);
});

test("the command waits for the viewer's selection report, then copies", async () => {
  let command: (() => Promise<unknown>) | undefined;
  vscode.commands.registerCommand = ((
    id: string,
    run: () => Promise<unknown>,
  ) => {
    assert.equal(id, NOTE_LINK_COMMAND_IDS.copyLinkForNotes);
    command = run;
    return original.registerCommand(id);
  }) as typeof vscode.commands.registerCommand;
  const order: string[] = [];
  const panel = panelAt("/work/papers/attention.pdf", {
    ensureSelection: async () => {
      order.push("ensureSelection");
    },
    selectionSnapshot: () => {
      order.push("selectionSnapshot");
      return undefined;
    },
    view: { readingPage: 2, page: 2 },
  });
  registerCopyLinkForNotes({ active: panel } as unknown as PdfPanels);
  assert.equal(await command?.(), true);
  assert.deepEqual(order, ["ensureSelection", "selectionSnapshot"]);
  assert.deepEqual(clipboard, ["[p. 2](/papers/attention.pdf#page=2)\n"]);
  registerCopyLinkForNotes({ active: undefined } as unknown as PdfPanels);
  assert.equal(await command?.(), undefined);
});

/** Folders that hold a `.obsidian` marker, as Obsidian's vault marker is a folder. */
function markVaults(...folders: string[]) {
  const stat = async (uri: vscode.Uri) => {
    if (folders.some((folder) => uri.path === `${folder}/.obsidian`)) {
      return { type: vscode.FileType.Directory, size: 0 };
    }
    throw new Error("not found");
  };
  vscode.workspace.fs.stat = stat as unknown as typeof vscode.workspace.fs.stat;
}

test("in a nested vault, the link is written from the vault's folder, not the workspace's", async () => {
  markVaults("/work/vault");
  const panel = panelAt("/work/vault/papers/attention.pdf", {
    selectionSnapshot: () => undefined,
    view: { readingPage: 4, page: 5 },
  });
  assert.equal(await copyLinkForNotes(panel), true);
  assert.deepEqual(clipboard, ["[p. 4](/papers/attention.pdf#page=4)\n"]);
});

test("the nearest vault marker decides, so a vault inside a vault links from its own root", async () => {
  markVaults("/work/vault", "/work/vault/inner");
  const panel = panelAt("/work/vault/inner/papers/attention.pdf", {
    selectionSnapshot: () => undefined,
    view: { readingPage: 4, page: 5 },
  });
  assert.equal(await copyLinkForNotes(panel), true);
  assert.deepEqual(clipboard, ["[p. 4](/papers/attention.pdf#page=4)\n"]);
});
