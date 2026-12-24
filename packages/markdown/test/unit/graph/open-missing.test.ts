import assert from "node:assert/strict";
import test from "node:test";
import { localProtocol } from "../../../src/plugins/graph/local-protocol";
import { defaultLocalOptions } from "../../../src/plugins/graph/local-options";
import { protocol } from "../../../src/plugins/graph/protocol";
import type { HostServices, Navigation } from "../../../src/shared/host";
import { VIEW, graphFixture, nextDrawing } from "./fixture";
import { localFixture, settle } from "./local-fixture";

const NOTES = { "A.md": "[[Gone]] [[folder/New]] [[B]]\n", "B.md": "# B\n" };
const ROOT = "memory:///vault";

/**
 * Records what a click asks to create, and answers as navigation does: a path
 * that names one of `folders` is revealed, and names no file to open.
 */
function creating(
  requests: Parameters<Navigation["resolve"]>[0][],
  folders: readonly string[] = [],
) {
  return (host: HostServices) => {
    host.navigation.resolve = async (request) => {
      requests.push(request);
      return folders.includes(request.path)
        ? undefined
        : `${request.root}/${request.path}`;
    };
  };
}

test("a click on a missing note creates it from the vault root and opens it", async (t) => {
  const requests: Parameters<Navigation["resolve"]>[0][] = [];
  const fixture = await graphFixture(NOTES, undefined, creating(requests));
  t.after(() => fixture.root.dispose());
  const panel = await fixture.open();
  const drawn = await nextDrawing(panel, () =>
    panel.page.call(protocol, "ready", VIEW),
  );
  const open = (nodeId: string, generation = drawn.generation) =>
    panel.page.call(protocol, "open", {
      scopeId: drawn.scopeId,
      nodeId,
      generation,
      newTab: false,
    });

  await open("/unresolved/Gone");
  // No note is in front of the graph: "the same folder" is the vault root.
  assert.deepEqual(requests, [
    {
      root: ROOT,
      source: `${ROOT}/`,
      path: "Gone.md",
      create: true,
      folderNote: "",
    },
  ]);
  assert.deepEqual(fixture.memory.opened.at(-1), { uri: `${ROOT}/Gone.md` });

  await open("/unresolved/folder/New");
  assert.equal(requests.at(-1)!.path, "folder/New.md");

  await open("/unresolved/Other");
  await open("/unresolved/Gone", drawn.generation - 1);
  assert.equal(requests.length, 2, "only dots on screen are created");
});

test("a missing note named like a folder, or a base, is made and not something else", async (t) => {
  const requests: Parameters<Navigation["resolve"]>[0][] = [];
  const fixture = await graphFixture(
    { "A.md": "[[Projects]] [[drafts/]] [[all.base]]\n", "Projects/x.md": "" },
    undefined,
    creating(requests, ["Projects", "drafts", "drafts/"]),
  );
  t.after(() => fixture.root.dispose());
  const panel = await fixture.open();
  const drawn = await nextDrawing(panel, () =>
    panel.page.call(protocol, "ready", VIEW),
  );
  for (const [name, file] of [
    ["Projects", "Projects.md"],
    ["drafts/", "drafts.md"],
    ["all.base", "all.base"],
  ]) {
    await panel.page.call(protocol, "open", {
      scopeId: drawn.scopeId,
      nodeId: `/unresolved/${name}`,
      generation: drawn.generation,
    });
    assert.deepEqual(fixture.memory.opened.at(-1), { uri: `${ROOT}/${file}` });
  }
});

test("a missing dot whose note has since appeared opens it and creates nothing", async (t) => {
  const requests: Parameters<Navigation["resolve"]>[0][] = [];
  const fixture = await graphFixture(NOTES, undefined, creating(requests));
  t.after(() => fixture.root.dispose());
  const panel = await fixture.open();
  const drawn = await nextDrawing(panel, () =>
    panel.page.call(protocol, "ready", VIEW),
  );
  // In a folder, and before the graph has heard of it: the dot is still drawn.
  fixture.memory.index.upsertFile({
    uri: `${ROOT}/sub/Gone.md`,
    path: "sub/Gone.md",
    mtime: 1,
    size: 1,
  });
  await panel.page.call(protocol, "open", {
    scopeId: drawn.scopeId,
    nodeId: "/unresolved/Gone",
    generation: drawn.generation,
  });
  assert.deepEqual(requests, []);
  assert.deepEqual(fixture.memory.opened.at(-1), {
    uri: `${ROOT}/sub/Gone.md`,
  });
});

test("a Ctrl or Cmd click opens in a tab of its own", async (t) => {
  const places: unknown[] = [];
  const fixture = await graphFixture(NOTES, undefined, creating([]));
  t.after(() => fixture.root.dispose());
  fixture.memory.vaults.open = async (_uri, options) => {
    places.push(options);
  };
  const panel = await fixture.open();
  const drawn = await nextDrawing(panel, () =>
    panel.page.call(protocol, "ready", VIEW),
  );
  for (const nodeId of ["B.md", "/unresolved/Gone"]) {
    await panel.page.call(protocol, "open", {
      scopeId: drawn.scopeId,
      nodeId,
      generation: drawn.generation,
      newTab: true,
    });
  }
  assert.deepEqual(places, [{ tab: true }, { tab: true }]);
});

test("a click on a missing note in the Local Graph pane creates it too", async (t) => {
  const requests: Parameters<Navigation["resolve"]>[0][] = [];
  const fixture = await localFixture(NOTES, {
    configureHost: creating(requests),
  });
  t.after(() => void fixture.root.dispose());
  fixture.fake.setActive(`${ROOT}/A.md`);
  const pane = fixture.show();
  await fixture.ready(pane.page, defaultLocalOptions(1));
  await settle();
  const drawn = pane.page.snapshots.at(-1)!;
  await pane.page.endpoint.call(localProtocol, "open", {
    scopeId: drawn.scopeId,
    nodeId: "/unresolved/Gone",
    generation: drawn.generation,
    newTab: false,
  });
  assert.equal(requests.at(-1)?.path, "Gone.md");
  assert.deepEqual(fixture.memory.opened.at(-1), { uri: `${ROOT}/Gone.md` });
});

test("the Local Graph pane opens in a tab of its own when asked", async (t) => {
  const fixture = await localFixture(NOTES);
  t.after(() => void fixture.root.dispose());
  const places: unknown[] = [];
  fixture.memory.vaults.open = async (_uri, options) => {
    places.push(options);
  };
  fixture.fake.setActive(`${ROOT}/A.md`);
  const pane = fixture.show();
  await fixture.ready(pane.page, defaultLocalOptions(1));
  await settle();
  const drawn = pane.page.snapshots.at(-1)!;
  for (const newTab of [true, false]) {
    await pane.page.endpoint.call(localProtocol, "open", {
      scopeId: drawn.scopeId,
      nodeId: "B.md",
      generation: drawn.generation,
      newTab,
    });
  }
  assert.deepEqual(places, [{ tab: true }, undefined]);
});
