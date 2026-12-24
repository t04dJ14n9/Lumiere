import { expect, test } from "@playwright/test";
import { open, sendAction } from "./viewer-support";

test("the viewer has no toolbar of its own; the setting applies live and a reload keeps it", async ({
  page,
}) => {
  await open(page);
  await expect(page.getByRole("toolbar", { name: "PDF toolbar" })).toHaveCount(
    0,
  );
  // The pages take the whole height.
  const viewport = (await page.locator(".viewport").boundingBox())!;
  expect(viewport.y).toBe(0);
  expect(viewport.height).toBe(page.viewportSize()!.height);
  // Find still opens in the viewer.
  await sendAction(page, { action: "find" });
  await expect(
    page.getByRole("searchbox", { name: "Find in PDF" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");

  const setToolbar = (mode: string) =>
    page.evaluate(
      (mode) =>
        (
          window as unknown as { hostSend: (message: unknown) => void }
        ).hostSend({ type: "toolbar", toolbar: { mode } }),
      mode,
    );
  await setToolbar("none");
  await expect(page.locator(".viewer")).toHaveClass(/toolbar-none/);
  // An unknown mode is the default one.
  await setToolbar("sideways");
  await expect(page.locator(".viewer")).toHaveClass(/toolbar-chrome/);

  // A reloaded file keeps the latest setting.
  await setToolbar("none");
  await page.evaluate(async () => {
    document.querySelector(".viewer")!.classList.add("before-reload");
    const data = await (await fetch("/fixtures/outline.pdf")).arrayBuffer();
    (window as unknown as { hostSend: (message: unknown) => void }).hostSend({
      type: "load",
      sha256: "0".repeat(64),
      settings: {},
      data,
    });
  });
  await expect(
    page.locator('.viewer:not(.before-reload) .page[data-page-index="0"] img'),
  ).toBeVisible();
  await expect(page.locator(".viewer:not(.before-reload)")).toHaveClass(
    /toolbar-none/,
  );
});

test("the search bar's icons are the codicon font, loaded from the extension", async ({
  page,
}) => {
  await open(page);
  await sendAction(page, { action: "find" });
  // `load` resolves with the faces it loaded: none if the font were missing.
  await expect
    .poll(() =>
      page.evaluate(async () =>
        (await document.fonts.load("16px codicon")).map((face) => face.status),
      ),
    )
    .toEqual(["loaded"]);
  // Each icon is drawn: a glyph of the icon font, not an empty box.
  const icon = page
    .getByRole("button", { name: "Close search" })
    .locator(".codicon");
  const box = (await icon.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(14);
  expect(
    await icon.evaluate(
      (element) => getComputedStyle(element, "::before").content,
    ),
  ).not.toBe("none");
});
