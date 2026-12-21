import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { backlinksHost } from "../../../src/plugins/backlinks/host";
import backlinks from "../../../src/plugins/backlinks/manifest";
import { VIEW_ID } from "../../../src/plugins/backlinks/tree";
import { workbenchFeatures } from "../../../src/host/workbench-features";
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

async function backlinksView() {
  const { vaults } = memoryVaults(notes);
  const fake = fakeViews();
  const root = createRoot();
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
  assert.equal(status.tooltip, "Notes that link to this note");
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
