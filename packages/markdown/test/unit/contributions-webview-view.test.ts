import test from "node:test";
import assert from "node:assert/strict";
import { contributions } from "../../scripts/contributions";
import { defineManifest } from "../../src/shared/manifest";

const pane = defineManifest({
  id: "pane",
  title: "Pane",
  description: "A plugin with a webview view and a tree view.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["host"],
  capabilities: ["views"],
  contributes: {
    views: [
      {
        id: "pane.page",
        name: "Page",
        type: "webview",
        scope: "workbench",
        visibility: "collapsed",
      },
      { id: "pane.tree", name: "Tree", scope: "workbench" },
    ],
  },
});

test("a webview view is contributed with type webview, a tree view without a type", async () => {
  const views = (await contributions([pane])).views?.explorer ?? [];
  assert.deepEqual(
    views.find((view) => view.id === "vscodian.markdown.pane.page"),
    {
      id: "vscodian.markdown.pane.page",
      name: "Page",
      type: "webview",
      when: "config.vscodian.markdown.preset != 'minimal' && config.vscodian.markdown.plugins.pane.enabled",
      visibility: "collapsed",
    },
  );
  const tree = views.find((view) => view.id === "vscodian.markdown.pane.tree");
  assert.ok(tree);
  assert.equal("type" in tree, false);
});

test("the Local Graph pane is a webview view in the VSCodian container, shown whatever editor is active", async () => {
  const { default: graph } = await import("../../src/plugins/graph/manifest");
  const generated = await contributions([graph]);
  const containers = Object.entries(generated.views ?? {});
  const [container, views] =
    containers.find(([, list]) =>
      list.some((view) => view.id === "vscodian.markdown.localGraph"),
    ) ?? [];
  assert.notEqual(container, "explorer");
  const view = views?.find(
    (item) => item.id === "vscodian.markdown.localGraph",
  );
  assert.equal(view?.type, "webview");
  assert.equal(
    view?.when,
    "config.vscodian.markdown.preset != 'minimal' && config.vscodian.markdown.plugins.graph.enabled",
  );
});
