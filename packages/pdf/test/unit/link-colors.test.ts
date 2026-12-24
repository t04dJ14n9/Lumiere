import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  DEFAULT_LINK_COLORS,
  linkColor,
  parseLinkColors,
} from "../../src/shared/link-colors";

test("a link names its colour as PDF++ does: a palette name in any case, or r,g,b", () => {
  for (const [written, drawn] of [
    ["red", "#ea5252"],
    [" Important ", "#bb61e5"],
    ["255, 128,0", "rgb(255, 128, 0)"],
    ["#ff0000", undefined],
    ["nobody", undefined],
    ["constructor", undefined],
    ["1,2", undefined],
    [undefined, undefined],
  ] as const) {
    assert.equal(linkColor(written, DEFAULT_LINK_COLORS), drawn, `${written}`);
  }
});

test("the setting's palette keeps the names that have a #rrggbb colour", () => {
  assert.deepEqual(
    parseLinkColors({ Method: "#00AA00", red: "red", " ": "#000000", x: 1 }),
    { method: "#00AA00" },
  );
  for (const bad of [undefined, null, "red", ["#000000"]]) {
    assert.equal(parseLinkColors(bad), DEFAULT_LINK_COLORS);
  }
});

test("the setting starts as PDF++'s palette", () => {
  const manifest = JSON.parse(
    readFileSync(new URL("../../contributes.json", import.meta.url), "utf8"),
  ) as {
    configuration: { properties: Record<string, { default: unknown }> };
  };
  assert.deepEqual(
    manifest.configuration.properties["vscodian.pdf.linkColors"]!.default,
    DEFAULT_LINK_COLORS,
  );
});
