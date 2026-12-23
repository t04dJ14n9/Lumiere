import test from "node:test";
import assert from "node:assert/strict";
import { frontmatter, propertyChanges } from "../../../src/markdown/properties";
import type { PropertyValue } from "../../../src/markdown/properties";
import { renderProperties } from "../../../src/plugins/properties/sheet-html";

/** The note after setting `key`, or undefined when the edit is refused. */
function setProperty(source: string, key: string, value: PropertyValue) {
  return propertyChanges(source, { type: "set", key, value })?.reduceRight(
    (text, { from, to, insert }) =>
      text.slice(0, from) + insert + text.slice(to),
    source,
  );
}

test("recursive YAML properties render without throwing or mistaking shared aliases for cycles", () => {
  for (const yaml of ["items: &items [*items]", "item: &item {self: *item}"]) {
    const html = renderProperties(`---\n${yaml}\n---\n`);
    assert.match(html, /data-property-kind="yaml"/);
    assert.doesNotMatch(html, /class="property-chip"|class="property-object"/);
  }
  // Both aliases hold scalar lists.
  const repeated = renderProperties(
    "---\nfirst: &shared [one, two]\nsecond: *shared\n---\n",
  );
  assert.doesNotMatch(repeated, /Source mode/);
  assert.equal((repeated.match(/data-property-kind="yaml"/g) ?? []).length, 2);
  assert.match(repeated, /one/);
  assert.match(repeated, /two/);
  assert.doesNotMatch(repeated, /data-property-type="json"/);
});

test("nested property values preserve links, empty lists and multiline text", () => {
  const html = renderProperties(
    '---\nobject: {link: "[[Linked]]", missing: null, list: []}\ntext: |\n  first\n  second\n---\n',
  );
  assert.match(html, /data-property-key="object"[\s\S]*mod-unknown/);
  assert.match(html, /\[\[Linked\]\]/);
  assert.match(html, /list/);
  // Block scalar text stays a longtext/yaml-style editor when typed as text.
  assert.match(html, /data-property-input="text"/);
  assert.match(html, /first/);
  assert.match(html, /second/);
});

test("boolean property edits preserve comments, flow syntax and CRLF", () => {
  for (const source of [
    '---\nflag: &value true # keep\nother: "quoted"\n---\nBody\n',
    '---\r\n{flag: true, other: "quoted"}\r\n---\r\nBody\r\n',
  ]) {
    assert.equal(
      setProperty(source, "flag", false),
      source.replace(/(&value )?true/, "false"),
    );
  }
});
test("property strings cannot introduce extra interactive property controls", () => {
  const html = renderProperties(
    '---\nflag: true\nurl: "https://example.com <input data-property=flag>"\n---',
  );
  assert.equal((html.match(/<input type="checkbox"/g) ?? []).length, 1);
  assert.match(html, /&lt;input data-property=flag&gt;/);
});
test("text property edits preserve quote style and string types", () => {
  for (const [before, after, value] of [
    ["'Keep this'", "'O''Brien'", "O'Brien"],
    ["plain", '"true"', "true"],
  ]) {
    const source = `---\nname: ${before} # keep\n---\nBody\n`;
    const result = setProperty(source, "name", value!)!;
    assert.equal(result, source.replace(before!, after!));
    assert.equal(frontmatter(result)!.values!.name, value);
  }
});
test("numeric property edits preserve neighboring text and reject non-finite values", () => {
  const source = "---\ncount: 2 # keep\n---\nBody";
  assert.equal(setProperty(source, "count", 3.5), source.replace("2", "3.5"));
  assert.equal(setProperty(source, "count", Infinity), undefined);
});
test("property edits reject duplicate keys", () => {
  const source = "---\nflag: true\nflag: false\n---";
  assert.equal(setProperty(source, "flag", false), undefined);
});

test("list edits preserve neighboring YAML, string types and line endings", () => {
  for (const source of [
    '---\ntags: [one, two]\nname: "Keep this" # comment\n---\nBody',
    '---\r\ntags:\r\n  - one\r\n  - two\r\nname: "Keep this" # comment\r\n---\r\nBody',
  ]) {
    const result = setProperty(source, "tags", ["one", "true", "3"])!;
    assert.deepEqual(frontmatter(result)!.values!.tags, ["one", "true", "3"]);
    assert.ok(result.endsWith(source.slice(source.indexOf("name:"))));
    assert.equal(result.includes("\r\n"), source.includes("\r\n"));
  }
});

test("scalar serialization preserves negative zero and quotes multiline replacements", () => {
  assert.match(
    setProperty("---\nvalue: 2 # keep\n---", "value", -0)!,
    /^value: -0 # keep$/m,
  );
  for (const quoted of ["'old'", '"old"', "old"]) {
    const source = `---\nvalue: ${quoted}\n---`;
    const result = setProperty(source, "value", "first\nsecond")!;
    assert.equal(frontmatter(result)?.values?.value, "first\nsecond");
  }
});
