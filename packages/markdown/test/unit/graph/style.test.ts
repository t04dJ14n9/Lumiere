import assert from "node:assert/strict";
import test from "node:test";
import {
  LABEL_SETTINGS,
  degreeByNode,
  edgeLook,
  edgeThickness,
  keptNodeIds,
  labelPassesSizeGate,
  labelsPerCell,
  nodeLook,
  nodeRadius,
  nodeStyle,
  renderedNodeSize,
  themeFromCss,
} from "../../../src/webview/graph/style";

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
  assert.ok(nodeRadius(10_000, false) < 16);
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
  const small = nodeRadius(0, false);
  assert.equal(
    labelPassesSizeGate(renderedNodeSize(small, fitted), false),
    false,
  );
  assert.equal(
    labelPassesSizeGate(renderedNodeSize(small, closed), false),
    true,
  );
  assert.equal(
    labelPassesSizeGate(renderedNodeSize(small, fitted), true),
    true,
  );
  assert.ok(LABEL_SETTINGS.labelRenderedSizeThreshold > small);
});

test("hover keeps the neighbourhood and restores when the pointer leaves", () => {
  const kept = keptNodeIds("b", ["a", "c"]);
  const hover = { id: "b" as string | undefined, kept };
  const idle = { id: undefined, kept: new Set<string>() };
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

test("node labels use the theme foreground and a pointer, without a hover card", () => {
  const style = nodeStyle(theme);
  assert.equal(style.labelColor, theme.label);
  assert.equal(style.labelFont, theme.font);
  assert.equal(style.cursor, "pointer");
  assert.equal(style.backdropVisibility, "hidden");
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
