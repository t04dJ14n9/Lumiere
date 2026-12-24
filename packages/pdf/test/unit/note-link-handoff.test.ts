import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
// First: everything below imports 'vscode', which this points at the fake.
import "./support/install-fake-vscode";
import * as vscode from "./support/fake-vscode";
import { AGENT_COMMANDS } from "../../src/shared/agent-target";
import {
  addToNote,
  copyLinkForNotes,
  registerNoteLinks,
} from "../../src/extension/plugins/pdf/note-link";
import type { PdfPanel } from "../../src/extension/plugins/pdf/panel";
import type { PdfPanels } from "../../src/extension/plugins/pdf/panels";
import type { NoteTextQuery } from "../../src/host/viewer/note-text";
import {
  NOTE_LINK_COMMAND_IDS,
  NOTE_LINK_MENU_COLORS,
  noteColorCommandId,
} from "../../src/shared/command-ids";

let clipboard: string[];
let warnings: string[];
let executed: string[];
let informed: string[];
const original = {
  writeText: vscode.env.clipboard.writeText,
  showWarningMessage: vscode.window.showWarningMessage,
  asRelativePath: vscode.workspace.asRelativePath,
  executeCommand: vscode.commands.executeCommand,
  registerCommand: vscode.commands.registerCommand,
  stat: vscode.workspace.fs.stat,
  showInformationMessage: vscode.window.showInformationMessage,
  showQuickPick: vscode.window.showQuickPick,
};

beforeEach(() => {
  clipboard = [];
  warnings = [];
  executed = [];
  informed = [];
  vscode.window.showInformationMessage = async (message: string) => {
    informed.push(message);
    return undefined;
  };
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
  vscode.window.showInformationMessage = original.showInformationMessage;
  vscode.window.showQuickPick = original.showQuickPick;
  vscode.setWorkspaceFolders([]);
});

const panelAt = (path: string, rest: object) =>
  ({ uri: vscode.Uri.file(path), ...rest }) as unknown as PdfPanel;

/** A panel whose viewer answers with `text`, and what it was asked. */
function answering(
  path: string,
  text: string | undefined,
  view: object | undefined = { readingPage: 4, page: 5 },
) {
  const asked: NoteTextQuery[] = [];
  const panel = panelAt(path, {
    view,
    noteText: async (query: NoteTextQuery) => {
      asked.push(query);
      return text;
    },
  });
  return { panel, asked };
}

test("it copies what the viewer composes for the reading page, and no agent opens", async () => {
  const { panel, asked } = answering("/work/papers/attention.pdf", "> q\n");
  assert.equal(await copyLinkForNotes(panel), true);
  assert.deepEqual(asked, [
    { path: "papers/attention.pdf", format: "quote", page: 4 },
  ]);
  assert.deepEqual(clipboard, ["> q\n"]);
  assert.deepEqual(
    executed.filter((id) =>
      (Object.values(AGENT_COMMANDS) as string[]).includes(id),
    ),
    [],
    "no agent may open",
  );
  assert.deepEqual(warnings, []);
});

test("the format setting and the color go to the viewer", async () => {
  vscode.configuration.set("vscodian.pdf.noteLinkFormat", "callout");
  const { panel, asked } = answering("/work/a.pdf", "x", {});
  await copyLinkForNotes(panel, "red");
  assert.deepEqual(asked, [{ path: "a.pdf", format: "callout", color: "red" }]);
  vscode.configuration.delete("vscodian.pdf.noteLinkFormat");
});

test("with nothing to link it warns and copies nothing", async () => {
  const { panel } = answering("/work/a.pdf", undefined);
  assert.equal(await copyLinkForNotes(panel), false);
  assert.deepEqual(clipboard, []);
  assert.deepEqual(warnings, ["Open a PDF page to copy a link."]);
});

test("a PDF outside every workspace folder warns: no link a note could open", async () => {
  const { panel, asked } = answering("/elsewhere/attention.pdf", "x");
  assert.equal(await copyLinkForNotes(panel), false);
  assert.deepEqual(asked, []);
  assert.deepEqual(clipboard, []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!, /Copy Link for Notes needs the PDF to be in one/u);
});

test("Add Quote to Note hands the text to the note, and leaves the clipboard alone", async () => {
  const inserted: string[] = [];
  const { panel } = answering("/work/a.pdf", "> q\n");
  const inserter = {
    insert: async (text: string) => {
      inserted.push(text);
      return true;
    },
  };
  assert.equal(await addToNote(panel, inserter), true);
  assert.deepEqual(inserted, ["> q\n"]);
  assert.deepEqual(clipboard, []);
  assert.deepEqual(informed, []);
});

test("with no note open the quote goes to the clipboard and a message says so", async () => {
  const { panel } = answering("/work/a.pdf", "> q\n");
  assert.equal(await addToNote(panel, { insert: async () => false }), true);
  assert.equal(await addToNote(panel, undefined), true);
  assert.deepEqual(clipboard, ["> q\n", "> q\n"]);
  assert.equal(informed.length, 2);
  assert.match(informed[0]!, /No note to add to/u);
});

test("the commands act on the active PDF, each color in its own", async () => {
  const commands = new Map<string, () => Promise<unknown>>();
  vscode.commands.registerCommand = ((
    id: string,
    run: () => Promise<unknown>,
  ) => {
    commands.set(id, run);
    return original.registerCommand(id);
  }) as typeof vscode.commands.registerCommand;
  const { panel, asked } = answering("/work/a.pdf", "x");
  const picked: (readonly string[])[] = [];
  vscode.window.showQuickPick = (async (names: readonly string[]) => {
    picked.push(names);
    return "important";
  }) as unknown as typeof vscode.window.showQuickPick;
  registerNoteLinks({ active: panel } as unknown as PdfPanels, () => undefined);
  assert.deepEqual(
    [...commands.keys()].sort(),
    [
      ...Object.values(NOTE_LINK_COMMAND_IDS),
      ...NOTE_LINK_MENU_COLORS.map(noteColorCommandId),
    ].sort(),
  );
  await commands.get(noteColorCommandId("red"))!();
  await commands.get(NOTE_LINK_COMMAND_IDS.copyLinkOtherColor)!();
  assert.deepEqual(picked, [["yellow", "red", "note", "important"]]);
  assert.deepEqual(
    asked.map(({ color }) => color),
    ["red", "important"],
  );
  registerNoteLinks(
    { active: undefined } as unknown as PdfPanels,
    () => undefined,
  );
  assert.equal(
    await commands.get(NOTE_LINK_COMMAND_IDS.copyLinkForNotes)!(),
    undefined,
  );
});

test("Other Color offers only the names a link can carry", async () => {
  const commands = new Map<string, () => Promise<unknown>>();
  vscode.commands.registerCommand = ((
    id: string,
    run: () => Promise<unknown>,
  ) => {
    commands.set(id, run);
    return original.registerCommand(id);
  }) as typeof vscode.commands.registerCommand;
  vscode.configuration.set("vscodian.pdf.linkColors", {
    "r&d": "#112233",
    "c#": "#112233",
    ["x".repeat(65)]: "#112233",
    "to do": "#112233",
  });
  const picked: (readonly string[])[] = [];
  vscode.window.showQuickPick = (async (names: readonly string[]) => {
    picked.push(names);
    return undefined;
  }) as unknown as typeof vscode.window.showQuickPick;
  const { panel } = answering("/work/a.pdf", "x");
  registerNoteLinks({ active: panel } as unknown as PdfPanels, () => undefined);
  await commands.get(NOTE_LINK_COMMAND_IDS.copyLinkOtherColor)!();
  assert.deepEqual(picked, [["to do"]]);
  vscode.configuration.delete("vscodian.pdf.linkColors");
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
  const { panel, asked } = answering("/work/vault/papers/attention.pdf", "x");
  assert.equal(await copyLinkForNotes(panel), true);
  assert.equal(asked[0]?.path, "papers/attention.pdf");
});

test("the nearest vault marker decides, so a vault inside a vault links from its own root", async () => {
  markVaults("/work/vault", "/work/vault/inner");
  const { panel, asked } = answering(
    "/work/vault/inner/papers/attention.pdf",
    "x",
  );
  assert.equal(await copyLinkForNotes(panel), true);
  assert.equal(asked[0]?.path, "papers/attention.pdf");
});
