import { test } from "node:test";
import assert from "node:assert/strict";
import { migrateSettings } from "../../scripts/migrate-settings";
import { parse } from "jsonc-parser";

test("settings migration preserves custom annotation locations, comments and unrelated strings", () => {
  const text =
    '{\n// lumiere.markdown.editor\n"lumiere.pdf.annotations.folder":".wiki/pdf-annotations",\n"workbench.editorAssociations":{"*.md":"lumiere.markdown.editor","*.pdf":"lumiere.pdf.viewer","*.txt":"default"},\n"label":"lumiere.pdf.viewer",\n}';
  const changed = migrateSettings(text, true);
  assert.match(changed, /\/\/ lumiere.markdown.editor/);
  const config = parse(changed);
  assert.equal(
    config["vscodian.pdf.annotations.folder"],
    ".wiki/pdf-annotations",
  );
  assert.equal(config.label, "lumiere.pdf.viewer");
  assert.deepEqual(config["workbench.editorAssociations"], {
    "*.md": "vscodian.markdown.editor",
    "*.pdf": "vscodian.pdf.viewer",
    "*.txt": "default",
  });
  assert.equal(migrateSettings(changed, true), changed);
});
test("existing annotations are reusable by request and conflicts never overwrite user choices", () => {
  assert.equal(migrateSettings("{}"), "{}");
  assert.equal(
    parse(migrateSettings("{}", true))["vscodian.pdf.annotations.folder"],
    ".lumiere/pdf-annotations",
  );
  assert.throws(
    () => migrateSettings('{"lumiere.x":true,"vscodian.x":false}'),
    /conflict/,
  );
  assert.throws(() => migrateSettings('{"x":true,"x":false}'), /Duplicate/);
  assert.throws(() => migrateSettings("{"), /valid/);
});
