import test from "node:test";
import assert from "node:assert/strict";
import { graphPanelHtml } from "./html";

test("the graph panel allows a blob layout worker and fetching its script", () => {
  const html = graphPanelHtml({
    cspSource: "https://example.vscode-cdn.net",
    script: "https://example.vscode-cdn.net/graph.js",
    style: "https://example.vscode-cdn.net/graph.css",
    worker: "https://example.vscode-cdn.net/graph-layout.js",
  });
  assert.match(html, /worker-src blob:/);
  assert.match(html, /connect-src https:\/\/example\.vscode-cdn\.net/);
  assert.match(
    html,
    /data-worker="https:\/\/example\.vscode-cdn\.net\/graph-layout\.js"/,
  );
});

test("the Local graph pane's page says it is the sidebar's; the panel's says nothing", () => {
  const assets = {
    cspSource: "https://example.vscode-cdn.net",
    script: "graph.js",
    style: "graph.css",
    worker: "graph-layout.js",
  };
  assert.match(
    graphPanelHtml({ ...assets, surface: "sidebar" }),
    /<body [^>]*data-surface="sidebar"/,
  );
  assert.doesNotMatch(graphPanelHtml(assets), /data-surface/);
});
