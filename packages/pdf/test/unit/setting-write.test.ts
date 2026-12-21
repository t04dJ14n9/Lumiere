import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type SchemaProperty,
  writeProblem,
} from "../../src/shared/setting-schema";
import { pdfContributes } from "./support/manifest";

const manifest = {
  contributes: pdfContributes<{
    configuration:
      | { properties: Record<string, SchemaProperty> }
      | { properties: Record<string, SchemaProperty> }[];
  }>(),
};
const configuration = manifest.contributes.configuration;
const properties = Object.assign(
  {},
  ...(Array.isArray(configuration) ? configuration : [configuration]).map(
    (section) => section.properties,
  ),
) as Record<string, SchemaProperty>;
const problem = (key: unknown, value: unknown) =>
  writeProblem(properties, key, value);

test("a settings write passes only for a contributed key and a value that fits its schema", () => {
  assert.equal(problem("vscodian.pdf.keyboardShortcuts", false), undefined);
  assert.equal(problem("vscodian.pdf.view.smoothScrolling", null), undefined);
  assert.equal(problem("vscodian.pdf.view.defaultZoom", "fitPage"), undefined);
  assert.equal(problem("vscodian.pdf.view.defaultZoom", 250), undefined);
  assert.equal(
    problem("vscodian.pdf.view.pageLayout", "spreadCover"),
    undefined,
  );
  assert.equal(
    problem("vscodian.pdf.regionImageCache.maxSizeMB", 50),
    undefined,
  );
});

test("keys outside the extension, unknown keys and inherited names are refused", () => {
  for (const key of [
    "editor.fontSize",
    "markdownWorkbench.editor.fontSize",
    "vscodian.pdf.nope",
    "vscodian.pdf.",
    "vscodian.pdf.constructor",
    "vscodian.pdf.__proto__",
    "files.autoSave",
    "",
    undefined,
    3,
    {},
  ]) {
    assert.match(
      problem(key, true) ?? "",
      /not a setting of this extension/u,
      String(key),
    );
  }
});

test("values of the wrong type, outside the enum or outside minimum and maximum are refused", () => {
  assert.ok(problem("vscodian.pdf.keyboardShortcuts", "yes"));
  assert.ok(problem("vscodian.pdf.keyboardShortcuts", null));
  assert.ok(problem("vscodian.pdf.view.smoothScrolling", "banana"));
  assert.ok(problem("vscodian.pdf.view.pageLayout", "triple"));
  assert.ok(problem("vscodian.pdf.view.pageLayout", 1));
  assert.ok(problem("vscodian.pdf.view.defaultZoom", "huge"));
  assert.ok(problem("vscodian.pdf.view.defaultZoom", 24));
  assert.ok(problem("vscodian.pdf.view.defaultZoom", 401));
  assert.ok(problem("vscodian.pdf.view.defaultZoom", Number.NaN));
  assert.ok(problem("vscodian.pdf.view.defaultZoom", Infinity));
  assert.ok(problem("vscodian.pdf.view.defaultZoom", { a: 1 }));
  assert.ok(problem("vscodian.pdf.regionImageCache.maxSizeMB", 0));
  assert.ok(problem("vscodian.pdf.regionImageCache.maxSizeMB", "100"));
  assert.ok(problem("vscodian.pdf.toolbar.mode", ["chrome"]));
  assert.ok(problem("vscodian.pdf.toolbar.mode", undefined));
});

test("every contributed setting accepts its own default", () => {
  for (const [key, property] of Object.entries(properties)) {
    assert.equal(
      writeProblem(properties, key, property.default),
      undefined,
      key,
    );
  }
});

test("a list setting takes a list whose items fit, and nothing else", () => {
  const key = "vscodian.pdf.annotations.protectedFolders";
  assert.equal(problem(key, []), undefined);
  assert.equal(problem(key, [".raw", "sources/archive"]), undefined);
  assert.ok(problem(key, ".raw"));
  assert.ok(problem(key, [".raw", 3]));
  assert.ok(problem(key, null));
});
