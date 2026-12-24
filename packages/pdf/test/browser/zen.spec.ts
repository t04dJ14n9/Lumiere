import { expect, test, type Page } from "@playwright/test";
import { messages, open } from "./viewer-support";

const hostSend = (page: Page, message: unknown) =>
  page.evaluate(
    (message) =>
      (window as unknown as { hostSend: (message: unknown) => void }).hostSend(
        message,
      ),
    message,
  );

for (const mode of ["chrome", "none"] as const) {
  test(`${mode} toolbar: zen keeps the mode and restores after`, async ({
    page,
  }) => {
    await open(page, `?toolbar=${mode}`);
    await expect(page.locator(".viewer")).toHaveClass(
      new RegExp(`toolbar-${mode}`),
    );
    await hostSend(page, { type: "zen", on: true });
    await expect(page.locator(".viewer")).toHaveClass(
      new RegExp(`toolbar-${mode}`),
    );
    // Never a setting: the host's toolbar mode is untouched, and a reload keeps zen.
    await hostSend(page, { type: "toolbar", toolbar: { mode } });
    await expect(page.locator(".viewer")).toHaveClass(
      new RegExp(`toolbar-${mode}`),
    );
    await hostSend(page, { type: "zen", on: false });
    await expect(page.locator(".viewer")).toHaveClass(
      new RegExp(`toolbar-${mode}`),
    );
  });
}

test("a toolbar mode changed during zen applies", async ({ page }) => {
  await open(page);
  await hostSend(page, { type: "zen", on: true });
  await expect(page.locator(".viewer")).toHaveClass(/toolbar-chrome/);
  await hostSend(page, { type: "toolbar", toolbar: { mode: "none" } });
  await expect(page.locator(".viewer")).toHaveClass(/toolbar-none/);
});

test("the viewer tells the extension when full-screen zen ends without it", async ({
  page,
}) => {
  await open(page, "?toolbar=chrome");
  // The window is the size of the screen while zen is on, then smaller.
  await page.evaluate(() => {
    Object.defineProperty(window, "outerWidth", {
      value: screen.width,
      configurable: true,
    });
    Object.defineProperty(window, "outerHeight", {
      value: screen.height,
      configurable: true,
    });
  });
  await hostSend(page, { type: "zen", on: true });
  await expect(page.locator(".viewer")).toHaveClass(/toolbar-chrome/);
  expect(
    (await messages(page)).filter((message) => message.type === "zen"),
  ).toEqual([]);
  await page.evaluate(() => {
    Object.defineProperty(window, "outerWidth", {
      value: screen.width - 300,
      configurable: true,
    });
    window.dispatchEvent(new Event("resize"));
  });
  await expect(page.locator(".viewer")).toHaveClass(/toolbar-chrome/);
  expect(
    (await messages(page)).filter((message) => message.type === "zen"),
  ).toEqual([{ type: "zen", exit: false }]);
});
