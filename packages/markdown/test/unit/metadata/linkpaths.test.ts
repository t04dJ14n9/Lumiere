import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../../src/markdown/metadata";
import { linkpathOf } from "../../../src/markdown/metadata/linkpaths";

test("a wikilink with a colon is a vault path; a Markdown scheme destination is not", () => {
  const note = metadata(
    "See [[Meeting: notes]] and [[Meeting: notes#Heading]] and [[100% done]] and [app](<Meeting: notes>) and [web](https://example.com).",
  );
  const paths = note.links.map((link) => [link.original, linkpathOf(link)]);
  assert.deepEqual(paths, [
    ["[[Meeting: notes]]", "Meeting: notes"],
    ["[[Meeting: notes#Heading]]", "Meeting: notes"],
    ["[[100% done]]", "100% done"],
    ["[app](<Meeting: notes>)", undefined],
    ["[web](https://example.com)", undefined],
  ]);
  // A space in a bare Markdown destination is not a link (the parser stops
  // at the space). The scheme case above uses <…>.
  assert.equal(metadata("[app](Meeting: notes).").links.length, 0);
});
