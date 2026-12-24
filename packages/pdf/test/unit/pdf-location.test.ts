import assert from "node:assert/strict";
import { test } from "node:test";
import { agentText } from "../../src/shared/agent-text";
import {
  extractPdfLink,
  formatLocationFragment,
  parseLocationFragment,
  parsePdfLocation,
} from "../../src/shared/pdf-location";

test("locations round-trip through RFC 8118 link fragments", () => {
  const location = {
    page: 3,
    viewRect: { left: 72, top: 83.04, width: 134.12, height: 21 },
  };
  assert.equal(
    formatLocationFragment(location),
    "page=3&viewrect=72,83,134.1,21",
  );
  assert.deepEqual(parseLocationFragment("#page=3&viewrect=72,83,134,21"), {
    page: 3,
    viewRect: { left: 72, top: 83, width: 134, height: 21 },
  });
  // Other writers percent-encode the commas; unknown parameters are ignored.
  assert.deepEqual(
    parseLocationFragment("zoom=200&page=3&viewrect=72%2C83%2C134%2C21"),
    parseLocationFragment("page=3&viewrect=72,83,134,21"),
  );
});

test("a link's text directive is the location's passage", () => {
  const passage = { textStart: "dot-product", textEnd: "all keys" };
  for (const fragment of [
    "page=3:~:text=dot%2Dproduct,all%20keys",
    "#page=3:~:text=dot%2Dproduct,all%20keys",
  ]) {
    assert.deepEqual(parseLocationFragment(fragment), {
      page: 3,
      textFragment: passage,
    });
  }
  assert.deepEqual(
    parseLocationFragment("page=3:~:text=将一个查询,性函数计算得出。"),
    {
      page: 3,
      textFragment: { textStart: "将一个查询", textEnd: "性函数计算得出。" },
    },
  );
  assert.deepEqual(parseLocationFragment("page=3&viewrect=1,2,3,4:~:text=a"), {
    page: 3,
    viewRect: { left: 1, top: 2, width: 3, height: 4 },
    textFragment: { textStart: "a" },
  });
  // No passage, or one that is not well formed: the page alone.
  for (const fragment of ["page=3", "page=3:~:text=", "page=3:~:text=a,b,c"]) {
    assert.deepEqual(parseLocationFragment(fragment), { page: 3 });
  }
});

test("the places Obsidian and PDF++ write in a link are read", () => {
  const selection = [4, 0, 5, 20];
  for (const [fragment, place] of [
    ["page=3&selection=4,0,5,20", { selection }],
    ["selection=4,0,5,20&page=3&color=Red", { selection, color: "Red" }],
    [
      "page=3&rect=72.5,600,200,650&color=255,%20128,0",
      { rect: [72.5, 600, 200, 650], color: "255, 128,0" },
    ],
    ["page=3&annotation=123R", { annotation: "123R" }],
    // Not a place: three numbers, a negative index, no area, no name.
    ["page=3&selection=4,0,5", {}],
    ["page=3&selection=4,,5,6", {}],
    ["page=3&selection=-4,0,5,6", {}],
    ["page=3&rect=1,2,1,4", {}],
    ["page=3&annotation=x&color=", {}],
  ] as const) {
    const location = { page: 3, ...place };
    assert.deepEqual(parseLocationFragment(fragment), location, fragment);
    // The same fields from a message, which is not trusted.
    assert.deepEqual(parsePdfLocation(location), location);
  }
  assert.deepEqual(
    parsePdfLocation({
      page: 3,
      selection: [1, 2, 3, "4"],
      rect: "1,2,3,4",
      annotation: 5,
      color: "a\nb",
    }),
    { page: 3 },
  );
});

test("a passage's colons can be percent-encoded, as a note's link has them for Obsidian", () => {
  for (const fragment of [
    "page=3&selection=4,0,5,20&%3A~%3Atext=a%3A%2Cb,c",
    "page=3&selection=4,0,5,20&%3a~%3atext=a%3A%2Cb,c",
    "page=3&selection=4,0,5,20:~:text=a%3A%2Cb,c",
  ]) {
    assert.deepEqual(parseLocationFragment(fragment), {
      page: 3,
      selection: [4, 0, 5, 20],
      textFragment: { textStart: "a:,b", textEnd: "c" },
    });
  }
});

test("a command's location carries a bounded passage, and drops one that is not", () => {
  const textFragment = {
    textStart: "a",
    textEnd: "b",
    prefix: "c",
    suffix: "d",
  };
  assert.deepEqual(parsePdfLocation({ page: 2, textFragment, extra: 1 }), {
    page: 2,
    textFragment,
  });
  for (const bad of [
    "a",
    {},
    { textStart: "" },
    { textStart: "  " },
    { textStart: 1 },
    { textStart: "a", textEnd: 2 },
    { textStart: "a", prefix: "" },
    { textStart: "x".repeat(2_001) },
  ]) {
    assert.deepEqual(parsePdfLocation({ page: 2, textFragment: bad }), {
      page: 2,
    });
  }
});

test("an invalid page rejects the fragment and an invalid box is dropped", () => {
  for (const fragment of ["", "page=0", "page=2.5", "L12"]) {
    assert.equal(parseLocationFragment(fragment), undefined);
  }
  assert.deepEqual(parseLocationFragment("page=2&viewrect=1,2,0,4"), {
    page: 2,
  });
  assert.deepEqual(parseLocationFragment("page=2&viewrect=1,2,3"), { page: 2 });
});

test("malformed percent escapes cannot throw or hide the last invalid value", () => {
  for (const value of ["%", "%2", "%GG", "%E0%A4%A"]) {
    assert.equal(parseLocationFragment(`page=${value}`), undefined);
    assert.equal(parseLocationFragment(`page=2&page=${value}`), undefined);
    assert.deepEqual(parseLocationFragment(`page=2&viewrect=${value}`), {
      page: 2,
    });
    assert.deepEqual(
      parseLocationFragment(`page=2&viewrect=1,2,3,4&viewrect=${value}`),
      { page: 2 },
    );
    assert.deepEqual(parseLocationFragment(`page=2&unknown=${value}`), {
      page: 2,
    });
  }
});

test("command locations accept valid pages and sanitize valid boxes", () => {
  const rectangle = { left: 0, top: 2, width: 3, height: 4, extra: "ignored" };
  const result = parsePdfLocation({
    page: 2,
    viewRect: rectangle,
    extra: "ignored",
  });
  assert.deepEqual(result, {
    page: 2,
    viewRect: { left: 0, top: 2, width: 3, height: 4 },
  });
  assert.notEqual(result?.viewRect, rectangle);
  assert.deepEqual(parsePdfLocation({ page: 2 }), { page: 2 });
  assert.deepEqual(parsePdfLocation("#page=2&viewrect=0,2,3,4"), result);
  for (const value of [
    undefined,
    null,
    [],
    true,
    2,
    {},
    { page: "2" },
    { page: 0 },
    { page: -1 },
    { page: 2.5 },
    { page: Infinity },
    { page: NaN },
    { page: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    assert.equal(parsePdfLocation(value), undefined);
  }
});

test("invalid command boxes are dropped without losing a valid page", () => {
  for (const viewRect of [
    undefined,
    null,
    true,
    "1,2,3,4",
    [],
    [1, 2, 3, 4],
    {},
    { left: "1", top: 2, width: 3, height: 4 },
    { left: -1, top: 2, width: 3, height: 4 },
    { left: 1, top: -2, width: 3, height: 4 },
    { left: 1, top: 2, width: 0, height: 4 },
    { left: 1, top: 2, width: 3, height: -4 },
    { left: 1, top: 2, width: NaN, height: 4 },
    { left: 1, top: 2, width: 3, height: Infinity },
    { left: Number.MAX_VALUE, top: 2, width: Number.MAX_VALUE, height: 4 },
  ]) {
    assert.deepEqual(parsePdfLocation({ page: 2, viewRect }), { page: 2 });
  }
  for (const box of [",2,3,4", "1, ,3,4", "1,2,3,", "1e308,2,1e308,4"]) {
    assert.deepEqual(parseLocationFragment(`page=2&viewrect=${box}`), {
      page: 2,
    });
  }
});

test("a pasted link is found in a Copy Link for Agent locator or a Markdown link", () => {
  const link = "papers/my paper.pdf#page=3&viewrect=72,83,134,21";
  // Copy link writes an @ locator: the space is percent-encoded.
  const copiedLink = "papers/my%20paper.pdf#page=3";
  const copied = agentText(
    {
      kind: "text",
      text: "x",
      pages: [{ page: 3, rects: [[72, 83, 206, 104]] }],
    },
    { path: "papers/my paper.pdf" },
  );
  for (const text of [
    link,
    ` <${link}> `,
    `[papers/my paper.pdf (page 3)](<${link}>)`,
    `Source: [papers/my paper.pdf (page 3)](<${link}>)`,
    `Source: ${link}`,
  ]) {
    assert.equal(extractPdfLink(text), link, text);
  }
  assert.equal(extractPdfLink(copied), copiedLink, copied);
  assert.equal(
    extractPdfLink("[paper](papers/paper.pdf#page=2)"),
    "papers/paper.pdf#page=2",
  );
  assert.equal(
    extractPdfLink("file:///tmp/a.pdf#page=1"),
    "file:///tmp/a.pdf#page=1",
  );
});
