/**
 * Copy link puts the PDF's path and the quote into a Markdown link
 * destination. A space ends a CommonMark destination and a `)` ends it for
 * simple readers, so neither may appear raw, and every reader must give the
 * path and the quote back.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  localFragment,
  nativeLinks,
  readLinkDestination,
} from "../../src/shared/native-links";
import { encodeLinkPath } from "@workshop/agents/link-destination";
import {
  encodeTextFragment,
  formatPdfDeepLink,
  parsePdfDeepLinkFragment,
} from "../../src/shared/text-fragment";

const AWKWARD_PATH = "papers/my paper (v2) #1 100%.pdf";
const QUOTE = "a) first (b), then 'c' - d! *e*";

/** A note line linking `path` at page 3 and `text`, as a reader writes it. */
function linked(path: string, text: string): string {
  return `> [a.pdf · p.3](${formatPdfDeepLink(path, { page: 3, text })})`;
}

test("encodeTextFragment encodes the characters that would end a Markdown link or a directive", () => {
  assert.equal(
    encodeTextFragment("a) first"),
    ":~:text=a%29%20first",
    "a quote like `a) first` must not close [label](…) early",
  );
  assert.equal(
    encodeTextFragment("(x) y-z, w & v! 'q' *"),
    ":~:text=%28x%29%20y%2Dz%2C%20w%20%26%20v!%20'q'%20*",
  );
  assert.doesNotMatch(encodeTextFragment(QUOTE), /[()\s,&-]/u);
});

test("encodeLinkPath leaves ordinary paths alone and encodes what breaks a destination", () => {
  for (const path of [
    "papers/a.pdf",
    "论文/注意力.pdf",
    "a_b-c.d/e~f.pdf",
    "C:/Users/me/a.pdf",
  ]) {
    assert.equal(encodeLinkPath(path), path);
  }
  assert.equal(
    encodeLinkPath(AWKWARD_PATH),
    "papers/my%20paper%20%28v2%29%20%231%20100%25.pdf",
  );
  assert.equal(
    encodeLinkPath("a<b>|c\td\u00a0e.pdf"),
    "a%3Cb%3E%7Cc%09d%C2%A0e.pdf",
  );
  assert.equal(
    decodeURIComponent(encodeLinkPath(AWKWARD_PATH)),
    AWKWARD_PATH,
    "one decode gives the path back",
  );
});

test("a PDF with spaces and parentheses is one Markdown link whose path reads back", () => {
  const markdown = linked(AWKWARD_PATH, QUOTE);
  const links = nativeLinks(markdown);
  assert.equal(links.length, 1, markdown);
  const href = links[0]!.href;
  assert.doesNotMatch(href, /[\s<>]/u);
  assert.equal(href.split("(").length, href.split(")").length);
  assert.equal(href, formatPdfDeepLink(AWKWARD_PATH, { page: 3, text: QUOTE }));
  const parts = localFragment(href);
  assert.equal(parts?.path, AWKWARD_PATH);
  const parsed = parsePdfDeepLinkFragment(parts!.fragment);
  assert.equal(parsed.page, 3);
  assert.equal(parsed.textFragment?.textStart, QUOTE);
});

test("a passage with every kind of awkward character is one link that every reader gives back", () => {
  const passage = {
    textStart: "论文 (a)-b, c&d #1 100% <x> | y \\ `z` ~ :~: [1] 中文，标点",
    textEnd: "end) of (the passage",
    prefix: "before-it",
  };
  const href = formatPdfDeepLink(AWKWARD_PATH, { page: 3, text: passage });
  assert.doesNotMatch(href, /[\s<>|\\`]/u);
  assert.equal(href.split(":~:").length, 2, "the only :~: is the directive");
  assert.match(
    href,
    /论文%20%28a%29%2Db%2C%20c%26d/u,
    "Chinese stays as it is",
  );
  const markdown = `> [a.pdf · p.3](${href}) and [after](papers/b.pdf#page=1)`;
  const links = nativeLinks(markdown);
  assert.equal(links.length, 2, markdown);
  assert.equal(links[0]!.href, href);
  const parts = localFragment(href);
  assert.equal(parts?.path, AWKWARD_PATH);
  assert.deepEqual(parsePdfDeepLinkFragment(parts!.fragment), {
    page: 3,
    textFragment: passage,
  });
});

test("readLinkDestination stops at the closing parenthesis and rejects a missing one", () => {
  assert.deepEqual(readLinkDestination("a(b).pdf#p=1) tail", 0), {
    from: 0,
    to: 12,
    href: "a(b).pdf#p=1",
  });
  assert.equal(readLinkDestination("a.pdf#p=1 and more", 0), undefined);
  assert.equal(readLinkDestination("<a b.pdf#p=1>)", 0)?.href, "a b.pdf#p=1");
});
