import test from "node:test";
import assert from "node:assert/strict";
import { parsePdfLinkFragment } from "../../../src/shared/pdf-link-fragment";

test("the page is the page= parameter, wherever it stands among the others", () => {
  assert.deepEqual(parsePdfLinkFragment("page=3"), { page: 3 });
  assert.deepEqual(parsePdfLinkFragment("page=12&viewrect=72,83,134,21"), {
    page: 12,
  });
  assert.deepEqual(parsePdfLinkFragment("height=400&PAGE=7"), { page: 7 });
  assert.deepEqual(parsePdfLinkFragment("page=3&page=4"), { page: 4 });
});

test("a link names no page when it gives none, or one that is not a page", () => {
  for (const fragment of [
    "",
    "height=400",
    "Introduction",
    "page=",
    "page=0",
    "page=-2",
    "page=2.5",
    "page=x",
    "page=%E0%A4%A",
  ]) {
    assert.deepEqual(parsePdfLinkFragment(fragment), {}, fragment);
  }
});

test("a passage link gives its page and its quote", () => {
  assert.deepEqual(
    parsePdfLinkFragment("page=3#:~:text=Scaled%20dot%2Dproduct%20attention"),
    { page: 3, quote: "Scaled dot-product attention" },
  );
});

test("an encoded comma or dash is text, a raw one separates the parts", () => {
  assert.equal(
    parsePdfLinkFragment("page=1#:~:text=one%2C%20two%2Dthree").quote,
    "one, two-three",
  );
  assert.equal(
    parsePdfLinkFragment("page=1#:~:text=start%20words,end%20words").quote,
    "start words … end words",
  );
  assert.equal(
    parsePdfLinkFragment("page=1#:~:text=before%20-,the%20quote,-after").quote,
    "the quote",
  );
});

test("a quote is one line, however the passage was broken", () => {
  assert.equal(
    parsePdfLinkFragment("page=1#:~:text=%20two%0Alines%20%20here%20").quote,
    "two lines here",
  );
});

test("a directive that is not well formed gives no quote, and keeps the page", () => {
  for (const directive of [
    ":~:text=",
    ":~:text=a,b,c",
    ":~:text=a,",
    ":~:text=%E0%A4%A",
    ":~:text=a,%E0%A4%A",
    ":~:selector=x",
    ":~:",
  ]) {
    assert.deepEqual(
      parsePdfLinkFragment(`page=5#${directive}`),
      { page: 5 },
      directive,
    );
  }
});

test("a directive straight after the path is not a location, as in Lumiere PDF", () => {
  assert.deepEqual(parsePdfLinkFragment(":~:text=quote"), {});
});
