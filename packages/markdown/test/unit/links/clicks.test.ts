import test from "node:test";
import assert from "node:assert/strict";
import {
  allowsLinkClick,
  holds,
  insideLinkTag,
  isAltEditLinkClick,
  isWikiLink,
  placeOfClick,
} from "../../../src/plugins/links/clicks";

const click = (
  keys: Partial<
    Record<"metaKey" | "ctrlKey" | "altKey", boolean> & { button: number }
  >,
) => ({
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  button: 0,
  ...keys,
});

// Obsidian 1.15.0's Keymap.isModEvent (owner decision, 2026-11-21).
test("Mod-click opens a new tab, Mod+Alt-click the side and a middle click a new tab, as in Obsidian", () => {
  const here = { side: false, tab: false };
  const tab = { side: false, tab: true };
  const side = { side: true, tab: false };
  // A plain click follows here only on a rendered HTML link (allowsLinkClick).
  assert.deepEqual(placeOfClick(click({})), here);
  assert.deepEqual(placeOfClick(click({ metaKey: true })), tab);
  assert.deepEqual(placeOfClick(click({ ctrlKey: true })), tab);
  assert.deepEqual(placeOfClick(click({ metaKey: true, altKey: true })), side);
  assert.deepEqual(placeOfClick(click({ ctrlKey: true, altKey: true })), side);
  assert.deepEqual(placeOfClick(click({ button: 1 })), tab);
  assert.deepEqual(placeOfClick(click({ button: 1, altKey: true })), tab);
  // Alt alone does not follow; placeOfClick is unused for that gesture.
  assert.deepEqual(placeOfClick(click({ altKey: true })), here);
});

test("follow requires Ctrl or Cmd; plain click does not open (BH-020)", () => {
  assert.equal(allowsLinkClick(click({})), false);
  assert.equal(allowsLinkClick(click({ altKey: true })), false);
  assert.equal(allowsLinkClick(click({ ctrlKey: true })), true);
  assert.equal(allowsLinkClick(click({ metaKey: true })), true);
  assert.equal(allowsLinkClick(click({ ctrlKey: true, altKey: true })), true);
});

test("a link's box holds a click up to, not including, its right and bottom edges", () => {
  // The last pixel of a link's text, which Chromium hit-tests as its line.
  const box = { left: 102.75, right: 130.23, top: 35, bottom: 54 };
  assert.equal(holds(box, 129.73, 44), true);
  assert.equal(holds(box, 102.75, 35), true);
  assert.equal(holds(box, 130.23, 44), false);
  assert.equal(holds(box, 120, 54), false);
  assert.equal(holds(box, 100, 44), false);
});

test("Alt alone on a rendered link is an edit-caret click, not open or multi-cursor", () => {
  const rendered = {
    classList: { contains: (name: string) => name === "md-link-rendered" },
    tagName: "SPAN",
  };
  assert.equal(
    isAltEditLinkClick(
      {
        button: 0,
        altKey: true,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
      },
      rendered,
    ),
    true,
  );
  // Cmd+Alt still opens beside — not an edit click.
  assert.equal(
    isAltEditLinkClick(
      {
        button: 0,
        altKey: true,
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
      },
      rendered,
    ),
    false,
  );
  // Plain click opens; Shift extends.
  assert.equal(
    isAltEditLinkClick(
      {
        button: 0,
        altKey: false,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
      },
      rendered,
    ),
    false,
  );
  assert.equal(
    isAltEditLinkClick(
      {
        button: 0,
        altKey: false,
        metaKey: false,
        ctrlKey: false,
        shiftKey: true,
      },
      rendered,
    ),
    false,
  );
});

test("allowsLinkClick permits plain clicks on rendered HTML <a> links (table cells, callouts, embeds)", () => {
  assert.equal(allowsLinkClick(click({}), { tagName: "A" }), true);
  assert.equal(allowsLinkClick(click({}), { tagName: "SPAN" }), false);
});

test("a plain click does not follow a link drawn from a tag in a line", () => {
  const inLine = { tagName: "A", closest: () => ({}) };
  const inBlock = { tagName: "A", closest: () => null };
  const plain = { metaKey: false, ctrlKey: false };
  assert.equal(allowsLinkClick(plain, inLine), false);
  assert.equal(allowsLinkClick(plain, inBlock), true);
  assert.equal(allowsLinkClick({ ...plain, ctrlKey: true }, inLine), true);
});

test("a key that activates a focused link follows it", () => {
  const inLine = { tagName: "A", closest: () => ({}) };
  const plain = { metaKey: false, ctrlKey: false };
  // Enter on a link dispatches a click that no button press counted.
  assert.equal(allowsLinkClick({ ...plain, detail: 0 }, inLine), true);
  assert.equal(allowsLinkClick({ ...plain, detail: 1 }, inLine), false);
  assert.equal(
    allowsLinkClick({ ...plain, detail: 0 }, { tagName: "SPAN" }),
    false,
  );
});

test("Alt alone on a link written as a tag in a line places one caret in its source", () => {
  const inLine = { classList: { contains: () => false }, closest: () => ({}) };
  const elsewhere = {
    classList: { contains: () => false },
    closest: () => null,
  };
  const alt = {
    button: 0,
    altKey: true,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
  };
  assert.equal(isAltEditLinkClick(alt, inLine), true);
  assert.equal(isAltEditLinkClick(alt, elsewhere), false);
});

test("the caret for a drawn link goes after the tag that opens it", () => {
  const source = `<span><a href="a>b">one</a> <abbr>x</abbr> <A HREF=c>two</A></span>`;
  assert.equal(insideLinkTag(source, 0), source.indexOf("one"));
  assert.equal(insideLinkTag(source, 1), source.indexOf("two"));
  assert.equal(insideLinkTag(source, 2), 0);
});

test("a link says whether it is a wikilink, over what its class says", () => {
  const link = (wiki: string | undefined) =>
    ({
      dataset: { wiki },
      classList: { contains: () => true },
    }) as unknown as HTMLElement;
  assert.equal(isWikiLink(link("true")), true);
  assert.equal(isWikiLink(link("false")), false);
  assert.equal(isWikiLink(link(undefined)), true);
});
