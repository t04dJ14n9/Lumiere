/**
 * Multi-line selections as Obsidian draws them (1.14.4:
 * /workspace/plans/multiline-selection-findings.md; row heights and corners
 * measured on 1.15.1): the tint fills each row's line-height box, with square
 * corners, and runs to just past the line's text with a short stub for the
 * line break; empty lines get a thin stub, code blocks are tinted only on
 * their code, and revealed HTML, quotes and lists look like Obsidian's source.
 * A mouse drag keeps everything rendered until the button is released.
 */
import { test, expect, type Page } from "@playwright/test";
import { open } from "./harness";

const NOTE = [
  "# Core fixture",
  "A paragraph with **bold**, _italic_ and `literal` text.",
  "",
  "```text",
  "plain code line one",
  "```",
  "",
  '<div class="note">HTML block content</div>',
  "",
  "> A quoted line with **bold**",
  "",
  "- first item",
  "- second item",
  "",
  "### Third heading",
  "",
  "Trailing paragraph.",
  "",
].join("\n");
const lines = NOTE.split("\n");
const start = (n: number) =>
  lines.slice(0, n - 1).reduce((sum, line) => sum + line.length + 1, 0);
const end = (n: number) => start(n) + lines[n - 1]!.length;

async function select(page: Page, anchor: number, head: number) {
  await page.evaluate(
    ([anchor, head]) => {
      const view = [...window.harness.views[0]!.plugins].find(
        (fiber) => fiber.definition.name === "livePreview",
      )!.context!.editor.view;
      view.focus();
      view.dispatch({ selection: { anchor: anchor!, head: head! } });
    },
    [anchor, head],
  );
  await page.waitForTimeout(100);
}

const line = (page: Page, n: number) =>
  page.locator(".cm-content > .cm-line").nth(n - 1);

/** Drawn selection rectangles that overlap a line, vertically. */
const rectsOn = (page: Page, n: number) =>
  line(page, n).evaluate((element) => {
    const box = element.getBoundingClientRect();
    return [...document.querySelectorAll(".cm-selectionBackground")]
      .map((marker) => marker.getBoundingClientRect())
      .filter(
        (rect) =>
          rect.width > 0 &&
          rect.top < box.bottom - 2 &&
          rect.bottom > box.top + 2,
      )
      .map((rect) => ({ left: rect.left, right: rect.right }));
  });

test("the selection hugs each line's text, with stubs and no full-width band", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await open(page, NOTE);
  await select(page, start(2), end(15));
  const content = (await page.locator(".cm-content").boundingBox())!;

  // A text line: tinted to just past its text, far from the right edge.
  const paragraph = await rectsOn(page, 2);
  const textRight = await line(page, 2).evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return Math.max(...[...range.getClientRects()].map((rect) => rect.right));
  });
  const right = Math.max(...paragraph.map((rect) => rect.right));
  expect(right).toBeGreaterThan(textRight);
  expect(right - textRight).toBeLessThan(12);
  expect(right).toBeLessThan(content.x + content.width - 100);

  // An empty line: one thin stub.
  const empty = await rectsOn(page, 3);
  expect(empty).toHaveLength(1);
  expect(empty[0]!.right - empty[0]!.left).toBeLessThanOrEqual(5);

  // A code line: only the code is tinted, not the block's width.
  const code = await rectsOn(page, 5);
  const block = (await line(page, 5).boundingBox())!;
  expect(Math.max(...code.map((rect) => rect.right))).toBeLessThan(
    block.x + block.width - 100,
  );

  // The last line ends at its text, with no stub.
  const last = await rectsOn(page, 15);
  const lastText = await line(page, 15).evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return Math.max(...[...range.getClientRects()].map((rect) => rect.right));
  });
  expect(
    Math.abs(Math.max(...last.map((rect) => rect.right)) - lastText),
  ).toBeLessThan(2);
});

test("revealed HTML keeps its colours, quotes show a dim > and lists a dim -", async ({
  page,
}) => {
  await open(page, NOTE);
  await select(page, start(8), end(13));
  const html = line(page, 8);
  await expect(html).toContainText('<div class="note">');
  await expect(html.locator(".token.tag").first()).toBeAttached();
  await expect(html.locator(".token.attr-name")).toHaveText("class");
  await expect(html.locator(".token.attr-value").first()).toContainText("note");

  const quote = line(page, 10);
  await expect(quote).toHaveClass(/is-revealed/);
  await expect(quote).toHaveCSS("background-image", "none");
  // The line keeps its indent and the `>` hangs into it, on the first row only.
  await expect(quote).toHaveCSS("padding-left", "16px");
  await expect(quote).toHaveCSS("text-indent", "-14px");
  await expect(quote.locator(".md-syntax-mark").first()).toHaveText(">");

  // The revealed `-` is dim and the item's text stays where it was.
  const item = line(page, 12);
  await expect(item.locator(".md-list-mark-source")).toHaveText("- ");
  const mark = item.locator(".md-list-mark-source");
  const markColour = await mark.evaluate(
    (element) => getComputedStyle(element).color,
  );
  const textColour = await item.evaluate(
    (element) => getComputedStyle(element).color,
  );
  expect(markColour).not.toBe(textColour);
});

test("the list item's text does not move when its marker is revealed", async ({
  page,
}) => {
  await open(page, NOTE);
  const textLeft = () =>
    page.locator(".cm-line", { hasText: "first item" }).evaluate((element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        const index = node.nodeValue!.indexOf("first");
        if (index >= 0) {
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + 1);
          return range.getBoundingClientRect().left;
        }
      }
      return NaN;
    });
  await select(page, start(17), start(17));
  const rendered = await textLeft();
  await select(page, start(12), end(12));
  expect(Math.abs((await textLeft()) - rendered)).toBeLessThan(1.5);
});

test("a mouse drag keeps the note rendered until the button is released", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await open(page, NOTE);
  await select(page, start(17), start(17));
  const paragraph = line(page, 2);
  await expect(paragraph).not.toContainText("**");
  await expect(page.locator(".code-language")).toHaveText(/text/i);
  const from = (await paragraph.boundingBox())!;
  // The rendered HTML block's widget.
  const html = page.locator(".cm-content .hybrid-block").first();
  await expect(html).toBeVisible();
  const to = (await html.boundingBox())!;

  await page.mouse.move(from.x + 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 40, to.y + to.height / 2, { steps: 10 });
  // Mid-drag: the selection is drawn, but nothing is revealed yet.
  await expect(
    page.locator(".mw-selection-layer .cm-selectionBackground").first(),
  ).toBeVisible();
  await expect(paragraph).not.toContainText("**");
  await expect(html).toBeVisible();
  await expect(page.locator(".code-language")).toHaveText(/text/i);

  await page.mouse.up();
  // Released: the touched lines show their source.
  await expect(paragraph).toContainText("**bold**");
  await expect(page.locator(".code-language")).toHaveCount(0);
  await expect(line(page, 4)).toContainText("```text");
});

/** For each visual row of a line: its text's right edge and the tint's. */
const rows = (page: Page, n: number) =>
  line(page, n).evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const text = [...range.getClientRects()].filter((r) => r.width > 0);
    const tops = [...new Set(text.map((r) => Math.round(r.top)))].sort(
      (a, b) => a - b,
    );
    const tint = [...document.querySelectorAll(".cm-selectionBackground")]
      .map((marker) => marker.getBoundingClientRect())
      .filter((r) => r.width > 0);
    return tops.map((top) => {
      const row = text.filter((r) => Math.abs(Math.round(r.top) - top) < 3);
      const mid = top + row[0]!.height / 2;
      const marks = tint.filter((r) => r.top < mid && r.bottom > mid);
      return {
        text: Math.max(...row.map((r) => r.right)),
        tint: marks.length ? Math.max(...marks.map((r) => r.right)) : null,
      };
    });
  });

for (const code of [false, true]) {
  test(`wrapped ${code ? "code lines" : "paragraphs"}: each visual row's tint ends at its text`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 420, height: 700 });
    const long = "abcdefghijklmnopqrstuvwxyzabcdefghij";
    const two = `short first ${long} end`;
    const three = `tiny ${long} ${long} ${long} done`;
    const body = code
      ? ["```text", two, three, "```", "next", ""]
      : [two, three, "next", ""];
    await open(page, body.join("\n"));
    const lineNo = code ? 2 : 1;
    const startPos = code ? 8 : 0;
    const endPos = startPos + two.length + 1 + three.length + 1;
    await select(page, startPos, endPos);
    for (const n of [lineNo, lineNo + 1]) {
      const measured = await rows(page, n);
      expect(measured.length).toBeGreaterThanOrEqual(2);
      for (const row of measured.slice(0, -1)) {
        expect(row.tint).not.toBeNull();
        // Hugs the text (a wrap point may leave a trailing space).
        expect(row.tint! - row.text).toBeLessThan(14);
      }
    }
  });
}

/**
 * Every visual row of line `n`: the selected text's box and the union of
 * the tint markers that overlap it vertically. Rows come from the browser's
 * own text layout, independent of the layer's arithmetic.
 */
const bands = (page: Page, n: number) =>
  line(page, n).evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const text = [...range.getClientRects()].filter((r) => r.width > 0);
    const rows: { top: number; bottom: number; left: number; right: number }[] =
      [];
    for (const r of [...text].sort((a, b) => a.top - b.top)) {
      const mid = (r.top + r.bottom) / 2;
      const row = rows.find((row) => mid >= row.top && mid <= row.bottom);
      if (row) {
        row.top = Math.min(row.top, r.top);
        row.bottom = Math.max(row.bottom, r.bottom);
        row.left = Math.min(row.left, r.left);
        row.right = Math.max(row.right, r.right);
      } else {
        rows.push({
          top: r.top,
          bottom: r.bottom,
          left: r.left,
          right: r.right,
        });
      }
    }
    const tint = [
      ...document.querySelectorAll(
        ".mw-selection-layer .cm-selectionBackground",
      ),
    ]
      .map((m) => m.getBoundingClientRect())
      .filter((r) => r.width > 0);
    return rows.map((row) => {
      const marks = tint.filter(
        (m) => m.top < row.bottom - 1 && m.bottom > row.top + 1,
      );
      return {
        text: row,
        tint: marks.length
          ? {
              top: Math.min(...marks.map((m) => m.top)),
              bottom: Math.max(...marks.map((m) => m.bottom)),
              left: Math.min(...marks.map((m) => m.left)),
              right: Math.max(...marks.map((m) => m.right)),
            }
          : null,
      };
    });
  });

/** A line's content box (its padding left out), where the tint is drawn. */
const lineMetrics = (page: Page, n: number) =>
  line(page, n).evaluate((element) => {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    const padTop = parseFloat(style.paddingTop) || 0;
    const padBottom = parseFloat(style.paddingBottom) || 0;
    return {
      lineTop: box.top,
      lineBottom: box.bottom,
      contentTop: box.top + padTop,
      contentBottom: box.bottom - padBottom,
    };
  });

const LONG = "abcdefghijklmnopqrstuvwxyzabcdefghij";
const WRAPPED = `tiny ${LONG} ${LONG} ${LONG} done`;
const CASES = [
  {
    name: "proportional 16px / 1.5",
    font: "Arial, sans-serif",
    size: 16,
    lh: 1.5,
  },
  { name: "monospace 16px / 1.5", font: "monospace", size: 16, lh: 1.5 },
  { name: "proportional 14px / 2", font: "Arial, sans-serif", size: 14, lh: 2 },
  {
    name: "proportional 20px / 1.2",
    font: "Arial, sans-serif",
    size: 20,
    lh: 1.2,
  },
];
for (const c of CASES) {
  for (const kind of ["paragraph", "heading", "code"] as const) {
    test(`wrapped ${kind} rows (${c.name}): every band fills its row's line-height box`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 420, height: 900 });
      const body =
        kind === "code"
          ? ["```text", WRAPPED, "```", "next", ""]
          : kind === "heading"
            ? [`## ${WRAPPED}`, "next", ""]
            : [WRAPPED, "next", ""];
      await open(page, body.join("\n"));
      await page.evaluate((value) => window.harness.configureEditor(value), {
        fontSize: c.size,
        lineHeight: c.lh,
      });
      await page.addStyleTag({
        content: `.cm-content .cm-line, .cm-content .cm-line * { font-family: ${c.font} !important; }`,
      });
      // Let fonts and CodeMirror's measurement settle before selecting.
      await page.evaluate(() =>
        document.fonts.ready.then(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            ),
        ),
      );
      const n = kind === "code" ? 2 : 1;
      const from = kind === "code" ? 8 : 0;
      const lineText = kind === "heading" ? `## ${WRAPPED}` : WRAPPED;
      // Caret far away first so the line keeps its rendered form, then select
      // the whole line with its break.
      await select(page, from, from + lineText.length + 1);
      const measured = await bands(page, n);
      expect(measured.length, "visual rows").toBeGreaterThanOrEqual(3);
      const metrics = await lineMetrics(page, n);
      measured.forEach(({ text, tint }, i) => {
        const label = `row ${i + 1}`;
        expect(tint, label).not.toBeNull();
        // Vertical: the band covers the row's text boxes top to bottom, and
        // reaches past them into the row's leading (Obsidian's rows are as
        // tall as the line-height, not as the glyphs).
        expect(tint!.top, `${label} top`).toBeLessThanOrEqual(text.top + 0.5);
        expect(tint!.bottom, `${label} bottom`).toBeGreaterThanOrEqual(
          text.bottom - 0.5,
        );
        // Horizontal, both sides: starts at the text, ends just past it.
        expect(Math.abs(tint!.left - text.left), `${label} left`).toBeLessThan(
          3,
        );
        expect(tint!.right - text.right, `${label} right`).toBeGreaterThan(-1);
        expect(tint!.right - text.right, `${label} right`).toBeLessThan(14);
      });
      // The rows fill the whole line-height box: the first starts at the
      // content top (a heading's padding-top stays untinted) and the last
      // ends at the content bottom.
      const first = measured[0]!;
      const last = measured[measured.length - 1]!;
      expect(
        Math.abs(first.tint!.top - metrics.contentTop),
        "first row starts at the content top",
      ).toBeLessThan(1);
      expect(
        Math.abs(last.tint!.bottom - metrics.contentBottom),
        "last row ends at the content bottom",
      ).toBeLessThan(1);
      // The leading above the glyphs is tinted, as in Obsidian (where the
      // line height leaves any: not a heading's, nor a 1.2 line height's).
      if (c.lh >= 1.5 && kind !== "heading") {
        expect(
          first.text.top - first.tint!.top,
          "leading above the glyphs is tinted",
        ).toBeGreaterThan(0.4);
      }
      // Consecutive bands meet: no gap and no overlap between rows.
      for (let i = 1; i < measured.length; i++) {
        const gap = measured[i]!.tint!.top - measured[i - 1]!.tint!.bottom;
        expect(Math.abs(gap), `gap above row ${i + 1}`).toBeLessThan(1.5);
      }
    });
  }
}

/** Markers of the drawn selection, in scroller-independent client pixels. */
const selectionMarks = (page: Page) =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll(
        ".mw-selection-layer .cm-selectionBackground",
      ),
    ].map((m) => {
      const r = m.getBoundingClientRect();
      return {
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        radius: getComputedStyle(m).borderTopLeftRadius,
      };
    }),
  );

/** Whether two rectangles overlap or touch, so they read as one outline. */
function connected(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number },
): boolean {
  const x = a.left < b.right + 1.5 && b.left < a.right + 1.5;
  const y = a.top < b.bottom + 1.5 && b.top < a.bottom + 1.5;
  return x && y;
}

function oneOutline(
  marks: { left: number; right: number; top: number; bottom: number }[],
): boolean {
  if (marks.length === 0) {
    return false;
  }
  const seen = new Set<number>([0]);
  const queue = [0];
  while (queue.length) {
    const i = queue.pop()!;
    marks.forEach((other, j) => {
      if (!seen.has(j) && connected(marks[i]!, other)) {
        seen.add(j);
        queue.push(j);
      }
    });
  }
  return seen.size === marks.length;
}

const NESTED = [
  "- Short parent",
  "  - Nested child that wraps on a narrow pane, with `inline code` in the line",
  "- Another sibling at the parent indent",
  "",
].join("\n");

test("a nested list selection fills each row's line-height box with square corners and stays one outline", async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 700 });
  await open(page, NESTED);
  await select(page, 0, NESTED.length);
  const marks = await selectionMarks(page);
  expect(marks.length, "markers").toBeGreaterThanOrEqual(3);
  expect(oneOutline(marks), JSON.stringify(marks)).toBe(true);

  const parent = line(page, 1);
  const nested = line(page, 2);
  const parentBox = (await parent.boundingBox())!;
  const nestedBox = (await nested.boundingBox())!;
  const parentMarks = marks.filter(
    (m) =>
      m.top < parentBox.y + parentBox.height - 2 && m.bottom > parentBox.y + 2,
  );
  const nestedMarks = marks.filter(
    (m) =>
      m.top < nestedBox.y + nestedBox.height - 2 && m.bottom > nestedBox.y + 2,
  );
  expect(parentMarks.length).toBeGreaterThan(0);
  expect(nestedMarks.length).toBeGreaterThan(0);
  // Tint starts at the list marker, not the hanging indent.
  const parentLeft = await parent.evaluate((element) => {
    const mark =
      element.querySelector(".list-bullet, .md-list-mark-source") ?? element;
    const pad = parseFloat(getComputedStyle(mark).paddingInlineStart) || 0;
    return mark.getBoundingClientRect().left + pad;
  });
  const tintLeft = Math.min(...parentMarks.map((m) => m.left));
  expect(Math.abs(tintLeft - parentLeft), "starts at the marker").toBeLessThan(
    6,
  );

  // The tint fills the parent's line box (a list line's 1.2 px padding is
  // within the slack the layer ignores), not just the glyphs.
  const metrics = await lineMetrics(page, 1);
  const top = Math.min(...parentMarks.map((m) => m.top));
  expect(
    Math.abs(top - metrics.lineTop),
    "fills the parent's row",
  ).toBeLessThan(1);
  // No rounding: every corner is square, as in Obsidian.
  expect(marks.map((m) => m.radius)).toEqual(marks.map(() => "0px"));
});

/**
 * How far line `n`'s tint starts from its bullet, in pixels; Infinity while
 * the line has no tint.
 */
const tintFromBullet = (page: Page, n: number) =>
  line(page, n).evaluate((element) => {
    const box = element.getBoundingClientRect();
    const mark =
      element.querySelector(".list-bullet, .md-list-mark-source") ?? element;
    const pad = parseFloat(getComputedStyle(mark).paddingInlineStart) || 0;
    const lefts = [
      ...document.querySelectorAll(
        ".mw-selection-layer .cm-selectionBackground",
      ),
    ]
      .map((marker) => marker.getBoundingClientRect())
      .filter(
        (rect) =>
          rect.width > 0 &&
          rect.top < box.bottom - 2 &&
          rect.bottom > box.top + 2,
      )
      .map((rect) => rect.left);
    return lefts.length === 0
      ? Infinity
      : Math.abs(
          Math.min(...lefts) - (mark.getBoundingClientRect().left + pad),
        );
  });

/**
 * Vim's block cursor cannot cover a list item's `-`: the bullet replaces it.
 * With the cursor there, the tint keeps the marker, so that item's bullet is
 * tinted like the others.
 */
for (const direction of ["back onto", "forward onto"] as const) {
  test(`a Vim visual selection ${direction} a list marker tints the bullet`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 700, height: 500 });
    const note = ["- first item", "- second item", "- third item", ""].join(
      "\n",
    );
    await open(page, note, "obsidian", {
      features: { vim: { enabled: true, config: {} } },
    });
    const editor = page.locator(".cm-editor");
    const from = direction === "back onto" ? note.indexOf("third") : 0;
    await select(page, from, from);
    await page.keyboard.press("Escape");
    await expect(editor).toHaveAttribute("data-caret-mode", "normal");
    if (direction === "back onto") {
      // From the end of the last item to the first item's marker.
      await page.keyboard.press("$");
      await page.keyboard.press("v");
      await page.keyboard.press("g");
      await page.keyboard.press("g");
      await page.keyboard.press("0");
    } else {
      // From the first item's marker to the second item's.
      await page.keyboard.press("0");
      await page.keyboard.press("v");
      await page.keyboard.press("j");
      await page.keyboard.press("0");
    }
    await expect(editor).toHaveAttribute("data-caret-mode", "visual");
    for (const n of [1, 2]) {
      await expect
        .poll(() => tintFromBullet(page, n), {
          message: `line ${n}'s tint starts at its bullet`,
        })
        .toBeLessThan(2);
    }
  });
}

test("a CJK nested list selection is still one outline filling its rows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 700 });
  const note = [
    "- 短父项",
    "  - 这是一个会在窄栏里换行的嵌套子项，行内有 `代码` 标记",
    "- 父级的另一项",
    "",
  ].join("\n");
  await open(page, note);
  await select(page, 0, note.length);
  const marks = await selectionMarks(page);
  expect(marks.length).toBeGreaterThanOrEqual(3);
  expect(oneOutline(marks), JSON.stringify(marks)).toBe(true);
  const metrics = await lineMetrics(page, 1);
  const top = Math.min(...marks.map((m) => m.top));
  expect(Math.abs(top - metrics.lineTop), "fills the first row").toBeLessThan(
    1,
  );
});

test("same-indent numbered lists still join into one outline", async ({
  page,
}) => {
  await page.setViewportSize({ width: 700, height: 500 });
  const note = ["1. First item", "2. Second item", "3. Third item", ""].join(
    "\n",
  );
  await open(page, note);
  await select(page, 0, note.length);
  const marks = await selectionMarks(page);
  expect(marks.length).toBeGreaterThanOrEqual(3);
  expect(oneOutline(marks), JSON.stringify(marks)).toBe(true);
  const firstLeft = await line(page, 1).evaluate((element) => {
    const mark = element.querySelector(".md-list-number") ?? element;
    const pad = parseFloat(getComputedStyle(mark).paddingInlineStart) || 0;
    return mark.getBoundingClientRect().left + pad;
  });
  const tintLeft = Math.min(...marks.map((m) => m.left));
  expect(Math.abs(tintLeft - firstLeft), "starts at the number").toBeLessThan(
    6,
  );
});

test("a heading's space above the title stays untinted and its line-height box is tinted", async ({
  page,
}) => {
  await page.setViewportSize({ width: 700, height: 500 });
  const note = ["A paragraph.", "", "### Heading title", "Body.", ""].join(
    "\n",
  );
  await open(page, note);
  const heading = line(page, 3);
  await select(page, note.indexOf("###"), note.indexOf("Body."));
  const marks = await selectionMarks(page);
  const headingMarks = marks.filter((m) => m.bottom - m.top > 0);
  expect(headingMarks.length).toBeGreaterThan(0);
  const metrics = await lineMetrics(page, 3);
  const top = Math.min(...headingMarks.map((m) => m.top));
  expect(top, "not in heading padding").toBeGreaterThanOrEqual(
    metrics.contentTop - 1,
  );
  // The tint starts at the content top: the leading above the glyphs is tinted.
  expect(top, "fills the line-height box").toBeLessThanOrEqual(
    metrics.contentTop + 1,
  );
  const pad = await heading.evaluate((element) =>
    parseFloat(getComputedStyle(element).paddingTop),
  );
  expect(pad, "fixture has space above the heading").toBeGreaterThan(8);
});

/**
 * An open footnote preview is an out-of-flow descendant of the reference in
 * the line; it is not document text. Selecting the line (hovering the
 * reference, then Shift+Down) must tint only the line's own row and its
 * break, whether the preview is hidden, open below or open above.
 * The oracle is the known layout: the .cm-line box and the preview box.
 */
for (const mode of ["hidden", "below", "above"] as const) {
  test(`a footnote preview (${mode}) adds no selection rows or runs`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 640, height: 480 });
    const filler =
      mode === "above" ? Array(14).fill("filler").join("\n\n") + "\n\n" : "";
    const definition = `[^n]: ${"A long definition that wraps over several rows. ".repeat(14)}`;
    const doc = `${filler}before[^n] after\nnext\n\n${definition}\n`;
    await open(page, doc);
    // Harness mounts in a content-sized .panel; constrain it like the real
    // webview so .cm-scroller scrolls (needed for the "above" flip).
    await page.addStyleTag({
      content:
        ".panel { height: 100%; min-height: 0; display: flex; flex-direction: column; }",
    });
    await expect
      .poll(() =>
        page.evaluate(
          () => document.querySelector(".cm-scroller")!.clientHeight,
        ),
      )
      .toBeLessThanOrEqual(480);
    const at = filler.length;
    await page.evaluate((pos) => window.harness.reveal(pos), at);
    const target = page.locator(".cm-content > .cm-line", {
      hasText: "before",
    });
    await expect(target).toHaveCount(1);
    if (mode === "above") {
      // Bring the line to the bottom of the webview so the preview flips up.
      await target.evaluate((line) => {
        const scroller = line.closest(".cm-scroller")!;
        scroller.scrollTop +=
          line.getBoundingClientRect().bottom - (window.innerHeight - 120);
      });
      await page.waitForTimeout(100);
    }
    const reference = target.locator(".mw-footnote-ref");
    await expect(reference).toBeVisible();
    const preview = reference.locator(".footnote-preview");
    if (mode !== "hidden") {
      await reference.hover();
      await expect(preview).toBeVisible();
      await expect(preview).toContainText("A long definition");
    }
    await page.keyboard.press("Shift+ArrowDown");
    await page.waitForTimeout(150);
    if (mode !== "hidden" && !(await preview.isVisible())) {
      // The line may be redrawn under the pointer; hover it again so the
      // preview is open over the selection.
      await page.mouse.move(0, 0);
      await reference.hover();
      await page.waitForTimeout(150);
    }
    if (mode !== "hidden") {
      await expect(preview).toBeVisible();
      const isAbove = await preview.evaluate((el) =>
        el.classList.contains("is-above"),
      );
      expect(isAbove).toBe(mode === "above");
    }
    const sel = await page.evaluate(() => {
      const view = [...window.harness.views[0]!.plugins].find(
        (fiber) => fiber.definition.name === "livePreview",
      )!.context!.editor.view;
      return view.state.selection.main;
    });
    expect(sel.from).toBe(at);
    expect(sel.to).toBe(at + "before[^n] after\n".length);

    const geometry = await target.evaluate((line) => {
      const box = line.getBoundingClientRect();
      const pop = line.querySelector(".footnote-preview") as HTMLElement;
      const popBox = pop && !pop.hidden ? pop.getBoundingClientRect() : null;
      const marks = [
        ...document.querySelectorAll(
          ".mw-selection-layer .cm-selectionBackground",
        ),
      ].map((m) => {
        const r = m.getBoundingClientRect();
        return {
          top: r.top,
          bottom: r.bottom,
          left: r.left,
          right: r.right,
          height: r.height,
          width: r.width,
        };
      });
      return {
        line: {
          top: box.top,
          bottom: box.bottom,
          left: box.left,
          right: box.right,
        },
        pop: popBox && {
          top: popBox.top,
          bottom: popBox.bottom,
          left: popBox.left,
          right: popBox.right,
        },
        marks,
      };
    });
    const { line: row, pop, marks } = geometry;
    expect(marks.length).toBeGreaterThan(0);
    for (const m of marks) {
      expect(m.height, "positive height").toBeGreaterThan(0);
      expect(m.width, "positive width").toBeGreaterThan(0);
      // Only the document row: nothing above or below the line box.
      expect(m.top, "inside the row").toBeGreaterThanOrEqual(row.top - 1);
      expect(m.bottom, "inside the row").toBeLessThanOrEqual(row.bottom + 1);
      if (pop) {
        const overlaps =
          m.left < pop.right &&
          m.right > pop.left &&
          m.top < pop.bottom &&
          m.bottom > pop.top;
        expect(overlaps, "no tint on the preview").toBe(false);
      }
    }
    // One row: the markers share one band.
    expect(new Set(marks.map((m) => Math.round(m.top))).size).toBe(1);
  });
}
