import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { servePage } from "./page-server";
import type {} from "./fake-host";
import type { PropertyTypes } from "../../src/markdown/properties/types";
export async function open(
  page: Page,
  source: string,
  preset: "minimal" | "obsidian" = "obsidian",
  {
    trusted = false,
    features = {},
    notes = {},
    gitBaseline,
    vimStatusBar = false,
    propertyTypes = {},
    propertiesCollapsed = false,
  }: {
    vimStatusBar?: boolean;
    gitBaseline?: string;
    /** The vault's property types, as the host answers them. */
    propertyTypes?: PropertyTypes;
    /** The note's Properties are stored collapsed. */
    propertiesCollapsed?: boolean;
    trusted?: boolean;
    features?: Record<
      string,
      { enabled: boolean; config: Record<string, unknown> }
    >;
    notes?: Record<string, string>;
  } = {},
) {
  await servePage(
    page,
    '<!doctype html><html><head><link rel="stylesheet" href="/dist/webview/editor.css"></head><body><main id="app" data-pdfium-wasm="/dist/webview/embedpdf.wasm"></main><script src="/artifacts/fake-host.js"></script></body></html>',
  );
  await page.evaluate(
    async ({
      source,
      preset,
      trusted,
      features,
      notes,
      gitBaseline,
      vimStatusBar,
      propertyTypes,
      propertiesCollapsed,
    }) => {
      window.harness = new window.BrowserHost(source);
      window.harness.propertyTypes = propertyTypes;
      window.harness.propertiesCollapsed = propertiesCollapsed;
      window.harness.trusted = trusted;
      window.harness.features = features;
      window.harness.notes = notes;
      window.harness.gitBaseline = gitBaseline;
      window.harness.vimStatusBar = vimStatusBar;
      await window.harness.open(preset);
    },
    {
      source,
      preset,
      trusted,
      features,
      notes,
      gitBaseline,
      vimStatusBar,
      propertyTypes,
      propertiesCollapsed,
    },
  );
  await expect(
    page.getByRole("textbox", { name: "Markdown content" }),
  ).toBeVisible();
}

/**
 * Wait until every rendered block has let go of the height it reserved and
 * CodeMirror's height map holds the height it painted at. Until then a block
 * is as tall as its estimate, so what a spec measures, or clicks below it, is
 * not where the block will end up. Nothing redraws the blocks to hurry this
 * along: it is the editor's own measure, one frame after the block renders.
 */
export async function settleBlocks(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const fiber = [...window.harness.views[0]!.plugins].find(
            (plugin) => plugin.definition.name === "livePreview",
          );
          const view = fiber!.context!.editor.view;
          const shells =
            view.contentDOM.querySelectorAll<HTMLElement>(".hybrid-block");
          return [...shells].every(
            (shell) =>
              !shell.style.minHeight &&
              Math.abs(
                view.lineBlockAt(view.posAtDOM(shell)).height -
                  shell.getBoundingClientRect().height,
              ) < 1,
          );
        }),
      {
        message: "rendered blocks keep their reserved height in the height map",
      },
    )
    .toBe(true);
}
