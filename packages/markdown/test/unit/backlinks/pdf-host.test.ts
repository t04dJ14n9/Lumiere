import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { backlinksHost } from "../../../src/plugins/backlinks/host";
import backlinks from "../../../src/plugins/backlinks/manifest";
import { VIEW_ID } from "../../../src/plugins/backlinks/tree";
import { workbenchFeatures } from "../../../src/host/workbench-features";
import { readPdfLinkFragment } from "../../../../pdf/src/shared/pdf-link-reader";
import { MARKDOWN_EDITOR } from "../../../src/shared/editor-provider";
import { provideHostServices } from "../../../src/shared/host";
import {
  fakeViews,
  hostWith,
  memoryVaults,
  render,
  uriOf,
  wait,
} from "../views/fakes";

const notes = {
  "Target.md": "# Target",
  "papers/a.pdf": "",
  "papers/lonely.pdf": "",
  "N1.md": "[[Target]] [p. 1](papers/a.pdf#page=1) [p. 2](papers/a.pdf#page=2)",
  "N2.md": "![[a.pdf#page=3]]",
  "N3.md": "[[papers/lonely.pdf]]",
};

/** The page the reader is on in the PDF in front, as VSCodian PDF says it. */
function fakeReading() {
  const listeners = new Set<() => void>();
  let current: number | undefined;
  return {
    service: {
      page: () => current,
      onChange(listener: () => void) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    },
    turnTo(page: number | undefined) {
      current = page;
      listeners.forEach((listener) => listener());
    },
  };
}

async function backlinksView(files: Record<string, string> = notes) {
  const { vaults } = memoryVaults(files);
  const fake = fakeViews();
  const reading = fakeReading();
  const root = createRoot();
  root.provide("pdfLinkFragments", { read: readPdfLinkFragment });
  root.provide("pdfReading", reading.service);
  root.provide("vaults", vaults);
  const host = hostWith(fake);
  provideHostServices(root, host);
  workbenchFeatures(root, host.settings, [
    { manifest: backlinks, plugin: backlinksHost },
  ]);
  await root.settled();
  await wait();
  return {
    fake,
    vaults,
    reading,
    root,
    view: fake.trees.get(VIEW_ID)!,
    status: fake.statuses.get("vscodian.markdown.backlinks")!,
  };
}

test("the view and the status bar follow a PDF tab, and a note tab again", async () => {
  const { fake, root, view, status } = await backlinksView();
  assert.equal(view.message, "Open a note or PDF to see its backlinks.");
  assert.equal(status.text, undefined);

  fake.setActivePdf(uriOf("papers/a.pdf"));
  await wait(400);
  assert.equal(view.message, undefined);
  assert.equal(status.text, "2 backlinks", "notes, not links: N1 links twice");
  assert.equal(status.tooltip, "Notes that link to this PDF");
  assert.deepEqual(await render(view.source, 1), [
    ["Linked mentions (2)", ["N1 (2)", "N2 (1)"]],
  ]);

  fake.setActivePdf(uriOf("papers/lonely.pdf"));
  await wait(400);
  assert.equal(status.text, "1 backlink");

  fake.setActive(uriOf("Target.md"), MARKDOWN_EDITOR.viewType);
  await wait(400);
  assert.equal(status.text, "1 backlink");
  assert.equal(status.tooltip, "Links to this note");
  assert.deepEqual(
    (await view.source.roots()).map((node) => node.label),
    ["Linked mentions", "Unlinked mentions"],
  );

  fake.setActivePdf(uriOf("papers/a.pdf"));
  await wait(400);
  assert.equal(status.text, "2 backlinks");
  await root.dispose();
});

test("a PDF outside every vault, or no tab, shows the empty state and no count", async () => {
  const { fake, root, view, status } = await backlinksView();
  fake.setActivePdf(uriOf("papers/a.pdf"));
  await wait(400);
  assert.notEqual(status.text, undefined);

  fake.setActivePdf("file:///elsewhere/a.pdf");
  await wait(400);
  assert.equal(view.message, "Open a note or PDF to see its backlinks.");
  assert.equal(status.text, undefined);
  assert.deepEqual(await view.source.roots(), []);

  fake.setActivePdf(uriOf("papers/a.pdf"));
  await wait(400);
  fake.setActivePdf(undefined);
  await wait(400);
  assert.equal(view.message, "Open a note or PDF to see its backlinks.");
  assert.equal(status.text, undefined);
  await root.dispose();
});

const pages = {
  "papers/a.pdf": "",
  "Late.md": "[b](papers/a.pdf#page=2)\n\n[[a.pdf#page=1]]\n\n[[a.pdf]]",
  "Other.md": "[c](papers/a.pdf#page=3)",
};

test("a note's links to a PDF are listed by page, those naming none first", async () => {
  const { fake, root, view } = await backlinksView(pages);
  fake.setActivePdf(uriOf("papers/a.pdf"));
  await wait(400);
  const [linked] = await view.source.roots();
  const [late] = await view.source.children(linked!);
  const rows = await view.source.children(late!);
  assert.deepEqual(
    rows.map((row) => row.label),
    ["[[a.pdf]]", "p. 1", "p. 2"],
  );
  await root.dispose();
});

test("Only This Page lists the links to the page being read, and follows it", async () => {
  const { fake, root, view, status, reading } = await backlinksView(pages);
  fake.settings["backlinks.onlyThisPage"] = true;
  fake.setActivePdf(uriOf("papers/a.pdf"));
  await wait(400);
  // No page reported yet: everything.
  assert.equal(status.text, "2 backlinks");

  reading.turnTo(2);
  await wait();
  assert.equal(status.text, "1 backlink");
  assert.deepEqual(await render(view.source, 1), [
    ["Linked mentions (1)", ["Late (1)"]],
  ]);
  const [linked] = await view.source.roots();
  const [late] = await view.source.children(linked!);
  const rows = await view.source.children(late!);
  assert.deepEqual(
    rows.map((row) => row.label),
    ["p. 2"],
  );

  reading.turnTo(3);
  await wait();
  assert.deepEqual(await render(view.source, 1), [
    ["Linked mentions (1)", ["Other (1)"]],
  ]);

  reading.turnTo(9);
  await wait();
  assert.equal(status.text, "0 backlinks");
  await root.dispose();
});

test("selecting a PDF's line shows its place in the PDF and opens the note off it", async () => {
  const { fake, root, view, vaults } = await backlinksView(pages);
  const calls: unknown[][] = [];
  let column = undefined as number | undefined;
  fake.host.hostCommands.execute = async (...args: unknown[]) =>
    void calls.push(args);
  fake.host.activeEditor.column = () => 1;
  fake.host.activeEditor.otherColumnOf = () => column;
  vaults.open = async (...args: unknown[]) => void calls.push(args);
  fake.setActivePdf(uriOf("papers/a.pdf"));
  await wait(400);
  const [linked] = await view.source.roots();
  const [, other] = await view.source.children(linked!);
  const [row] = await view.source.children(other!);
  const open = () =>
    fake.commands.get(row!.command!.id)!(...row!.command!.args!);

  calls.length = 0;
  await open();
  // The note first, then the PDF again: VS Code makes the group a note opens
  // into the active one, and the reader's is the PDF's.
  const shown = [
    "vscodian.pdf.openLocation",
    `${uriOf("papers/a.pdf")}#page=3`,
    undefined,
    { viewColumn: 1 },
  ];
  assert.deepEqual(calls, [
    [uriOf("Other.md"), { offset: 0, preserveFocus: true, side: true }],
    shown,
  ]);

  calls.length = 0;
  column = 2;
  await open();
  assert.deepEqual(calls, [
    [uriOf("Other.md"), { offset: 0, preserveFocus: true, column: 2 }],
    shown,
  ]);
  await root.dispose();
});
