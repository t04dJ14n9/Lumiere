import test from "node:test";
import assert from "node:assert/strict";
import { defaultLocalOptions } from "../../../src/plugins/graph/local-options";
import { protocol } from "../../../src/plugins/graph/protocol";
import type { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";
import { uriOf } from "../views/fakes";
import { VIEW, graphFixture, nextDrawing } from "./fixture";
import { localFixture, settle as settlePane } from "./local-fixture";

const NOTES = {
  "A.md": "[[B]] [[T]] ![[pic.png]]\n",
  "B.md": "# B\n",
  "Templates/T.md": "[[A]] [[B]] #template\n",
  "Templates/pic.png": "",
};

function exclude(index: MemoryVaultIndex, ...paths: string[]) {
  for (const path of paths) {
    index.upsertFile({ ...index.file(path)!, excluded: true });
  }
}

test("excluded notes are left out of the vault graph", async (t) => {
  const fixture = await graphFixture(NOTES);
  t.after(() => fixture.root.dispose());
  exclude(fixture.memory.index, "Templates/T.md", "Templates/pic.png");
  const panel = await fixture.open();
  const drawn = await nextDrawing(panel, () =>
    panel.page.call(protocol, "ready", VIEW),
  );
  assert.deepEqual(
    drawn.nodes.map((node) => node.id),
    ["A.md", "B.md"],
  );
  assert.deepEqual(drawn.facets.tags, []);
  assert.deepEqual(drawn.facets.folders, []);
  assert.ok(drawn.nodes.every((node) => !node.missing));
});

test("the panel's Local mode still draws around an excluded note in front", async (t) => {
  const fixture = await graphFixture({
    "T.md": "[[B]]\n",
    "B.md": "# B\n",
  });
  t.after(() => fixture.root.dispose());
  exclude(fixture.memory.index, "T.md");
  const panel = await fixture.open();
  const drawn = await nextDrawing(panel, () =>
    panel.page.call(protocol, "ready", {
      ...VIEW,
      saved: true,
      mode: "local",
    }),
  );
  assert.deepEqual(drawn.nodes.map((node) => node.id).sort(), ["B.md", "T.md"]);
});

async function paneOn(focus: string, t: { after(fn: () => void): void }) {
  const fixture = await localFixture(NOTES);
  t.after(() => void fixture.root.dispose());
  exclude(fixture.memory.index, "Templates/T.md", "Templates/pic.png");
  fixture.fake.setActive(uriOf(focus));
  const pane = fixture.show();
  await fixture.ready(pane.page, {
    ...defaultLocalOptions(2),
    attachments: true,
    neighbors: true,
  });
  await settlePane();
  return pane.page.snapshots
    .at(-1)!
    .nodes.map((node) => node.id)
    .sort();
}

test("the Local Graph pane leaves excluded files out of a neighbourhood", async (t) => {
  assert.deepEqual(await paneOn("A.md", t), ["A.md", "B.md"]);
});

test("the Local Graph of an excluded note still draws it and its links", async (t) => {
  assert.deepEqual(await paneOn("Templates/T.md", t), [
    "A.md",
    "B.md",
    "Templates/T.md",
  ]);
});
