import { test, expect } from "@playwright/test";
import { open } from "./harness";

test("Properties inline widgets, pending rows, pill keys and shared presentation state", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const original =
    '---\ntitle: Hello\ncount: 3\ndone: false\nlist: [a, b]\ntags: [one]\naliases: [Other]\nrelated: "[[Target]]"\n---\nBody';
  await open(page, original);
  const sheet = page.locator(".metadata-container").first();
  const row = (key: string) => sheet.locator(`[data-property-key="${key}"]`);
  const name = row("title").locator("[data-property-name]");
  const value = row("title").locator("[data-property-input]");
  await name.click();
  await page.keyboard.press("Tab");
  await expect(value).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(row("title")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(row("count")).toBeFocused();
  await page.keyboard.press("Backspace");
  await expect(row("count")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("textbox", { name: "Markdown content" }),
  ).toBeFocused();

  await name.click();
  await page.keyboard.press("Enter");
  await expect(value).toBeFocused();
  await value.fill("a: b # c");
  await page.keyboard.press("Enter");
  await expect(row("title")).toBeFocused();
  await expect
    .poll(() => page.evaluate(() => window.harness.text))
    .toContain('title: "a: b # c"');
  const checkbox = row("done").locator("input[type=checkbox]");
  await checkbox.focus();
  await page.keyboard.press("Space");
  await expect
    .poll(() => page.evaluate(() => window.harness.text))
    .toContain("done: true");

  const pillInput = row("list").locator("[data-property-list-input]");
  await pillInput.fill("c");
  await page.keyboard.press("Enter");
  await expect(pillInput).toBeFocused();
  await expect(row("list").locator("[data-property-chip]")).toHaveCount(3);
  await page.keyboard.press("Backspace");
  await expect(row("list").locator('[data-property-chip="2"]')).toBeFocused();
  await page.keyboard.press("Backspace");
  await expect(row("list").locator("[data-property-chip]")).toHaveCount(2);
  await row("list").locator('[data-property-chip="0"]').focus();
  await page.keyboard.press("Enter");
  const draft = row("list").locator("[data-property-chip-edit]");
  await expect(draft).toBeFocused();
  await draft.fill("edited");
  await page.keyboard.press("Enter");
  await expect
    .poll(() => page.evaluate(() => window.harness.text))
    .toContain("edited");
  const tags = row("tags").locator("[data-property-list-input]");
  await tags.fill("#new");
  await page.keyboard.press("Enter");
  await expect(row("tags").locator(".multi-select-pill-content")).toHaveText([
    "one",
    "new",
  ]);
  await row("tags").locator('[data-property-remove="1"]').click();
  await expect(row("tags").locator("[data-property-chip]")).toHaveCount(1);
  // The sheet redraws before the note reaches the host: wait for the note.
  await expect
    .poll(() => page.evaluate(() => window.harness.text))
    .not.toContain("- new");

  await page.getByRole("textbox", { name: "Markdown content" }).focus();
  const beforePending = await page.evaluate(() => window.harness.text);
  await page.keyboard.press("ControlOrMeta+;");
  const pending = sheet.locator("[data-property-new]");
  await expect(pending.locator("input")).toBeFocused();
  // Host GUI BH-008: suggestions are open on an empty name; Escape must remove
  // the draft row (not only close the list).
  await expect(pending.locator('[role="option"]').first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pending).toHaveCount(0);
  expect(await page.evaluate(() => window.harness.text)).toBe(beforePending);
  await page.getByRole("textbox", { name: "Markdown content" }).focus();
  await page.keyboard.press("ControlOrMeta+;");
  await expect(pending.locator("input")).toBeFocused();
  await page.getByRole("textbox", { name: "Markdown content" }).click();
  await expect(pending).toHaveCount(0);
  expect(await page.evaluate(() => window.harness.text)).toBe(beforePending);
  await page.keyboard.press("ControlOrMeta+;");
  await expect(pending.locator("input")).toBeFocused();
  await pending.locator("input").fill("title");
  await page.keyboard.press("Enter");
  await expect(pending.locator("input")).toBeFocused();
  expect(await page.evaluate(() => window.harness.text)).toBe(beforePending);
  await pending.locator("input").fill("st");
  await expect(pending.locator('[role="option"]')).toHaveText([
    "status",
    "list",
  ]);
  await page.keyboard.press("Enter");
  await expect(row("status").locator("[data-property-input]")).toBeFocused();
  await expect
    .poll(() => page.evaluate(() => window.harness.text))
    .toContain("\nstatus:\n");

  const beforeType = await page.evaluate(() => window.harness.text);
  await row("count").locator("[data-property-type]").first().click();
  await page
    .getByRole("menuitem", { name: "Property type", exact: true })
    .hover();
  await page.getByRole("menuitemradio", { name: "Text", exact: true }).click();
  await expect(
    row("count").locator(".metadata-property-warning-icon"),
  ).toHaveAttribute("title", "Type mismatch, expected Text");
  expect(await page.evaluate(() => window.harness.text)).toBe(beforeType);
  await row("aliases").locator(".metadata-property-icon").click();
  await page
    .getByRole("menuitem", { name: "Property type", exact: true })
    .hover();
  await expect(
    page.getByRole("menuitemradio", { name: "Text", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await sheet.locator("[data-properties-heading]").click();
  await expect(sheet).toHaveClass(/is-collapsed/);
  await page.evaluate(async () => {
    await window.harness.open();
  });
  await expect(page.locator(".metadata-container").nth(1)).toHaveClass(
    /is-collapsed/,
  );
});

test("cssclasses frontmatter applies classes onto editor DOM and custom callouts honor CSS custom properties", async ({
  page,
}) => {
  const doc = [
    "---",
    "cssclasses:",
    "  - custom-showcase-page",
    "  - wide-card-note",
    "---",
    "",
    "> [!custom-question-type] Custom Callout Title",
    "> Styled via custom CSS callout rules.",
  ].join("\n");
  await open(page, doc);
  await page.evaluate(() => {
    window.harness.setSnippets([
      `.cm-editor.custom-showcase-page .callout[data-callout="custom-question-type"] {
        --callout-color: 0, 184, 212;
        --callout-icon: lucide-alert-circle;
      }`,
    ]);
  });
  const editor = page.locator(".cm-editor").first();
  await expect(editor).toHaveClass(/custom-showcase-page/);
  await expect(editor).toHaveClass(/wide-card-note/);
  await expect(editor).toHaveAttribute(
    "data-cssclasses",
    "custom-showcase-page wide-card-note",
  );
  const callout = page.locator(`.callout[data-callout="custom-question-type"]`);
  await expect(callout).toBeVisible();
  await expect(callout.locator(".callout-icon")).toHaveAttribute(
    "data-lucide",
    "alert-circle",
  );
});

test("sources is a property like any other: its wikilinks are links, a list of maps is JSON", async ({
  page,
}) => {
  const doc = [
    "---",
    "title: Sources Note",
    "sources:",
    '  - "[[notes/Attention Is All You Need|Attention Is All You Need]]"',
    '  - "[[notes/The-Illustrated-Transformer|The Illustrated Transformer]]"',
    "generated:",
    "  - id: src-1",
    "    resource: https://example.com/a",
    "---",
    "",
    "# Body",
  ].join("\n");
  await open(page, doc);
  const sourcesRow = page.locator('[data-property-row="sources"]');
  await expect(sourcesRow.locator(".metadata-property-value")).toHaveAttribute(
    "data-property-type",
    "multitext",
  );
  const links = sourcesRow.locator("a.internal-link");
  await expect(links).toHaveText([
    "Attention Is All You Need",
    "The Illustrated Transformer",
  ]);
  await expect(links.first()).toHaveAttribute(
    "data-href",
    "notes/Attention Is All You Need",
  );
  // A list of maps is JSON, under sources as under any key.
  await expect(
    page.locator('[data-property-row="generated"] .mod-unknown'),
  ).toContainText('"resource": "https://example.com/a"');
});

test("nested Properties JSON is readable through the final source", async ({
  page,
}) => {
  await open(
    page,
    `---
sources:
  - id: rfc9293
    title: "RFC 9293: Transmission Control Protocol (TCP)"
    resource: https://www.rfc-editor.org/rfc/rfc9293
    author: IETF
  - id: kernel-docs
    title: Linux kernel networking documentation
    resource: https://docs.kernel.org/networking/index.html
    author: Linux kernel contributors
---
Body`,
  );
  const json = page.locator('[data-property-row="sources"] .mod-unknown');
  expect(await json.textContent()).toContain(`  {
    "id": "kernel-docs",
    "title": "Linux kernel networking documentation",
    "resource": "https://docs.kernel.org/networking/index.html",
    "author": "Linux kernel contributors"
  }`);
  // Long lines wrap; lines past the height limit scroll into view.
  expect(
    await json.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
      const text = document.createRange();
      text.selectNodeContents(element);
      const box = element.getBoundingClientRect();
      return {
        wraps: element.scrollWidth <= element.clientWidth,
        height: box.height,
        showsEnd: text.getBoundingClientRect().bottom <= box.bottom,
      };
    }),
  ).toEqual({ wraps: true, height: 140, showsEnd: true });
});

test("tag and list pill labels have room for descenders", async ({ page }) => {
  await open(page, "---\ntags: [gypqj]\nlist: [gypqj]\n---\nBody");
  const labels = page.locator("[data-property-row] .multi-select-pill-content");
  await expect(labels).toHaveCount(2);
  for (const label of await labels.all()) {
    const fits = await label.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const text = range.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      return text.top >= box.top && text.bottom <= box.bottom;
    });
    expect(fits).toBe(true);
  }
});

const jsonNote =
  "---\nsources:\n  - id: first\n  - id: second\nkeep: yes # comment\n---\nBody";

test("editing sources as JSON commits block YAML", async ({ page }) => {
  await open(page, jsonNote);
  const row = page.locator('[data-property-row="sources"]');
  const display = row.locator(".mod-unknown");
  const text = JSON.stringify([{ id: "first" }, { id: "second" }], null, 2);
  await expect(display).toHaveText(text);
  await expect(row.locator("textarea")).toHaveCount(0);
  await display.click();
  const field = row.locator('textarea[data-property-kind="json"]');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(text);
  await expect(field).toHaveAttribute("rows", "8");
  await field.fill(text.replace("second", "changed"));
  await field.press("Control+Enter");
  await expect
    .poll(() => page.evaluate(() => window.harness.text))
    .toBe(jsonNote.replace("second", "changed"));
  await expect(display).toContainText("changed");
});

test("invalid JSON stays visible with a reason until Escape", async ({
  page,
}) => {
  await open(page, jsonNote);
  const row = page.locator('[data-property-row="sources"]');
  const display = row.locator(".mod-unknown");
  await display.focus();
  const field = row.locator("textarea");
  await expect(field).toBeFocused();
  await field.fill("[{id: bad}]");
  await field.press("Control+Enter");
  await expect(field).toHaveJSProperty(
    "validationMessage",
    "Enter valid JSON for this property.",
  );
  await expect(field).toHaveValue("[{id: bad}]");
  await expect(field).toBeVisible();
  expect(await page.evaluate(() => window.harness.text)).toBe(jsonNote);
  await field.press("Escape");
  await expect(display).toBeVisible();
  expect(await page.evaluate(() => window.harness.text)).toBe(jsonNote);
});
