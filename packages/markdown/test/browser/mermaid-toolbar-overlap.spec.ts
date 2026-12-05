/**
 * Inspect, Copy and Edit are pinned to the visible top-right of a rendered
 * diagram. They sit in a row above it and never cover Mermaid node text
 * or hit targets, at any horizontal scroll position.
 *
 * Fixtures are generic (Start → Intake → …). Do not use real user diagrams.
 */
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { open, settleBlocks } from "./harness";

const WIDE_FLOW = `flowchart LR
  start([Start]) --> intake[Intake request]
  intake --> review[Review the draft]
  review --> approve[Approve the change]
  approve --> publish[Publish the note]
  publish --> archive[Archive the source]
  archive --> notify[Notify the readers]
  notify --> done([Done])`;

const NORMAL_FLOW = `flowchart LR
  start([Start]) --> done([Done])`;

const SECOND_WIDE = `flowchart LR
  alpha([Alpha]) --> bravo[Bravo step]
  bravo --> charlie[Charlie step]
  charlie --> delta[Delta step]
  delta --> echo[Echo step]
  echo --> foxtrot[Foxtrot step]
  foxtrot --> golf[Golf step]
  golf --> hotel([Hotel])`;

const NOTE = `# Diagram toolbar

A short diagram:

\`\`\`mermaid
${NORMAL_FLOW}
\`\`\`

A wide pipeline:

\`\`\`mermaid
${WIDE_FLOW}
\`\`\`

A second wide pipeline, consecutively:

\`\`\`mermaid
${SECOND_WIDE}
\`\`\`
`;

const SHOT_DIR = process.env.DIAGRAM_TOOLBAR_SHOTS;

const SHOT_LABEL = process.env.DIAGRAM_TOOLBAR_SHOT_LABEL ?? "current";

interface ButtonBox {
  name: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

interface OverlapHit {
  button: string;
  node: string;
}

interface ChromeFit {
  ready: boolean;
  inspectInsidePre: boolean;
  buttonCount: number;
  buttons: ButtonBox[];
  nodeCount: number;
  overlaps: OverlapHit[];
  preClientWidth: number;
  preScrollWidth: number;
  preTop: number;
  preRight: number;
  shellRight: number;
  rowBottom: number;
  scrollerClientWidth: number;
  scrollerScrollWidth: number;
  scrollLeft: number;
}

const SCROLLS = [0, 0.25, 0.5, 0.75, 1] as const;

function mermaidNote(source: string): string {
  return `\`\`\`mermaid\n${source}\n\`\`\`\n\nafter\n`;
}

async function reveal(page: Page, needle: string) {
  await page.evaluate((needle) => {
    window.harness.reveal(window.harness.text.indexOf(needle));
  }, needle);
}

async function waitForDiagram(page: Page, needle: string) {
  await expect
    .poll(async () => (await chromeAt(page, needle)).ready, { timeout: 15000 })
    .toBe(true);
}

async function chromeAt(
  page: Page,
  needle: string,
  scrollFraction?: number,
): Promise<ChromeFit> {
  return page.evaluate(
    ({ needle, scrollFraction }) => {
      const empty = (): ChromeFit => ({
        ready: false,
        inspectInsidePre: false,
        buttonCount: 0,
        buttons: [],
        nodeCount: 0,
        overlaps: [],
        preClientWidth: 0,
        preScrollWidth: 0,
        preTop: 0,
        preRight: 0,
        shellRight: 0,
        rowBottom: 0,
        scrollerClientWidth: 0,
        scrollerScrollWidth: 0,
        scrollLeft: 0,
      });
      const pre = [
        ...document.querySelectorAll('pre[data-fence="mermaid"]'),
      ].find((item) =>
        decodeURIComponent(item.getAttribute("data-source") || "").includes(
          needle,
        ),
      );
      const svg = pre?.querySelector("svg");
      const scroller = document.querySelector(".cm-scroller");
      const shell = pre?.closest(".hybrid-block");
      if (!pre || !svg || !scroller || !shell || !svg.querySelector(".node")) {
        return empty();
      }
      if (scrollFraction !== undefined) {
        const max = Math.max(0, pre.scrollWidth - pre.clientWidth);
        pre.scrollLeft = max * scrollFraction;
      }
      const buttons = [
        ...shell.querySelectorAll<HTMLElement>(
          ".inspect-diagram, .copy-code, .edit-block, .code-language",
        ),
      ].map((button) => {
        const box = button.getBoundingClientRect();
        return {
          name:
            button.getAttribute("aria-label") ||
            button.textContent?.trim() ||
            button.className,
          left: box.left,
          right: box.right,
          top: box.top,
          bottom: box.bottom,
          width: box.width,
          height: box.height,
        };
      });
      const hostBox = pre.getBoundingClientRect();
      const slop = 0.5;
      // Only the part still inside the scrollport can be seen or clicked;
      // overflowed layout boxes extend past the scrollport.
      const nodes = [...svg.querySelectorAll(".node")].flatMap((node) => {
        const box = node.getBoundingClientRect();
        const left = Math.max(box.left, hostBox.left);
        const right = Math.min(box.right, hostBox.right);
        const top = Math.max(box.top, hostBox.top);
        const bottom = Math.min(box.bottom, hostBox.bottom);
        if (right - left <= slop || bottom - top <= slop) {
          return [];
        }
        return [
          {
            label: (node.textContent || "").replace(/\s+/g, " ").trim(),
            left,
            right,
            top,
            bottom,
          },
        ];
      });
      const overlaps: OverlapHit[] = [];
      for (const button of buttons) {
        if (button.width < 1 || button.height < 1) {
          continue;
        }
        for (const node of nodes) {
          if (
            button.right > node.left + slop &&
            button.left < node.right - slop &&
            button.bottom > node.top + slop &&
            button.top < node.bottom - slop
          ) {
            overlaps.push({ button: button.name, node: node.label });
          }
        }
      }
      const inspect = shell.querySelector(".inspect-diagram");
      let rowBottom = 0;
      for (const button of buttons) {
        if (button.width >= 1 && button.height >= 1) {
          rowBottom = Math.max(rowBottom, button.bottom);
        }
      }
      return {
        ready: true,
        inspectInsidePre: Boolean(inspect && pre.contains(inspect)),
        buttonCount: buttons.length,
        buttons,
        nodeCount: nodes.length,
        overlaps,
        preClientWidth: pre.clientWidth,
        preScrollWidth: pre.scrollWidth,
        preTop: hostBox.top,
        preRight: hostBox.right,
        shellRight: shell.getBoundingClientRect().right,
        rowBottom,
        scrollerClientWidth: scroller.clientWidth,
        scrollerScrollWidth: scroller.scrollWidth,
        scrollLeft: pre.scrollLeft,
      };
    },
    { needle, scrollFraction },
  );
}

async function assertNoOverlap(
  page: Page,
  needle: string,
  overflowing: boolean,
) {
  for (const fraction of SCROLLS) {
    const fit = await chromeAt(page, needle, fraction);
    expect(fit.ready, needle).toBe(true);
    expect(fit.buttonCount, JSON.stringify(fit)).toBeGreaterThanOrEqual(3);
    expect(fit.nodeCount, JSON.stringify(fit)).toBeGreaterThan(0);
    expect(
      fit.overlaps,
      `overlap at scroll ${fraction} of ${needle}: ${JSON.stringify(fit.overlaps)}`,
    ).toEqual([]);
    expect(fit.inspectInsidePre, "inspect stays outside the scrollport").toBe(
      false,
    );
    expect(fit.scrollerScrollWidth).toBeLessThan(fit.scrollerClientWidth + 48);
    if (overflowing) {
      expect(fit.preScrollWidth).toBeGreaterThan(fit.preClientWidth + 80);
    }
    // The buttons sit in a row above the scrollport, so content cannot slide
    // under them at any scroll position, and the diagram keeps the full
    // width: nothing insets it from the right.
    expect(fit.preTop).toBeGreaterThanOrEqual(fit.rowBottom - 1);
    expect(fit.preRight).toBeGreaterThanOrEqual(fit.shellRight - 1);
  }
}

async function shoot(page: Page, name: string) {
  if (!SHOT_DIR) {
    return;
  }
  mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({
    path: join(SHOT_DIR, `${SHOT_LABEL}-${name}.png`),
    fullPage: false,
  });
}

async function showChrome(page: Page) {
  await page.addStyleTag({
    content: `.hybrid-block .inspect-diagram, .hybrid-block .copy-code, .hybrid-block .edit-block { opacity: 1 !important; }`,
  });
}

test("wide mermaid chrome never covers nodes at any horizontal scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await open(page, mermaidNote(WIDE_FLOW));
  await reveal(page, "after");
  await waitForDiagram(page, "Intake request");
  await showChrome(page);
  await chromeAt(page, "Intake request", 0);
  await shoot(page, "wide-1100-start");
  await chromeAt(page, "Intake request", 1);
  await shoot(page, "wide-1100-scrolled-end");
  await assertNoOverlap(page, "Intake request", true);
});

test("narrow viewports still keep the chrome row clear of the nodes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 480, height: 720 });
  await open(page, mermaidNote(WIDE_FLOW));
  await reveal(page, "after");
  await waitForDiagram(page, "Intake request");
  await showChrome(page);
  await chromeAt(page, "Intake request", 1);
  await shoot(page, "wide-480-scrolled-end");
  await assertNoOverlap(page, "Intake request", true);
});

test("all seven actions fit a narrow diagram at a large note font", async ({
  page,
}) => {
  await page.setViewportSize({ width: 350, height: 720 });
  await open(page, mermaidNote(WIDE_FLOW));
  await page.evaluate(() => window.harness.configureEditor({ fontSize: 24 }));
  await reveal(page, "after");
  await waitForDiagram(page, "Intake request");
  const shell = page.locator(".hybrid-block.hybrid-diagram");
  await expect(shell).toHaveCSS("font-size", "24px");
  await settleBlocks(page);
  const fence = shell.locator("pre");
  const drawingTop = () =>
    shell.evaluate(
      (el) =>
        el.querySelector("pre")!.getBoundingClientRect().top -
        el.getBoundingClientRect().top,
    );
  const before = await drawingTop();
  await fence.locator("svg").hover({ position: { x: 10, y: 10 } });
  const actions = shell.locator(
    ".mw-zoom button, .inspect-diagram, .copy-code, .edit-block",
  );
  await expect(actions).toHaveCount(7);
  expect(await drawingTop()).toBe(before);
  const unreachable = await actions.evaluateAll((buttons) => {
    const diagram = buttons[0]!.closest(".hybrid-diagram")!;
    const bounds = diagram.getBoundingClientRect();
    const svgTop = diagram.querySelector("pre")!.getBoundingClientRect().top;
    return buttons
      .filter((button) => {
        const box = button.getBoundingClientRect();
        const hit = document.elementFromPoint(
          box.left + box.width / 2,
          box.top + box.height / 2,
        );
        return (
          box.left < Math.max(bounds.left, 0) - 0.5 ||
          box.right > Math.min(bounds.right, window.innerWidth) + 0.5 ||
          box.bottom > svgTop + 0.5 ||
          !button.contains(hit)
        );
      })
      .map((button) => button.getAttribute("aria-label"));
  });
  expect(unreachable).toEqual([]);
});

test("a short mermaid diagram keeps its buttons off the nodes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await open(page, mermaidNote(NORMAL_FLOW));
  await reveal(page, "after");
  await waitForDiagram(page, "Start");
  await showChrome(page);
  await shoot(page, "normal-1100");
  await assertNoOverlap(page, "Start", false);
});

test("consecutive diagrams each keep a clear chrome row", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await open(page, NOTE);
  await reveal(page, "A wide pipeline");
  await waitForDiagram(page, "Intake request");
  await waitForDiagram(page, "Bravo step");
  await showChrome(page);
  await assertNoOverlap(page, "Start", false);
  await assertNoOverlap(page, "Intake request", true);
  await chromeAt(page, "Bravo step", 1);
  await shoot(page, "consecutive-second-scrolled-end");
  await assertNoOverlap(page, "Bravo step", true);
});

test("diagram actions stay keyboard-reachable without covering nodes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await open(page, mermaidNote(WIDE_FLOW));
  await reveal(page, "after");
  await waitForDiagram(page, "Intake request");
  await chromeAt(page, "Intake request", 1);
  const labels = [
    "Inspect diagram",
    "Copy code",
    "Edit diagram source",
  ] as const;
  for (const name of labels) {
    const button = page.getByRole("button", { name });
    await expect(button).toBeAttached();
    await button.focus();
    await expect(button).toBeFocused();
  }
  await assertNoOverlap(page, "Intake request", true);
});

test("the diagram buttons are one even row and the language takes the corner", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await open(page, mermaidNote(WIDE_FLOW));
  await reveal(page, "after");
  await waitForDiagram(page, "Intake request");
  const shell = page.locator(".hybrid-block.hybrid-diagram").first();
  const box = (selector: string) =>
    shell.locator(selector).evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        height: rect.height,
        width: rect.width,
      };
    });
  const edge = await shell.evaluate(
    (element) => element.getBoundingClientRect().right,
  );
  const label = shell.locator(".code-language");
  await expect(label).toHaveText(/mermaid/i);
  await expect(label).toHaveCSS("opacity", "1");
  const corner = await box(".code-language");
  expect(edge - corner.right).toBeLessThanOrEqual(10);

  await shell.hover();
  await expect(label).toHaveCSS("opacity", "0");
  const [inspect, copy, edit] = await Promise.all([
    box(".inspect-diagram"),
    box(".copy-code"),
    box(".edit-block"),
  ]);
  expect(edge - edit.right).toBeLessThanOrEqual(10);
  for (const button of [copy, edit]) {
    expect(Math.abs(button.width - inspect.width)).toBeLessThan(0.5);
    expect(Math.abs(button.height - inspect.height)).toBeLessThan(0.5);
    expect(Math.abs(button.top - inspect.top)).toBeLessThan(0.5);
  }
  const firstGap = copy.left - inspect.right;
  const secondGap = edit.left - copy.right;
  expect(firstGap).toBeGreaterThan(2);
  expect(Math.abs(firstGap - secondGap)).toBeLessThan(0.5);
  await shoot(page, "row-hovered");
});
