/**
 * Copy Link for Agents on text selected in a rendered Mermaid diagram links the
 * label's source in the fence, not the caret CodeMirror kept elsewhere.
 *
 * Fixtures are generic. Do not use real user diagrams.
 */
import { expect, test, type Page } from "@playwright/test";
import { open } from "./harness";

const NOTE = `# Diagram

Before the diagram.

\`\`\`mermaid
flowchart LR
  intake[Intake request] --> review[Review the draft]
\`\`\`

After the diagram.
`;

/** Select the rendered node whose text is `text` (whitespace ignored), through
 * the node whose text is `through` when given, or from the first node to the
 * last with `text` undefined. */
async function select(
  page: Page,
  text?: string,
  through?: string,
): Promise<string> {
  let selected = "";
  await expect
    .poll(
      async () => {
        selected = await page.evaluate(
          ({ text, through }) => {
            const nodes = [
              ...document.querySelectorAll(".cm-content svg .node"),
            ];
            const squash = (value: string | null | undefined) =>
              (value ?? "").replace(/\s+/gu, "");
            const named = (name: string) =>
              nodes.find((item) => squash(item.textContent) === squash(name));
            const node = text === undefined ? nodes[0] : named(text);
            const last =
              text === undefined ? nodes.at(-1) : named(through ?? text);
            if (!node || !last) {
              return "";
            }
            const selection = document.getSelection()!;
            selection.setBaseAndExtent(node, 0, last, last.childNodes.length);
            return selection.toString();
          },
          { text, through },
        );
        return selected.length > 0;
      },
      { timeout: 15000 },
    )
    .toBe(true);
  return selected;
}

test("Copy link captures a Mermaid label's source", async ({ page }) => {
  await open(page, NOTE);
  const selected = await select(page, "Review the draft");
  // The label wraps: its lines are separate <text> runs with no space between.
  expect(selected.replace(/\s+/gu, "")).toBe("Reviewthedraft");
  const range = await page.evaluate(() => window.harness.capture());
  const from = NOTE.indexOf("Review the draft");
  expect(range).toMatchObject({
    from,
    to: from + "Review the draft".length,
    text: "Review the draft",
  });
});

test("a selection across two nodes captures the diagram's source", async ({
  page,
}) => {
  await open(page, NOTE);
  await select(page);
  const range = await page.evaluate(() => window.harness.capture());
  const code =
    "flowchart LR\n  intake[Intake request] --> review[Review the draft]";
  const from = NOTE.indexOf(code);
  expect(range).toMatchObject({ from, to: from + code.length, text: code });
});

test("a label written twice in the fence captures the diagram's source", async ({
  page,
}) => {
  const code = "flowchart LR\n  a[Draft] --> b[Draft]";
  const note = `Before.\n\n\`\`\`mermaid\n${code}\n\`\`\`\n\nafter\n`;
  await open(page, note);
  await select(page, "Draft");
  const range = await page.evaluate(() => window.harness.capture());
  const from = note.indexOf(code);
  expect(range).toMatchObject({ from, to: from + code.length, text: code });
});

test("Copy link still captures a label after the typographic selection is cleared", async ({
  page,
}) => {
  await open(page, NOTE);
  await select(page, "Review the draft");
  await page.evaluate(() => document.getSelection()?.removeAllRanges());
  const range = await page.evaluate(() => window.harness.capture());
  const from = NOTE.indexOf("Review the draft");
  expect(range).toMatchObject({
    from,
    to: from + "Review the draft".length,
    text: "Review the draft",
  });
});

test("a later label replaces a stale remembered passage after the selection is cleared", async ({
  page,
}) => {
  await open(page, NOTE);
  await select(page, "Intake request");
  await select(page, "Review the draft");
  await page.evaluate(() => document.getSelection()?.removeAllRanges());
  const range = await page.evaluate(() => window.harness.capture());
  const from = NOTE.indexOf("Review the draft");
  expect(range).toMatchObject({
    from,
    to: from + "Review the draft".length,
    text: "Review the draft",
  });
});

test("a typographic selection in the surrounding text is captured, not a prior mermaid label", async ({
  page,
}) => {
  await open(page, NOTE);
  await select(page, "Review the draft");
  await page.evaluate(() => {
    const from = window.harness.text.indexOf("Before the diagram.");
    return window.harness.reveal(from, from + "Before the diagram.".length);
  });
  const range = await page.evaluate(() => window.harness.capture());
  const from = NOTE.indexOf("Before the diagram.");
  expect(range).toMatchObject({
    from,
    to: from + "Before the diagram.".length,
    text: "Before the diagram.",
  });
});

test("a click elsewhere in the note lets a selected label go", async ({
  page,
}) => {
  await open(page, NOTE);
  await select(page, "Review the draft");
  await page.getByText("After the diagram.").click();
  // The restore of a kept selection runs in a microtask after the click's
  // update: a frame later it would have run.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(resolve)),
  );
  const state = await page.evaluate(async () => ({
    selected: document.getSelection()?.toString(),
    range: await window.harness.capture(),
  }));
  expect(state.selected).toBe("");
  expect(state.range.text).toBe("");
});

for (const vim of [false, true]) {
  test(`a caret moved by the keyboard lets a selected label go${vim ? " (Vim)" : ""}`, async ({
    page,
  }) => {
    await open(page, NOTE, "obsidian", {
      features: { vim: { enabled: vim, config: {} } },
    });
    const after = NOTE.indexOf("After the diagram.") + "After".length;
    await page.evaluate((at) => window.harness.reveal(at), after);
    await select(page, "Review the draft");
    // The caret still sits in the last line: move it within that line.
    await page.keyboard.press(vim ? "h" : "ArrowLeft");
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(resolve)),
    );
    const state = await page.evaluate(async () => ({
      selected: document.getSelection()?.toString(),
      range: await window.harness.capture(),
    }));
    expect(state.selected).toBe("");
    expect(state.range.text).toBe("");
  });
}

test("a selection across mindmap nodes captures the diagram's source", async ({
  page,
}) => {
  // A mindmap writes one node per line, so the text of two neighbours is
  // adjacent in the source: matching the text alone would link only a slice.
  const code = "mindmap\n  root((Plan))\n    Intake\n    Review\n    Publish";
  const note = `Before.\n\n\`\`\`mermaid\n${code}\n\`\`\`\n\nafter\n`;
  await open(page, note);
  await select(page, "Intake", "Review");
  const range = await page.evaluate(() => window.harness.capture());
  const from = note.indexOf(code);
  expect(range).toMatchObject({ from, to: from + code.length, text: code });
});

test("one mindmap node still captures just its own line", async ({ page }) => {
  const code = "mindmap\n  root((Plan))\n    Intake\n    Review\n    Publish";
  const note = `Before.\n\n\`\`\`mermaid\n${code}\n\`\`\`\n\nafter\n`;
  await open(page, note);
  await select(page, "Review");
  const range = await page.evaluate(() => window.harness.capture());
  const from = note.indexOf("Review");
  expect(range).toMatchObject({
    from,
    to: from + "Review".length,
    text: "Review",
  });
});
