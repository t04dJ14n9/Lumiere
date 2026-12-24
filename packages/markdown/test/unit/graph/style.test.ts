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
  crowdedScale,
  edgeThickness,
  isClick,
  isDrag,
  keptNodeIds,
  nodeLook,
  stagePaddingFor,
  nodeRadius,
  nodeStyle,
  shortenLabel,
  showsEveryLabel,
  themeFromCss,
} from "../../../src/webview/graph/style";
import {
  dotLook,
  paintHover,
  sigmaOptions,
} from "../../../src/webview/graph/look";

const theme = {
  label: "#eeeeee",
  edge: "rgba(80, 80, 80, 0.45)",
  accent: "#a882ff",
  font: "Segoe UI, sans-serif",
  missing: "rgba(120, 120, 120, 0.5)",
};

test("a dot's radius follows Obsidian's rule, at half its physical pixels", () => {
  // 3 × √(links + 1), held between 8 and 30.
  for (const [links, radius] of [
    [-4, 8],
    [0, 8],
    [6, 8],
    [15, 12],
    [24, 15],
    [99, 30],
    [10_000, 30],
  ] as const) {
    assert.equal(nodeRadius(links, false), radius / 2, `${links} links`);
  }
  assert.ok(nodeRadius(10_000, true) <= 17);
});

test("a crowded drawing shrinks its dots, as zooming out does in Obsidian", () => {
  assert.equal(crowdedScale(40), 1);
  assert.equal(crowdedScale(500), 1);
  assert.ok(crowdedScale(2000) < 1);
  assert.ok(crowdedScale(20_000) < crowdedScale(2000));
  assert.ok(crowdedScale(20_000) > 0.25);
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

test("the label size threshold hides an unlinked note and shows a hub", () => {
  assert.ok(LABEL_SETTINGS.labelRenderedSizeThreshold > nodeRadius(0, false));
  assert.ok(LABEL_SETTINGS.labelRenderedSizeThreshold <= nodeRadius(36, false));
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
  // Only the hovered dot gets a backdrop, and it is just the ring.
  assert.equal(style.backdropColor, "rgba(0, 0, 0, 0)");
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
  const options = sigmaOptions(theme);
  assert.equal(options.settings.stagePadding, STAGE_PADDING);
  assert.equal(options.settings.autoRescaleContent, "nodes");
  assert.equal(
    options.settings.labelRenderedSizeThreshold,
    LABEL_SETTINGS.labelRenderedSizeThreshold,
  );
  assert.equal(options.settings.itemSizesReference, "screen");
  const title = "Conditional Memory via Scalable Lookup";
  for (const id of ["a", "b"]) {
    graph.addNode(id, { title, focus: false, baseColor: "#111111" });
  }
  graph.addEdge("a", "b", {});
  paintHover({ graph, renderer: undefined as never, hover, theme });
  const hovered = graph.getNodeAttributes("a");
  const other = graph.getNodeAttributes("b");
  assert.equal(hovered.label, title);
  assert.equal(hovered.color, theme.accent);
  assert.equal(other.color, "#111111");
  assert.equal(other.opacity, 0.2);
  assert.equal(other.label.endsWith("…"), true);
  assert.equal(Array.from(other.label as string).length, LABEL_CHAR_LIMIT);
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

test("a missing note is the theme's faint grey at half strength", () => {
  const theme = (faint: string, foreground = "#cccccc") =>
    themeFromCss({
      foreground,
      border: "",
      accent: "",
      font: "",
      faint,
    }).missing;
  assert.equal(theme("#717171"), "rgba(113, 113, 113, 0.5)");
  // VS Code writes some theme colours with their own alpha.
  assert.equal(theme("#ccccccb3"), "rgba(204, 204, 204, 0.5)");
  assert.equal(theme("", "#3b3b3b"), "rgba(59, 59, 59, 0.5)");
});

test("a very large drawing highlights the hovered dot and fades nothing", () => {
  const hover = { id: "a", kept: new Set(["a", "b", "c"]), nodeCount: 6000 };
  assert.equal(nodeLook({ id: "z", focus: false }, hover).opacity, 1);
  assert.equal(
    nodeLook({ id: "z", focus: false }, hover).labelVisibility,
    "auto",
  );
  assert.equal(
    nodeLook({ id: "a", focus: false }, hover).labelVisibility,
    "visible",
  );
  const line = (source: string, target: string) =>
    edgeLook({ source, target }, hover, theme);
  assert.deepEqual(line("a", "b"), {
    color: theme.accent,
    opacity: 1,
    zIndex: 1,
  });
  assert.deepEqual(line("b", "c"), {
    color: theme.edge,
    opacity: 1,
    zIndex: 0,
  });
});

test("a press that moves about 5 px before its release is a drag, not a click", () => {
  const press = { x: 100, y: 100 };
  assert.equal(isClick(press, press), true);
  assert.equal(isClick(press, { x: 103, y: 103 }), true);
  assert.equal(isClick(press, { x: 105, y: 100 }), false);
  assert.equal(isClick(press, { x: 96, y: 96 }), false);
});

test("a mouse release far from its press is a drag, and a tap is Sigma's call", () => {
  const press = { x: 100, y: 100 };
  assert.equal(isDrag(press, { clientX: 102, clientY: 101 }), false);
  assert.equal(isDrag(press, { clientX: 140, clientY: 100 }), true);
  // A touch event has no place of its own; Sigma has already measured the tap.
  assert.equal(isDrag(press, {}), false);
  // However many moves a press made, only its distance counts.
  assert.equal(
    sigmaOptions(theme).settings.draggedEventsTolerance,
    Number.MAX_SAFE_INTEGER,
  );
});

test("a note that links itself counts two more links", () => {
  const degrees = degreeByNode(
    [{ source: "a", target: "b" }],
    [{ id: "a", selfLinked: true }, { id: "b" }, { id: "c", selfLinked: true }],
  );
  assert.deepEqual(
    [degrees.get("a"), degrees.get("b"), degrees.get("c")],
    [3, 1, 2],
  );
});

test("the hovered dot has a ring in the accent colour", () => {
  const style = nodeStyle(theme);
  assert.deepEqual(style.backdropVisibility, {
    whenState: "isHovered",
    then: "visible",
    else: "hidden",
  });
  assert.equal(style.backdropArea, "node");
  assert.equal(style.backdropBorderColor, theme.accent);
});

test("a very large drawing sets the hovered dot's neighbours apart", () => {
  const hover = { id: "a", kept: new Set(["a", "b"]), nodeCount: 6000 };
  const colorOf = (id: string) =>
    dotLook({ id, title: id, focus: false, baseColor: "#123456" }, hover, theme)
      .color;
  assert.equal(colorOf("b"), theme.accent);
  assert.equal(colorOf("z"), "#123456");
  // A drawing that fades the rest leaves its neighbours their own colour.
  hover.nodeCount = 100;
  assert.equal(colorOf("b"), "#123456");
});
