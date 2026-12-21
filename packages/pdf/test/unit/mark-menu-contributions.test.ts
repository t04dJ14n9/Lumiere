import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ANNOTATION_COLOR_COMMAND_IDS,
  MARK_COMMAND_IDS,
  VIEW_COMMAND_IDS,
} from "../../src/shared/command-ids";
import { VIEW_ACTION_COMMANDS } from "../../src/shared/view-commands";
import { pdfContributes } from "./support/manifest";

type MenuEntry = {
  command?: string;
  submenu?: string;
  when?: string;
  group?: string;
};
type Contributes = {
  commands: { command: string; title: string; enablement?: string }[];
  menus: Record<string, MenuEntry[]>;
  submenus: { id: string; label: string }[];
  keybindings: { command: string; when?: string }[];
};

const contributes = () => pdfContributes<Contributes>();
const contextEntry = (match: (entry: MenuEntry) => boolean) =>
  contributes().menus["webview/context"]?.find(match);

test("selected text gets Highlight, Underline, Strikeout and Squiggly side by side, first", () => {
  const marks = contributes().menus["webview/context"]!.filter((entry) =>
    (entry.group ?? "").startsWith("0_mark@"),
  );
  assert.deepEqual(
    marks.slice(0, 4).map((entry) => [entry.command, entry.group]),
    [
      [MARK_COMMAND_IDS.highlight, "0_mark@1"],
      [MARK_COMMAND_IDS.underline, "0_mark@2"],
      [MARK_COMMAND_IDS.strikeout, "0_mark@3"],
      [MARK_COMMAND_IDS.squiggly, "0_mark@4"],
    ],
  );
  for (const entry of marks.slice(0, 4)) {
    assert.match(entry.when ?? "", /webviewId == 'vscodian\.pdf\.viewer'/u);
    assert.match(entry.when ?? "", /vscodian\.pdf\.hasTextSelection/u);
  }
});

test("there is no Add Annotation and no Mark Text submenu: Copy Link for Agents hands text to an agent", () => {
  const ids = new Set(contributes().commands.map((entry) => entry.command));
  assert.equal(ids.has("vscodian.pdf.addAnnotation"), false);
  assert.equal(contributes().menus["vscodian.pdf.markText"], undefined);
  assert.equal(
    contributes().submenus.some(
      (submenu) => submenu.id === "vscodian.pdf.markText",
    ),
    false,
  );
  assert.ok(
    contextEntry((entry) => entry.command === "vscodian.pdf.copyLinkForAgent"),
  );
});

test("a mark gets Edit Note…, Change Color and Delete, and nothing else does", () => {
  const entries = [
    contextEntry(
      (entry) => entry.command === VIEW_COMMAND_IDS.editAnnotationNote,
    ),
    contextEntry((entry) => entry.submenu === "vscodian.pdf.annotationColor"),
    contextEntry(
      (entry) => entry.command === VIEW_COMMAND_IDS.deleteAnnotation,
    ),
  ];
  for (const entry of entries) {
    assert.ok(entry?.when);
    assert.match(entry.when, /vscodian\.pdf\.hasAnnotationSelection/u);
    // Neither any selection nor the removed Annotate mode gates them.
    assert.doesNotMatch(
      entry.when.replace(/hasAnnotationSelection/gu, ""),
      /hasSelection|vscodian\.pdf\.tool/u,
    );
  }
  assert.deepEqual(
    contributes().menus["vscodian.pdf.annotationColor"]?.map(
      (entry) => entry.command,
    ),
    ANNOTATION_COLOR_COMMAND_IDS.map((command) => command.id),
  );
  const labels = Object.fromEntries(
    contributes().submenus.map((submenu) => [submenu.id, submenu.label]),
  );
  assert.equal(labels["vscodian.pdf.annotationColor"], "Change Color");
});

test("the mark entries sit between the agent group and the view groups", () => {
  const groups = contributes()
    .menus["webview/context"]!.map((entry) => entry.group ?? "")
    .map((group) => group.split("@")[0]!);
  const sorted = [...new Set(groups)].sort();
  const mark = sorted.indexOf("0_mark");
  assert.ok(mark > sorted.indexOf("0_agent"));
  assert.ok(mark < sorted.indexOf("1_pdfView"));
});

test("there is no Annotate mode, tool picker or colour picker any more", () => {
  const ids = new Set(contributes().commands.map((entry) => entry.command));
  for (const removed of [
    "vscodian.pdf.selectAnnotateTool",
    "vscodian.pdf.toggleAnnotateTool",
    "vscodian.pdf.pickAnnotationTool",
    "vscodian.pdf.pickAnnotationColor",
  ]) {
    assert.equal(ids.has(removed), false, removed);
  }
  const text = JSON.stringify(contributes());
  assert.doesNotMatch(text, /vscodian\.pdf\.tool == 'annotate'/u);
  for (const tool of ["highlight", "underline", "strikeout"] as const) {
    const shortcut = contributes().keybindings.find(
      (entry) => entry.command === MARK_COMMAND_IDS[tool],
    );
    assert.match(shortcut?.when ?? "", /vscodian\.pdf\.hasTextSelection/u);
  }
});

test("each mark and colour command sends its viewer action", () => {
  const actions = new Map(
    VIEW_ACTION_COMMANDS.map((command) => [command.id, command.action]),
  );
  assert.deepEqual(actions.get(MARK_COMMAND_IDS.squiggly), {
    action: "markSelection",
    tool: "squiggly",
  });
  assert.deepEqual(actions.get("vscodian.pdf.annotationColor.blue"), {
    action: "setMarkColor",
    color: "#4DABF7",
  });
  assert.deepEqual(actions.get(VIEW_COMMAND_IDS.deleteAnnotation), {
    action: "deleteSelectedAnnotations",
  });
  // Edit Note… opens the mark's note card, where the note is written.
  assert.deepEqual(actions.get(VIEW_COMMAND_IDS.editAnnotationNote), {
    action: "editMarkNote",
  });
});

test("selected text also gets Highlight with Note, after the four marks", () => {
  const entry = contextEntry(
    (item) => item.command === VIEW_COMMAND_IDS.highlightWithNote,
  );
  assert.equal(entry?.group, "0_mark@5");
  assert.match(entry?.when ?? "", /webviewId == 'vscodian\.pdf\.viewer'/u);
  assert.match(entry?.when ?? "", /vscodian\.pdf\.hasTextSelection/u);
  const command = contributes().commands.find(
    (item) => item.command === VIEW_COMMAND_IDS.highlightWithNote,
  );
  assert.equal(command?.title, "Highlight with Note");
  assert.match(command?.enablement ?? "", /vscodian\.pdf\.hasTextSelection/u);
  const action = VIEW_ACTION_COMMANDS.find(
    (item) => item.id === VIEW_COMMAND_IDS.highlightWithNote,
  )?.action;
  assert.deepEqual(action, { action: "highlightWithNote" });
});
