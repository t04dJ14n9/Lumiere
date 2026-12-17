import assert from "node:assert/strict";
import test from "node:test";
import Graph from "graphology";
import {
  LABEL_CHAR_LIMIT,
  LABEL_SETTINGS,
  READABLE_NODE_COUNT,
  STAGE_PADDING,
  degreeByNode,
  edgeLook,
  edgeThickness,
  keptNodeIds,
  labelPassesSizeGate,
  labelsPerCell,
  nodeLook,
  stagePaddingFor,
  nodeRadius,
  nodeStyle,
  renderedNodeSize,
  shortenLabel,
  showsEveryLabel,
  themeFromCss,
} from "../../../src/webview/graph/style";
import { sigmaOptions } from "../../../src/webview/graph/look";

const theme = {
  label: "#eeeeee",
  edge: "rgba(80, 80, 80, 0.45)",
  accent: "#a882ff",
  font: "Segoe UI, sans-serif",
};

test("node radius grows with the square root of link count and clamps", () => {
  const none = nodeRadius(0, false);
  const one = nodeRadius(1, false);
  const four = nodeRadius(4, false);
  const sixteen = nodeRadius(16, false);
  assert.ok(none < one);
  assert.ok(one < four);
  assert.ok(four < sixteen);
  assert.ok(Math.abs(one - none - (four - one)) < 0.001);
  assert.ok(sixteen - none < (one - none) * 16);
  assert.equal(nodeRadius(-4, false), none);
  assert.equal(nodeRadius(10_000, false), nodeRadius(100_000, false));
  assert.equal(nodeRadius(10_000, false), 8);
  assert.ok(nodeRadius(0, false) >= 3);
  assert.ok(nodeRadius(10_000, true) <= 10);
});

test("the focus node is a modest step larger than the same degree", () => {
  for (const degree of [0, 1, 4, 36, 10_000]) {
    const plain = nodeRadius(degree, false);
    const focus = nodeRadius(degree, true);
    assert.ok(focus - plain >= 1.5);
    assert.ok(focus - plain <= 3);
  }
});

test("degree counts each incident link once, including a self-link", () => {
  const degrees = degreeByNode([
    { source: "a", target: "b" },
    { source: "a", target: "a" },
    { source: "b", target: "c" },
  ]);
  assert.equal(degrees.get("a"), 2);
  assert.equal(degrees.get("b"), 2);
  assert.equal(degrees.get("c"), 1);
  assert.equal(degrees.get("alone"), undefined);
});

test("edge thickness stays near one pixel as the link count grows", () => {
  assert.equal(edgeThickness(0), 1);
  assert.equal(edgeThickness(1), 1);
  assert.ok(edgeThickness(4) > 1);
  assert.ok(edgeThickness(10_000) < 2);
  assert.ok(edgeThickness(10_000) >= edgeThickness(4));
});

test("labels fade at the fitted zoom and come back as the camera closes in", () => {
  const fitted = 1;
  const closed = 0.25;
  assert.ok(labelsPerCell(fitted) < labelsPerCell(closed));
  const leaf = nodeRadius(1, false);
  const hub = nodeRadius(36, false);
  assert.equal(
    labelPassesSizeGate(renderedNodeSize(leaf, fitted), false),
    false,
  );
  assert.equal(labelPassesSizeGate(renderedNodeSize(hub, fitted), false), true);
  assert.equal(
    labelPassesSizeGate(renderedNodeSize(leaf, closed), false),
    true,
  );
  assert.equal(labelPassesSizeGate(renderedNodeSize(leaf, fitted), true), true);
  assert.ok(LABEL_SETTINGS.labelRenderedSizeThreshold > nodeRadius(0, false));
  assert.ok(LABEL_SETTINGS.labelRenderedSizeThreshold <= hub);
});

test("hover keeps the neighbourhood and restores when the pointer leaves", () => {
  const kept = keptNodeIds("b", ["a", "c"]);
  const hover = { id: "b" as string | undefined, kept, nodeCount: 200 };
  const idle = { id: undefined, kept: new Set<string>(), nodeCount: 200 };
  assert.equal(nodeLook({ id: "b", focus: false }, hover).opacity, 1);
  assert.equal(nodeLook({ id: "a", focus: true }, hover).opacity, 1);
  assert.equal(
    nodeLook({ id: "b", focus: false }, hover).labelVisibility,
    "visible",
  );
  assert.equal(
    nodeLook({ id: "a", focus: true }, hover).labelVisibility,
    "visible",
  );
  assert.equal(
    nodeLook({ id: "c", focus: false }, hover).labelVisibility,
    "auto",
  );
  const outside = nodeLook({ id: "z", focus: false }, hover);
  assert.ok(outside.opacity < 0.5);
  assert.equal(outside.labelVisibility, "hidden");
  assert.equal(
    nodeLook({ id: "z", focus: true }, hover).labelVisibility,
    "visible",
  );
  assert.equal(
    edgeLook({ source: "b", target: "a" }, hover, theme).color,
    theme.accent,
  );
  assert.equal(edgeLook({ source: "a", target: "c" }, hover, theme).opacity, 1);
  const faded = edgeLook({ source: "b", target: "z" }, hover, theme);
  assert.equal(faded.color, theme.edge);
  assert.ok(faded.opacity < 0.5);
  assert.equal(nodeLook({ id: "z", focus: false }, idle).opacity, 1);
  assert.equal(
    nodeLook({ id: "z", focus: false }, idle).labelVisibility,
    "auto",
  );
  assert.equal(
    nodeLook({ id: "a", focus: true }, idle).labelVisibility,
    "visible",
  );
  assert.equal(edgeLook({ source: "b", target: "z" }, idle, theme).opacity, 1);
  assert.equal(
    edgeLook({ source: "b", target: "z" }, idle, theme).color,
    theme.edge,
  );
});

test("node labels sit under the dot in the theme colour, without a hover card", () => {
  const style = nodeStyle(theme);
  assert.equal(style.labelColor, theme.label);
  assert.equal(style.labelFont, theme.font);
  assert.equal(style.labelPosition, "below");
  assert.equal(style.cursor, "pointer");
  assert.equal(style.backdropVisibility, "hidden");
});

test("long titles end in an ellipsis unless that node is hovered", () => {
  const title = "LLM Training, RL & Memory MOC";
  assert.equal(shortenLabel("Wiki Log", false), "Wiki Log");
  const exact = "a".repeat(LABEL_CHAR_LIMIT);
  assert.equal(shortenLabel(exact, false), exact);
  const shortened = shortenLabel(title, false);
  assert.equal(shortened.endsWith("…"), true);
  assert.equal(Array.from(shortened).length, LABEL_CHAR_LIMIT);
  assert.equal(shortenLabel(title, true), title);
});

test("a small graph names every note and a crowded one leaves them to the fade", () => {
  const idle = { id: undefined, kept: new Set<string>(), nodeCount: 8 };
  assert.equal(showsEveryLabel(idle.nodeCount), true);
  assert.equal(showsEveryLabel(READABLE_NODE_COUNT), true);
  assert.equal(showsEveryLabel(READABLE_NODE_COUNT + 1), false);
  assert.equal(
    nodeLook({ id: "n", focus: false }, idle).labelVisibility,
    "visible",
  );
  const crowd = { id: undefined, kept: new Set<string>(), nodeCount: 200 };
  assert.equal(
    nodeLook({ id: "n", focus: false }, crowd).labelVisibility,
    "auto",
  );
  assert.equal(
    nodeLook({ id: "n", focus: true }, crowd).labelVisibility,
    "visible",
  );
  const kept = keptNodeIds("b", ["a"]);
  const hover = { id: "b", kept, nodeCount: 8 };
  assert.equal(
    nodeLook({ id: "a", focus: false }, hover).labelVisibility,
    "visible",
  );
  assert.equal(
    nodeLook({ id: "z", focus: false }, hover).labelVisibility,
    "hidden",
  );
});

test("the camera insets the dots and the hovered title is the full string", () => {
  const graph = new Graph();
  const hover = { id: "a", kept: new Set(["a"]), nodeCount: 2 };
  const options = sigmaOptions(graph, theme, hover);
  assert.equal(options.settings.stagePadding, STAGE_PADDING);
  assert.equal(options.settings.autoRescaleContent, "nodes");
  assert.equal(
    options.settings.labelRenderedSizeThreshold,
    LABEL_SETTINGS.labelRenderedSizeThreshold,
  );
  assert.equal(options.settings.itemSizesReference, "screen");
  const reduce = options.nodeReducer;
  assert.ok(reduce);
  const title = "Conditional Memory via Scalable Lookup";
  const hovered = reduce("a", { label: title }, { focus: false });
  const other = reduce("b", { label: title }, { focus: true });
  assert.equal(hovered.label, title);
  assert.equal(other.label.endsWith("…"), true);
  assert.equal(Array.from(other.label).length, LABEL_CHAR_LIMIT);
});

test("theme colours fall back when the CSS variables are missing", () => {
  const fallback = themeFromCss({
    foreground: "  ",
    border: "transparent",
    accent: "",
    font: " ",
  });
  assert.equal(fallback.label, "#c8c8c8");
  assert.equal(fallback.accent, "#a882ff");
  assert.equal(fallback.font, "sans-serif");
  assert.match(fallback.edge, /^rgba\(200, 200, 200,/);
  const themed = themeFromCss({
    foreground: "#eeeeee",
    border: "#454545",
    accent: "#7aa2f7",
    font: "Segoe UI, sans-serif",
  });
  assert.equal(themed.label, "#eeeeee");
  assert.equal(themed.accent, "#7aa2f7");
  assert.equal(themed.edge, "rgba(69, 69, 69, 0.55)");
  assert.equal(themed.font, "Segoe UI, sans-serif");
});

test("the stage inset shrinks so a short pane keeps room for the dots", () => {
  assert.equal(stagePaddingFor(320, 600), STAGE_PADDING);
  assert.equal(stagePaddingFor(320, 136), 34);
  assert.equal(stagePaddingFor(0, 0), 0);
});
