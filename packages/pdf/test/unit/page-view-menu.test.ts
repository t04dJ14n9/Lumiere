import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

interface Entry {
  command?: string;
  submenu?: string;
  group?: string;
}

const { menus, submenus } = JSON.parse(
  readFileSync(new URL("../../contributes.json", import.meta.url), "utf8"),
) as {
  menus: Record<string, Entry[]>;
  submenus: { id: string; label: string }[];
};

const names = (menu: string) =>
  (menus[menu] ?? []).map(
    (entry) => entry.command?.replace("vscodian.pdf.", "") ?? entry.submenu,
  );

test("the layout and scrolling choices are in one Page View submenu, View… beside it", () => {
  const layouts = [
    "singlePage",
    "twoPageSpread",
    "twoPageCover",
    "continuousScroll",
    "pageByPage",
    "verticalScroll",
    "horizontalScroll",
  ];
  assert.deepEqual(names("vscodian.pdf.pageView"), layouts);
  const top = names("webview/context");
  assert.deepEqual(
    top.filter((name) => layouts.includes(name!)),
    [],
  );
  for (const name of ["actualSize", "selectView", "vscodian.pdf.pageView"]) {
    assert.ok(top.includes(name), name);
  }
  assert.ok(
    submenus.some(
      ({ id, label }) =>
        id === "vscodian.pdf.pageView" && label === "Page View",
    ),
  );
});
