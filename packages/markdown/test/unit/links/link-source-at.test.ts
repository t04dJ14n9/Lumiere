import test from "node:test";
import assert from "node:assert/strict";
import { copyLink } from "../../../src/plugins/links/link-actions";
import { sourceLinkAt } from "../../../src/plugins/links/link-source-at";

/** What Edit Link selects in `source` when the menu opens on `on`. */
function edits(source: string, on: string): string | undefined {
  const link = sourceLinkAt(source, source.indexOf(on) + 1);
  return link && source.slice(link.select.from, link.select.to);
}

test("Edit Link selects the part of each link Obsidian selects", () => {
  assert.equal(
    edits("see [[Plan#Goals|the plan]] now", "[[Plan"),
    "Plan#Goals|the plan",
  );
  assert.equal(edits("![[photo.png|300]]", "photo"), "photo.png|300");
  // The destination, though the click was on the display text.
  assert.equal(edits("[the plan](Plan%20B.md)", "the plan"), "Plan%20B.md");
  assert.equal(edits("[site](https://a.b/c)", "site"), "https://a.b/c");
  assert.equal(edits("go https://a.b/c now", "https"), "https://a.b/c");
  assert.equal(edits("<https://a.b/c>", "https"), "https://a.b/c");
  assert.equal(edits("![alt](pic.png)", "alt"), "pic.png");
  assert.equal(edits("> - [[笔记 😀]]", "笔记"), "笔记 😀");
});

test("Edit Link selects the path alone of a titled or bracketed destination, and a reference's label", () => {
  assert.equal(edits('[a](Plan.md "The title")', "[a]"), "Plan.md");
  assert.equal(edits("[a](<My Note.md>)", "[a]"), "My Note.md");
  assert.equal(edits("[a][ref]\n\n[ref]: Plan.md", "[a]"), "ref");
  assert.equal(edits("[Ref][]\n\n[ref]: Plan.md", "[Ref]"), "Ref");
});

test("a link in the source says what it names, and a bare address is external", () => {
  const at = (source: string) => sourceLinkAt(source, 2);
  assert.deepEqual(at("[[Plan|p]]"), {
    href: "Plan",
    wiki: true,
    external: false,
    select: { from: 2, to: 8 },
  });
  assert.equal(at("www.x.com")?.external, true);
  assert.equal(at("www.x.com")?.href, "www.x.com");
  assert.equal(at("[m](mailto:a@b.c)")?.external, true);
  assert.equal(at("[a](<My Note.md>)")?.href, "My%20Note.md");
  // Of two links that touch, the one the position is inside.
  assert.equal(sourceLinkAt("[[a]][[b]]", 5)?.href, "b");
  assert.equal(at("plain text"), undefined);
  assert.equal(at("`[[code]]`"), undefined);
});

test("Copy URL sends the address itself, without the note's escapes and entities", async () => {
  const copied: string[] = [];
  const ctx = {
    rpc: {
      call: async (_: unknown, __: string, { href }: { href: string }) =>
        Boolean(copied.push(href)),
    },
  };
  for (const source of [
    // As rich-text paste writes an address with parentheses.
    "[Foo](https://en.wikipedia.org/wiki/Foo_\\(bar\\))",
    "[q](https://a.com/?x=1&amp;y=2)",
    "[u](https://a.com/a\\_b)",
    "[r][ref]\n\n[ref]: https://a.com/a\\_b",
    // Nothing is normalised.
    "[n](https://zh.wikipedia.org/wiki/中)",
    "www.a.com/a_b",
  ]) {
    await copyLink(ctx as never, sourceLinkAt(source, 2)!);
  }
  assert.deepEqual(copied, [
    "https://en.wikipedia.org/wiki/Foo_(bar)",
    "https://a.com/?x=1&y=2",
    "https://a.com/a_b",
    "https://a.com/a_b",
    "https://zh.wikipedia.org/wiki/中",
    "www.a.com/a_b",
  ]);
});
