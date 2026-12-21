import { expect, test, type Page } from "@playwright/test";
import { localFragment, nativeLinks } from "../../src/shared/native-links";
import { noteLinkText } from "../../src/shared/note-link-text";
import type { PagePassage, PdfSelection } from "../../src/shared/selection";
import { parseLocationFragment } from "../../src/shared/pdf-location";
import {
  formatPdfDeepLink,
  parsePdfDeepLinkFragment,
} from "../../src/shared/text-fragment";
import { openView, send } from "./view-controls-support";
import { messages, pagePoint, selectText } from "./viewer-support";

/**
 * Copy Link for Notes names the passage it links to (shared/note-link-passage.ts),
 * and the PDF paints that passage where a note links to it. The extension
 * writes the link from what the viewer reports with the selection, so this
 * runs the whole way round: select in the real viewer, write the link as the
 * extension does, read it back as a note's reader does, and show it as a
 * backlink.
 */

const SOURCE = { path: "papers/passage.pdf" };

/** The viewer's last report of a text selection: the selection and its passages. */
async function lastReport(
  page: Page,
): Promise<{ selection: PdfSelection; passages?: PagePassage[] } | undefined> {
  const report = (await messages(page))
    .filter((message) => message.type === "selection")
    .at(-1);
  return report?.selection
    ? (report as unknown as {
        selection: PdfSelection;
        passages?: PagePassage[];
      })
    : undefined;
}

/**
 * passage.pdf (test/fixtures/make-fixtures.mjs, `PASSAGE`): lines of 9 point
 * Courier, 5.4 points a character, 16 points apart from 50 points below the
 * page's top and 30 points from its left. `at(line, chars)` is a point on
 * the right half of the `chars`th character of line `line` (1-based), where
 * a drag that ends selects that character; the drag must end on text, as
 * the viewer finds no character in the blank beside it.
 */
const TOP = 50;
const LEADING = 16;
const midline = (line: number) => TOP + (line - 1) * LEADING - 3;
const endOf = (chars: number): number => 30 + 5.4 * (chars - 0.25);
// Page 1's line 8 and page 2's line 1.
const PAGE_ONE_LINE_8 = "information from different subspaces. With a";
const PAGE_TWO_LINE_1 = "single head, averaging inhibits this. The cost";

/** The report of a selection that ends with `tail`: the drag's last one, once it has settled. */
async function reportEndingWith(page: Page, tail: string) {
  await expect
    .poll(async () => {
      const { selection, passages } = (await lastReport(page)) ?? {};
      return selection?.kind === "text" && selection.text.endsWith(tail)
        ? passages?.length
        : undefined;
    })
    .toBeGreaterThan(0);
  return (await lastReport(page))!;
}

/** The link a note holds, read as VSCodian's note readers read it. */
function readLink(markdown: string) {
  const [link] = nativeLinks(markdown).filter(({ href }) =>
    href.includes(".pdf#"),
  );
  const parts = localFragment(link!.href)!;
  return { ...parts, ...parsePdfDeepLinkFragment(parts.fragment) };
}

async function paintAsBacklink(
  page: Page,
  hit: { page: number; textFragment: object },
) {
  await send(page, {
    type: "pdfBacklinks",
    load: 1,
    hits: [
      {
        noteUri: "file:///tmp/vault/notes/synthetic.md",
        notePath: "notes/synthetic.md",
        linkOffset: 0,
        pdfKey: "passage.pdf",
        ...hit,
      },
    ],
  } as Parameters<typeof send>[1]);
}

/** The painted lines of the overlay, as [left, top, right, bottom] in page points. */
async function overlayLines(page: Page, pageNumber: number) {
  return page.evaluate((index) => {
    const layer = document.querySelector(
      `.page[data-page-index="${index}"]`,
    ) as HTMLElement;
    const scale = layer.getBoundingClientRect().width / 300;
    return [
      ...layer.querySelectorAll<HTMLElement>(".pdf-backlink-overlay-line"),
    ].map((line) => {
      const left = parseFloat(line.style.left) / scale;
      const top = parseFloat(line.style.top) / scale;
      return [
        left,
        top,
        left + parseFloat(line.style.width) / scale,
        top + parseFloat(line.style.height) / scale,
      ];
    });
  }, pageNumber - 1);
}

test("a long selection is linked by its two ends, and the link paints that passage, not the earlier one it starts like", async ({
  page,
}) => {
  await openView(page, {}, "slim", "&pdf=passage.pdf");
  const at = await pagePoint(page, 1);
  // From the start of line 6 to the end of line 8.
  await selectText(
    page,
    at(31, midline(6)),
    at(endOf(PAGE_ONE_LINE_8.length), midline(8)),
  );
  const report = await reportEndingWith(page, "With a");
  const copied = noteLinkText(report.selection, SOURCE, {
    passages: report.passages!,
  });

  // Line 1 opens with the same five words, so the start grew by one.
  expect(copied).toContain(
    "[p. 1](/papers/passage.pdf#page=1:~:text=" +
      "Attention%20is%20all%20you%20need.%20Multi%2Dhead," +
      "from%20different%20subspaces.%20With%20a)",
  );
  const link = readLink(copied);
  expect(link).toMatchObject({
    path: "/papers/passage.pdf",
    page: 1,
    textFragment: {
      textStart: "Attention is all you need. Multi-head",
      textEnd: "from different subspaces. With a",
    },
  });

  await paintAsBacklink(page, {
    page: 1,
    textFragment: link.textFragment!,
  });
  await expect(page.locator(".pdf-backlink-overlay-line")).toHaveCount(3);
  const painted = await overlayLines(page, 1);
  const selected = (report.selection as Extract<PdfSelection, { kind: "text" }>)
    .pages[0]!.rects;
  expect(painted).toHaveLength(selected.length);
  painted.forEach((line, index) => {
    line.forEach((edge, side) => {
      expect(Math.abs(edge - selected[index]![side]!)).toBeLessThan(1.5);
    });
  });
  // Nothing on line 1: its words are the link's start, but it does not follow.
  expect(Math.min(...painted.map(([, top]) => top!))).toBeGreaterThan(
    TOP + 4 * LEADING,
  );
});

test("a selection across two pages is one link per page, each with its own page's words", async ({
  page,
}) => {
  await openView(page, { pageLayout: "spread" }, "slim", "&pdf=passage.pdf");
  const from = await pagePoint(page, 1);
  const to = await pagePoint(page, 2);
  // From the start of page 1's line 6 to the end of page 2's line 1.
  await selectText(
    page,
    from(31, midline(6)),
    to(endOf(PAGE_TWO_LINE_1.length), midline(1)),
  );
  const report = await reportEndingWith(page, "The cost");
  expect(report.passages).toHaveLength(2);
  const copied = noteLinkText(report.selection, SOURCE, {
    passages: report.passages!,
  });
  expect(copied).toBe(
    "> Attention is all you need. Multi-head attention allows the model to " +
      "jointly attend to information from different subspaces. With a " +
      "single head, averaging inhibits this. The cost\n\n" +
      "[p. 1](/papers/passage.pdf#page=1:~:text=" +
      "Attention%20is%20all%20you%20need.%20Multi%2Dhead," +
      "from%20different%20subspaces.%20With%20a), " +
      "[p. 2](/papers/passage.pdf#page=2:~:text=" +
      "single%20head%2C%20averaging%20inhibits%20this.%20The%20cost)\n",
  );
});

/**
 * Opening a link with a text directive lands on the passage. The harness
 * sends the viewer the location the extension reads from the link
 * (`parseLocationFragment`, as Open Location and a note's click do), so the
 * link text is the one Copy Link for Notes writes.
 */
const OPENED = {
  textStart: "Attention is all you need. Multi-head",
  textEnd: "from different subspaces. With a",
};
/** A window too short for the passage, which is lines 6 to 8 of the page: it is below the fold. */
const SHORT_WINDOW = { width: 1000, height: 400 };

async function openAt(page: Page, fragment: string) {
  await page.setViewportSize(SHORT_WINDOW);
  const location = parseLocationFragment(fragment);
  await openView(
    page,
    {},
    "slim",
    `&pdf=passage.pdf&goto=${encodeURIComponent(JSON.stringify(location))}`,
  );
}

/** The flashed lines and the scrolling area, in window pixels. */
async function flashedLines(page: Page) {
  return page.evaluate(() => {
    const area = document.querySelector(".viewport")!.getBoundingClientRect();
    return {
      area: { top: area.top, bottom: area.bottom },
      lines: [...document.querySelectorAll(".location-highlight")].map(
        (line) => {
          const { top, bottom } = line.getBoundingClientRect();
          return { top, bottom };
        },
      ),
    };
  });
}

const LINK = formatPdfDeepLink("papers/passage.pdf", {
  page: 1,
  text: OPENED,
});
const SPEC_FORM = LINK.slice(LINK.indexOf("#") + 1);
const OLD_FORM = SPEC_FORM.replace(":~:", "#:~:");

for (const [name, fragment] of [
  ["the spec form", SPEC_FORM],
  ["the form older links have, with a second #", OLD_FORM],
] as const) {
  test(`a link in ${name} opens the PDF with its passage in view, near the top, flashed`, async ({
    page,
  }) => {
    expect(fragment).toContain(":~:text=Attention%20is%20all%20you%20need.");
    await openAt(page, fragment);
    // Three lines, flashed one box each, all inside the window.
    await expect(page.locator(".location-highlight")).toHaveCount(3);
    await expect
      .poll(async () => {
        const { area, lines } = await flashedLines(page);
        return lines.every(
          ({ top, bottom }) => top >= area.top && bottom <= area.bottom,
        );
      })
      .toBe(true);
    const { area, lines } = await flashedLines(page);
    // The first line sits in the upper part, where a box link puts it.
    expect(lines[0]!.top - area.top).toBeLessThan(
      0.4 * (area.bottom - area.top),
    );
    expect(lines[0]!.top).toBeGreaterThanOrEqual(area.top);
    // And the page really did move: the page's own top is above the window.
    const top = await page.evaluate(
      () =>
        document
          .querySelector('.page[data-page-index="0"]')!
          .getBoundingClientRect().top -
        document.querySelector(".viewport")!.getBoundingClientRect().top,
    );
    expect(top).toBeLessThan(-100);
  });
}

test("the same page opened by its number alone leaves the passage below the fold", async ({
  page,
}) => {
  await openAt(page, "page=1");
  const at = await pagePoint(page, 1);
  // Line 6 of the page is lower than the window reaches.
  expect(at(30, 125)[1]).toBeGreaterThan(SHORT_WINDOW.height);
  await expect(page.locator(".location-highlight")).toHaveCount(0);
});

test("a passage that is not on the page opens the page and flashes nothing", async ({
  page,
}) => {
  await openAt(page, "page=1:~:text=words%20that%20are%20not%20there");
  await expect(page.locator(".page img").first()).toBeVisible();
  // Give a late resolution the time it would need, a few frames.
  await page.evaluate(async () => {
    for (let frame = 0; frame < 20; frame++) {
      await new Promise(requestAnimationFrame);
    }
  });
  await expect(page.locator(".location-highlight")).toHaveCount(0);
});
