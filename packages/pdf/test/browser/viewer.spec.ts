import { expect, test } from "@playwright/test";
import { lastView, messages, open, sendAction } from "./viewer-support";

test("opens the PDF, shows the page count and reports the nested outline", async ({
  page,
}) => {
  await open(page);
  await expect
    .poll(() => lastView(page))
    .toMatchObject({ page: 1, pageCount: 12 });
  await expect
    .poll(
      async () =>
        (await messages(page)).find((message) => message.type === "outline")
          ?.items,
    )
    .toEqual([
      {
        title: "Part One",
        page: 1,
        top: 0,
        children: [
          { title: "Section 1.1", page: 2, top: 0, children: [] },
          { title: "Section 1.2", page: 3, top: 0, children: [] },
        ],
      },
      {
        title: "Part Two",
        page: 6,
        top: 0,
        children: [{ title: "Section 2.1", page: 9, top: 130, children: [] }],
      },
    ]);
});

test("VS Code's default webview styles neither shift the viewer nor outline clicked links", async ({
  page,
}) => {
  await open(page);
  const width = page.viewportSize()!.width;
  const viewer = (await page.locator(".viewer").boundingBox())!;
  expect([viewer.x, viewer.width]).toEqual([0, width]);

  await sendAction(page, { action: "goToPage", page: 2 });
  const link = page.getByRole("link", {
    name: "Open https://example.com/paper",
  });
  await link.click();
  await expect(link).toBeFocused();
  expect(
    await link.evaluate((element) => getComputedStyle(element).outlineStyle),
  ).toBe("none");
});
