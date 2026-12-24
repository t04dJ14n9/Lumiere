import assert from "node:assert/strict";
import { test } from "node:test";
import {
  encodeTextFragment,
  decodeTextFragment,
  formatNoteDestination,
  formatPdfDeepLink,
  parsePdfDeepLinkFragment,
} from "../../src/shared/text-fragment";

test("encodeTextFragment percent-encodes Chrome reserved characters", () => {
  assert.equal(encodeTextFragment("a-b,c&d"), ":~:text=a%2Db%2Cc%26d");
});

test("formatPdfDeepLink with text puts the directive right after the page, as the spec has it", () => {
  assert.equal(
    formatPdfDeepLink("papers/a.pdf", { page: 3, text: "hello" }),
    "papers/a.pdf#page=3:~:text=hello",
  );
  assert.equal(
    formatPdfDeepLink("papers/a.pdf", {
      page: 3,
      text: "hello",
      viewRect: { left: 72, top: 83, width: 134, height: 21 },
    }),
    "papers/a.pdf#page=3&viewrect=72,83,134,21:~:text=hello",
  );
});

test("a note's link has PDF++'s parameters, and no colon, which Obsidian takes for a web link", () => {
  const location = {
    page: 3,
    selection: [4, 0, 5, 20],
    color: "light green",
    textFragment: { textStart: "a: b", textEnd: "c" },
  } as const;
  const destination = formatNoteDestination("/my papers/a.pdf", location);
  assert.equal(
    destination,
    "/my%20papers/a.pdf#page=3&selection=4,0,5,20&color=light%20green&%3A~%3Atext=a%3A%20b,c",
  );
  assert.deepEqual(
    parsePdfDeepLinkFragment(destination.split("#")[1]!),
    location,
  );
  assert.equal(formatNoteDestination("a.pdf", { page: 3 }), "a.pdf#page=3");
  assert.equal(
    formatNoteDestination("a.pdf", {
      page: 3,
      rect: [72.5, 600, 200, 650],
      textFragment: { textStart: " " },
    }),
    "a.pdf#page=3&rect=72.5,600,200,650",
  );
});

test("formatPdfDeepLink without text is page only", () => {
  assert.equal(
    formatPdfDeepLink("papers/a.pdf", { page: 3 }),
    "papers/a.pdf#page=3",
  );
});

test("formatPdfDeepLink never emits selection=/search=", () => {
  const href = formatPdfDeepLink("p.pdf", { page: 1, text: "x" });
  assert.doesNotMatch(href, /selection=|search=/u);
});

test("parsePdfDeepLinkFragment reads page and text, with or without the leading #", () => {
  for (const fragment of [
    "page=2:~:text=Scaled%20dot",
    "#page=2:~:text=Scaled%20dot",
  ]) {
    assert.deepEqual(parsePdfDeepLinkFragment(fragment), {
      page: 2,
      textFragment: { textStart: "Scaled dot" },
    });
  }
});

test("decodeTextFragment rejects empty text", () => {
  assert.equal(decodeTextFragment(":~:text="), undefined);
});

test("a browser's start,end link names the passage's two ends, not a literal comma", () => {
  assert.deepEqual(decodeTextFragment(":~:text=Scaled%20dot,over%20keys"), {
    textStart: "Scaled dot",
    textEnd: "over keys",
  });
  assert.deepEqual(decodeTextFragment(":~:text=a%2Cb"), { textStart: "a,b" });
});

test("a text directive's prefix and suffix are read, and encoded dashes are text", () => {
  assert.deepEqual(
    decodeTextFragment(":~:text=the-,dot%2Dproduct,attention,-over"),
    {
      textStart: "dot-product",
      textEnd: "attention",
      prefix: "the",
      suffix: "over",
    },
  );
  assert.deepEqual(decodeTextFragment(":~:text=well-known"), {
    textStart: "well-known",
  });
  assert.deepEqual(decodeTextFragment(":~:text=a&text=b"), { textStart: "a" });
});

test("a text directive that is not well formed is no fragment", () => {
  for (const bad of [
    ":~:text=a,b,c",
    ":~:text=a,",
    ":~:text=pre-,",
    ":~:text=%E0%A4%A",
    ":~:other=a",
  ]) {
    assert.equal(decodeTextFragment(bad), undefined, bad);
  }
});

test("formatPdfDeepLink collapses line breaks in a quote to single spaces", () => {
  const href = formatPdfDeepLink("a.pdf", {
    page: 2,
    text: "  Scaled dot-product\n attention\r\n\tover  keys \n",
  });
  assert.equal(
    href,
    "a.pdf#page=2:~:text=Scaled%20dot%2Dproduct%20attention%20over%20keys",
  );
  assert.equal(
    formatPdfDeepLink("a.pdf", { page: 2, text: " \n\t " }),
    "a.pdf#page=2",
  );
});
