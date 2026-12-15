import assert from "node:assert/strict";
import { test } from "node:test";
import { passageFragment } from "../../src/shared/note-link-passage";
import {
  findTextFragment,
  type TextFragmentQuery,
} from "../../src/shared/pdf-backlink-resolve";
import {
  formatPdfDeepLink,
  parsePdfDeepLinkFragment,
} from "../../src/shared/text-fragment";

/** The selection of `quote` in `page`: its first occurrence at or after `from`. */
function select(page: string, quote: string, from = 0) {
  const start = page.indexOf(quote, from);
  assert.ok(start >= 0, `"${quote}" is on the page`);
  return { start, end: start + quote.length };
}

/** What the viewer would paint for the link a passage becomes, read back as a note reader reads it. */
function resolvedThroughLink(page: string, query: TextFragmentQuery) {
  const link = formatPdfDeepLink("p.pdf", { page: 1, text: query });
  const fragment = parsePdfDeepLinkFragment(
    link.slice(link.indexOf("#") + 1),
  ).textFragment;
  assert.ok(fragment, link);
  return findTextFragment(page, fragment);
}

/** The passage names exactly the selected text, for the viewer that resolves it. */
function assertResolvesTo(
  page: string,
  query: TextFragmentQuery | undefined,
  quote: string,
  from = 0,
) {
  assert.ok(query, "a passage is named");
  const selected = select(page, quote, from);
  assert.deepEqual(findTextFragment(page, query), selected);
  assert.deepEqual(resolvedThroughLink(page, query), selected);
}

const ENGLISH =
  "Scaled dot-product attention computes the compatibility of a query with all keys, " +
  "divides each by the root of the key dimension, and applies a softmax function to obtain the weights.\n" +
  "Multi-head attention allows the model to jointly attend to information from different subspaces.";

test("a short selection is named whole, with its own case", () => {
  const quote = "Scaled dot-product attention";
  assert.deepEqual(passageFragment(ENGLISH, select(ENGLISH, quote)), {
    textStart: quote,
  });
});

test("up to ten words are named whole, and eleven by their ends", () => {
  const ten = "divides each by the root of the key dimension, and";
  assert.equal(ten.split(" ").length, 10);
  assert.deepEqual(passageFragment(ENGLISH, select(ENGLISH, ten)), {
    textStart: ten,
  });
  const eleven = `${ten} applies`;
  assert.deepEqual(passageFragment(ENGLISH, select(ENGLISH, eleven)), {
    textStart: "divides each by the root",
    textEnd: "the key dimension, and applies",
  });
});

test("a long selection is its first five words and its last five, the middle skipped", () => {
  const quote =
    "computes the compatibility of a query with all keys, divides each by the root of the key dimension, and applies a softmax function";
  const query = passageFragment(ENGLISH, select(ENGLISH, quote));
  assert.deepEqual(query, {
    textStart: "computes the compatibility of a",
    textEnd: "and applies a softmax function",
  });
  assertResolvesTo(ENGLISH, query, quote);
});

test("a selection across lines is named by its words, not its line breaks", () => {
  const quote =
    "applies a softmax function to obtain the weights.\nMulti-head attention allows the model to jointly attend";
  const query = passageFragment(ENGLISH, select(ENGLISH, quote));
  assert.deepEqual(query, {
    textStart: "applies a softmax function to",
    textEnd: "the model to jointly attend",
  });
  assertResolvesTo(ENGLISH, query, quote);
});

test("spaces and line breaks around the selection are not part of it", () => {
  const padded = " \n Multi-head attention \n";
  const page = `intro text${padded}outro`;
  const start = page.indexOf(padded);
  assert.deepEqual(
    passageFragment(page, { start, end: start + padded.length }),
    { textStart: "Multi-head attention" },
  );
  assert.equal(passageFragment("a   \n  b", { start: 1, end: 6 }), undefined);
  assert.equal(passageFragment("abc", { start: 2, end: 2 }), undefined);
});

test("a start that begins an earlier passage grows, word by word, until it is the selection's own", () => {
  const page =
    "the quick brown fox jumps over the lazy dog near the old river bank. " +
    "the quick brown fox jumps over the lazy cat on the other side of the green hill and then sleeps.";
  const quote =
    "the quick brown fox jumps over the lazy cat on the other side of the green hill and then sleeps.";
  const query = passageFragment(page, select(page, quote, 10));
  assert.deepEqual(query, {
    textStart: "the quick brown fox jumps over the lazy cat",
    textEnd: "green hill and then sleeps.",
  });
  assertResolvesTo(page, query, quote, 10);
});

test("an end that occurs inside the selection grows until it is the first one after the start", () => {
  const quote =
    "begin s1 s2 s3 s4 x1 x2 x3 x4 x5 m1 m2 m3 m4 m5 m6 x1 x2 x3 x4 x5";
  const page = `intro. ${quote}. outro`;
  const query = passageFragment(page, select(page, quote));
  assert.deepEqual(query, {
    textStart: "begin s1 s2 s3 s4",
    textEnd: "m6 x1 x2 x3 x4 x5",
  });
  assertResolvesTo(page, query, quote);
});

test("a long selection that its ends cannot tell from an earlier one is named whole, with what comes before it", () => {
  const page = "a b c d e f g h i j k l m. x a b c d e f g h i j k l m";
  const quote = "a b c d e f g h i j k l m";
  const query = passageFragment(page, select(page, quote, 10));
  assert.deepEqual(query, { textStart: quote, prefix: "x" });
  assertResolvesTo(page, query, quote, 10);
  assertResolvesTo(page, passageFragment(page, select(page, quote)), quote);
});

test("an end that has to grow past about twenty words is given up on", () => {
  const same = Array.from({ length: 30 }, (_, i) => `w${i}`).join(" ");
  const page = `${same} z. ${same} y`;
  const quote = `${same} y`;
  assert.equal(passageFragment(page, select(page, quote, 10)), undefined);
});

test("a short selection that the page says earlier is told apart by what comes before it", () => {
  const page =
    "Attention is all you need. We show that attention is enough. Attention matters.";
  const quote = "Attention";
  const second = select(page, quote, 5);
  const query = passageFragment(page, second);
  assert.equal(query?.textStart, "Attention");
  assert.ok(query?.prefix, "a prefix tells the occurrences apart");
  assert.deepEqual(findTextFragment(page, query!), second);
  assert.deepEqual(resolvedThroughLink(page, query!), second);
  const last = select(page, quote, page.lastIndexOf(quote));
  assert.deepEqual(findTextFragment(page, passageFragment(page, last)!), last);
  assert.deepEqual(
    passageFragment(page, select(page, quote)),
    { textStart: "Attention" },
    "the first occurrence needs no help",
  );
});

test("a short selection that the page repeats with the same words before it is not named", () => {
  const before = Array.from({ length: 12 }, (_, i) => `w${i}`).join(" ");
  const page = `${before} Attention. ${before} Attention. tail`;
  const second = select(page, "Attention.", page.indexOf("Attention.") + 5);
  assert.equal(passageFragment(page, second), undefined);
  assert.deepEqual(passageFragment(page, select(page, "Attention.")), {
    textStart: "Attention.",
  });
});

test("a Chinese selection is named by its first and last eight characters", () => {
  const page =
    "注意力机制可以被描述为将一个查询和一组键值对映射到一个输出的函数，其中查询、键、值和输出都是向量。输出是值的加权和。";
  const quote =
    "将一个查询和一组键值对映射到一个输出的函数，其中查询、键、值和输出都是向量。";
  const query = passageFragment(page, select(page, quote));
  assert.deepEqual(query, {
    textStart: "将一个查询和一组",
    textEnd: "和输出都是向量。",
  });
  assert.equal([...query!.textStart].length, 8);
  assert.equal([...query!.textEnd!].length, 8);
  assertResolvesTo(page, query, quote);
  const short = "查询和一组键值对映射";
  assert.deepEqual(passageFragment(page, select(page, short)), {
    textStart: short,
  });
});

test("a Chinese selection whose start is said earlier grows character by character", () => {
  const page =
    "我们提出了一种新的网络结构，它完全基于注意力机制。我们提出了一种新的网络结构，它在翻译任务上更好，训练时间也更短，而且更容易并行化处理。";
  const quote =
    "我们提出了一种新的网络结构，它在翻译任务上更好，训练时间也更短，而且更容易并行化处理。";
  const query = passageFragment(page, select(page, quote, 5));
  assert.ok(query?.textEnd);
  assert.ok([...query!.textStart].length > 8, query!.textStart);
  assertResolvesTo(page, query, quote, 5);
});

test("a selection mixing scripts counts a Chinese character as a fraction of a word", () => {
  const page =
    "我们使用 Transformer 模型进行机器翻译任务并取得了很好的结果 and more";
  const quote = "我们使用 Transformer 模型进行机器翻译任务并取得了很好的结果";
  const query = passageFragment(page, select(page, quote));
  assert.ok(query?.textEnd, "long enough to be named by its ends");
  assertResolvesTo(page, query, quote);
});

test("a name never cuts a character in two", () => {
  const page = "𠀀𠀁𠀂𠀃𠀄𠀅𠀆𠀇𠀈𠀉𠀊𠀋𠀌𠀍𠀎𠀏𠀐𠀑𠀒𠀓 tail";
  const quote = [...page].slice(0, 20).join("");
  const query = passageFragment(page, select(page, quote));
  assert.deepEqual(query, {
    textStart: [...quote].slice(0, 8).join(""),
    textEnd: [...quote].slice(-8).join(""),
  });
});

test("invisible characters in the page text are left out of the name", () => {
  const page =
    "infor\u00admation re\u200btrieval is the activity of obtaining resources relevant to an information need from a collection";
  const quote = page;
  const query = passageFragment(page, { start: 0, end: page.length });
  assert.ok(query);
  assert.doesNotMatch(
    `${query.textStart} ${query.textEnd ?? ""}`,
    /[\u00ad\u200b]/u,
  );
  assertResolvesTo(page, query, quote);
});
