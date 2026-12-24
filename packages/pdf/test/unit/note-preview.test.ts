/** The text the card on a highlight shows for one link: the block around it. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { noteBlock } from "../../src/shared/note-preview";
import { noteWindow } from "../../src/shared/note-window";
import type { TextFragmentQuery } from "../../src/shared/pdf-backlink-resolve";

const LINK = "[p. 3](/paper.pdf#page=3&color=red&%3A~%3Atext=Scaled%20dot)";
const PASSAGE = { textStart: "Scaled dot-product attention" };

/** The block around the first `LINK` (or `at`) of a note. */
function block(
  note: string,
  passage: TextFragmentQuery = PASSAGE,
  at = LINK,
): string | undefined {
  return noteBlock(noteWindow(note, note.indexOf(at)), passage);
}

test("a paragraph is shown whole, its links by their labels", () => {
  const note = `# T\n\nSee ${LINK} and [[Other#A|the other]]\nfor [[Softmax]] ([web](https://a.example/x)).\n\nNext.`;
  assert.equal(
    block(note),
    "See p. 3 and the other\nfor Softmax ([web](https://a.example/x)).",
  );
});

test("a link alone, or with only its own quote, says nothing", () => {
  assert.equal(block(`> Scaled dot-product attention\n\n${LINK}\n`), undefined);
  assert.equal(block(`> Scaled dot-product attention ${LINK}`), undefined);
  assert.equal(block(`- ${LINK}`), undefined);
  assert.equal(block(`Scaled dot-product attention ${LINK}`), undefined);
});

test("a list item is shown with what it holds, not its siblings", () => {
  const note = `- first\n- the key idea ${LINK}\n  more of it\n\n  - a child\n- last`;
  assert.equal(block(note), "- the key idea p. 3\n  more of it\n\n  - a child");
  assert.equal(block(`- a\n  - nested ${LINK}\n  - sibling`), "- nested p. 3");
  assert.equal(
    block(`1. one\n   continued ${LINK}\n2. two`),
    "1. one\n   continued p. 3",
  );
});

test("a table cell is shown as its row under the header", () => {
  const note = `| idea | where |\n| --- | :-: |\n| a | b |\n| scaling | ${LINK} |\n| c | d |`;
  assert.equal(
    block(note),
    "| idea | where |\n| --- | :-: |\n| scaling | p. 3 |",
  );
  assert.equal(
    block(`| [[a\\|b]] | ${LINK} |\n| - | - |`),
    "| b | p. 3 |\n| - | - |",
  );
});

test("a callout is shown without its quote of the passage", () => {
  const note = `> [!PDF|red] ${LINK}\n> > Scaled dot-\n> > product  attention\n> \n> my comment\n\nafter`;
  assert.equal(block(note), "> my comment");
  assert.equal(
    block(`> [!PDF|red] ${LINK}\n> > whatever was quoted\n> \n> `),
    undefined,
  );
  assert.equal(
    block(`> [!note]- Why it matters ${LINK}\n> because`),
    "> **Why it matters p. 3**\n> because",
  );
});

test("a quote holding the link keeps another quote and its own words", () => {
  assert.equal(
    block(`> someone else said ${LINK}\n> > another passage`),
    "> someone else said p. 3\n> > another passage",
  );
});

test("a passage named by its two ends is recognised in the quote", () => {
  const passage = { textStart: "Scaled dot", textEnd: "of keys" };
  assert.equal(
    block(`> Scaled dot products of keys\n> ${LINK}`, passage),
    undefined,
  );
});

test("a property shows its line", () => {
  assert.equal(
    block(`---\ntags: a\nsource: "${LINK}"\n---\nbody`),
    "source: p. 3",
  );
  assert.equal(
    block(`---\nrelated:\n  - "[[x]]"\n  - "${LINK}"\n---\n`),
    "related:\n  - p. 3",
  );
});

test("a heading is shown alone", () => {
  assert.equal(block(`intro\n## Attention ${LINK}\ntext`), "## Attention p. 3");
});

test("CRLF text and Chinese text", () => {
  const note = `标题\r\n\r\n缩放点积注意力很重要 ${LINK} ，\r\n因为梯度。\r\n\r\n下一段`;
  assert.equal(block(note), "缩放点积注意力很重要 p. 3 ，\n因为梯度。");
  assert.equal(
    block(`> 缩放点积\r\n> 注意力 ${LINK}`, { textStart: "缩放点积注意力" }),
    undefined,
  );
});

test("comments and block ids are not shown", () => {
  assert.equal(block(`see ${LINK} %%private%% here ^abc-1`), "see p. 3  here");
});

test("the window is cut at line starts and keeps UTF-16 offsets", () => {
  const before = "字𝕏\n".repeat(3000);
  const note = `${before}here ${LINK}\n${"y\n".repeat(5000)}`;
  const window = noteWindow(note, note.indexOf(LINK));
  assert.equal(window.atStart, false);
  assert.ok(window.text.length <= 8_000);
  assert.ok(window.text.startsWith("字𝕏\n"));
  assert.ok(window.text.slice(window.offset).startsWith(LINK));
  assert.equal(noteWindow("abc", 99).offset, 3);
  const oneLine = "x".repeat(10_000);
  assert.equal(noteWindow(oneLine, 6_000).offset, 4_000);
});

test("the properties and a rule end the block under them", () => {
  const note = `---\ntags: [x]\n---\nThis claim ${LINK} matters.`;
  assert.equal(block(note), "This claim p. 3 matters.");
  assert.equal(block(`above\n***\nsee ${LINK}\n---\nbelow`), "see p. 3");
});

test("%% in code is text, not a comment", () => {
  const note = `Use \`printf("%%d")\` as in ${LINK} and write \`%%s\` too.`;
  assert.equal(
    block(note),
    'Use `printf("%%d")` as in p. 3 and write `%%s` too.',
  );
  assert.equal(
    block(`\`\`\`\n%%\n\`\`\`\n\nsee ${LINK} %%no%% here`),
    "see p. 3  here",
  );
});

test("a comment over blank lines stays hidden", () => {
  assert.equal(block(`%%\nold draft\n\nprivate remark ${LINK}\n%%`), undefined);
  assert.equal(block(`%%\nnever closed ${LINK}`), undefined);
  assert.equal(
    block(`%%\nold\n\nprivate\n%%\nsee ${LINK} here`),
    "see p. 3 here",
  );
  assert.equal(
    block(`---\nformat: "%%"\n---\nsee ${LINK} here`),
    "see p. 3 here",
  );
});
