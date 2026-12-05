import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cyclePageColors,
  DEFAULT_PAGE_COLORS,
  DEFAULT_PAGE_COLORS_STATE,
  pageColorsText,
  parsePageColors,
  parsePageColorsState,
  resolveEffective,
  type PageColorsSetting,
  type ThemeKind,
} from "../../src/shared/page-colors";

const KINDS: { kind: ThemeKind; name: string; follow: "normal" | "dark" }[] = [
  { kind: 1, name: "Light", follow: "normal" },
  { kind: 2, name: "Dark", follow: "dark" },
  { kind: 3, name: "HighContrast", follow: "dark" },
  { kind: 4, name: "HighContrastLight", follow: "normal" },
];

test("pageColors defaults to follow", () => {
  assert.equal(DEFAULT_PAGE_COLORS, "follow");
  for (const value of [undefined, null, "", "Dark", "auto", 42]) {
    assert.equal(parsePageColors(value), "follow");
  }
  for (const setting of ["follow", "normal", "dark"] as const) {
    assert.equal(parsePageColors(setting), setting);
  }
});

test("resolveEffective maps follow to theme kind; normal and dark stay fixed", () => {
  for (const { kind, follow } of KINDS) {
    assert.equal(resolveEffective("follow", kind), follow, `follow@${kind}`);
    assert.equal(resolveEffective("normal", kind), "normal", `normal@${kind}`);
    assert.equal(resolveEffective("dark", kind), "dark", `dark@${kind}`);
  }
});

test("Follow does not change effective mode within the same light/dark bucket", () => {
  assert.equal(resolveEffective("follow", 1), resolveEffective("follow", 4));
  assert.equal(resolveEffective("follow", 2), resolveEffective("follow", 3));
});

test("cycle order is Follow → Normal → Dark → Follow", () => {
  const order: PageColorsSetting[] = [];
  let current: PageColorsSetting = "follow";
  for (let i = 0; i < 4; i++) {
    order.push(current);
    current = cyclePageColors(current);
  }
  assert.deepEqual(order, ["follow", "normal", "dark", "follow"]);
});

test("the page colors control shows the setting, and for Follow the paper it makes", () => {
  assert.equal(
    pageColorsText({ setting: "follow", effective: "dark" }),
    "Follow (Dark)",
  );
  assert.equal(
    pageColorsText({ setting: "follow", effective: "normal" }),
    "Follow (Normal)",
  );
  assert.equal(pageColorsText({ setting: "dark", effective: "dark" }), "Dark");
  assert.equal(
    pageColorsText({ setting: "normal", effective: "normal" }),
    "Normal",
  );
});

test("a page colors message is read field by field: an unknown setting is Follow, an unknown paper is Normal", () => {
  assert.deepEqual(
    parsePageColorsState({ setting: "dark", effective: "dark" }),
    {
      setting: "dark",
      effective: "dark",
    },
  );
  assert.deepEqual(
    parsePageColorsState({ setting: "follow", effective: "dark" }),
    {
      setting: "follow",
      effective: "dark",
    },
  );
  for (const bad of [
    undefined,
    null,
    "dark",
    1,
    {},
    { setting: 3, effective: "blue" },
  ]) {
    assert.deepEqual(
      parsePageColorsState(bad),
      DEFAULT_PAGE_COLORS_STATE,
      String(bad),
    );
  }
  // An old host's message has the paper alone: it is the paper, under Follow.
  assert.deepEqual(parsePageColorsState({ effective: "dark" }), {
    setting: "follow",
    effective: "dark",
  });
});
