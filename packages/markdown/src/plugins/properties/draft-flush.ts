import type { Context } from "@workshop/core";
import type {} from "../document/api";
import type {} from "../editor/api";
import { t } from "@workshop/l10n";

/** A save commits the sheet's drafts first, and is refused by an invalid one. */
export function registerDraftFlush(ctx: Context): void {
  const view = ctx.editor.view;
  if (!ctx.document.beforeFlush) {
    return;
  }
  ctx.effect(() =>
    ctx.document.beforeFlush!(() => {
      const inputs = view.dom.querySelectorAll<HTMLElement>(
        ".hybrid-properties input, .hybrid-properties textarea, .hybrid-properties [contenteditable], .hybrid-properties [data-date-field]",
      );
      for (const input of inputs) {
        if (
          input.isConnected &&
          !input.dispatchEvent(
            new Event("property-commit", { cancelable: true }),
          )
        ) {
          throw new Error(
            t("Finish or cancel the invalid property draft before saving."),
          );
        }
      }
    }),
  );
}
