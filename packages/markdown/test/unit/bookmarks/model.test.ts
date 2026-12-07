import test from "node:test";
import assert from "node:assert/strict";
import {
  bookmarkKind,
  identityKey,
  identityOf,
  parseBookmarks,
  subpathFragment,
} from "../../../src/markdown/bookmarks/model";
import { SAMPLE, SAMPLE_TEXT } from "./sample";

test("every Obsidian bookmark type is read, with its kind", () => {
  const items = parseBookmarks(SAMPLE_TEXT);
  assert.deepEqual(items.map(bookmarkKind), [
    "file",
    "heading",
    "block",
    "folder",
    "search",
    "graph",
    "url",
    "group",
    "unknown",
  ]);
  const group = items[7]!;
  assert.equal(group.title, "Reading");
  assert.deepEqual(
    group.items!.map((item) => item.path ?? item.title),
    ["Books/Dune.pdf", "Later"],
  );
  assert.equal(group.items![1]!.items![0]!.path, "Later.md");
});

test("each item keeps every field it was read with, known or not", () => {
  const items = parseBookmarks(SAMPLE_TEXT);
  assert.deepEqual(
    items.map((item) => item.raw),
    SAMPLE.items,
  );
  assert.equal(items[8]!.type, "canvas-card");
});

test("an item missing its target is unknown, and non-object items are left out", () => {
  const items = parseBookmarks(
    JSON.stringify({
      items: [
        { type: "file" },
        { type: "folder", path: 3 },
        { type: "url" },
        { type: "search" },
        "stray",
        null,
        { title: "No type" },
      ],
    }),
  );
  assert.deepEqual(items.map(bookmarkKind), [
    "unknown",
    "unknown",
    "unknown",
    "unknown",
    "unknown",
  ]);
  assert.equal(items[4]!.type, "");
});

test("text that is not JSON, or has no items list, is refused", () => {
  assert.throws(() => parseBookmarks('{"items": ['), SyntaxError);
  assert.throws(() => parseBookmarks(""), SyntaxError);
  assert.throws(() => parseBookmarks("[]"), /no items list/);
  assert.throws(() => parseBookmarks('{"items": {}}'), /no items list/);
  assert.deepEqual(parseBookmarks('{"items": []}'), []);
});

test("a subpath names a heading or a block as a link fragment does", () => {
  assert.equal(subpathFragment("#Goals"), "Goals");
  assert.equal(subpathFragment("#Plan#Goals"), "Plan#Goals");
  assert.equal(subpathFragment("#^a1b2c3"), "^a1b2c3");
  assert.equal(subpathFragment(undefined), "");
});

test("an identity names type, target, subpath, title and groups, not the place in a list", () => {
  const items = parseBookmarks(SAMPLE_TEXT);
  const later = items[7]!.items![1]!.items![0]!;
  assert.deepEqual(identityOf(later, ["Reading", "Later"]), {
    type: "file",
    target: "Later.md",
    groupPath: ["Reading", "Later"],
  });
  assert.deepEqual(identityOf(items[2]!, []), {
    type: "file",
    target: "Notes/Plan.md",
    subpath: "#^a1b2c3",
    title: "The key paragraph",
    groupPath: [],
  });
  assert.equal(identityOf(items[6]!, []).target, "https://obsidian.md");
  assert.equal(identityOf(items[4]!, []).target, "tag:#todo");
  const moved = parseBookmarks(
    JSON.stringify({
      items: [{ type: "folder", path: "New" }, SAMPLE.items[0]],
    }),
  )[1]!;
  assert.equal(
    identityKey(identityOf(moved, [])),
    identityKey(identityOf(items[0]!, [])),
  );
  assert.notEqual(
    identityKey(identityOf(items[0]!, [])),
    identityKey(identityOf(items[0]!, ["Reading"])),
  );
});
