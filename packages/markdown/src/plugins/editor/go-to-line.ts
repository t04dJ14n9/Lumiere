/**
 * Ctrl+G → Go to Line in Live Preview / Source (BH-033).
 *
 * VS Code's `workbench.action.gotoLine` needs a text editor. Lumiere is a
 * custom editor, so the stock chord shows "Open a text editor first…". Own
 * Ctrl+G (same as the PDF viewer) and jump via vaults.open at the line start.
 */

import type { Context } from "@workshop/core";
import { SourceCoordinates } from "../../shared/document/coordinates";
import { contributionId } from "../../shared/setting-schema";
import type { Editors, Selections } from "./api";
import { t } from "@workshop/l10n";

const GO_TO_LINE_COMMAND = contributionId("goToLine");

/**
 * A line number typed by the reader ("7", " 7 "), clamped to the document;
 * `undefined` for anything else.
 */
export function parseLineInput(
  text: string,
  lineCount: number,
): number | undefined {
  const trimmed = text.trim();
  if (!/^\d{1,9}$/u.test(trimmed) || lineCount < 1) {
    return undefined;
  }
  return Math.min(Math.max(1, Number.parseInt(trimmed, 10)), lineCount);
}

/** Source offset of the first character on `line` (1-based). */
export function lineStartOffset(source: string, line: number): number {
  const coordinates = new SourceCoordinates(source);
  const lines = coordinates.editor.lines;
  if (lines < 1) {
    return 0;
  }
  const target = Math.min(Math.max(1, line), lines);
  return coordinates.toSource(coordinates.editor.line(target).from);
}

/**
 * The line to offer in the prompt: where the reader's selection starts, 1
 * when nothing is selected or the webview cannot say. It is the editor's own
 * selection, not a rendered diagram's: a diagram hides its source lines (the
 * gutter skips them), so a line inside the fence is a number the reader
 * never sees.
 */
export async function currentLine(
  selections: Selections,
  editorId: string,
): Promise<number> {
  try {
    const selection = await selections.capture(editorId, undefined, {
      project: false,
    });
    return selection?.startLine || 1;
  } catch {
    // Keep line 1 when capture fails (webview not ready).
    return 1;
  }
}

/** Register Go to Line… on the host (palette + Ctrl+G). */
export function registerGoToLine(ctx: Context, editors: Editors): void {
  ctx.effect(() =>
    ctx.hostCommands.register(GO_TO_LINE_COMMAND, (line?: unknown) =>
      goToLine(ctx, editors, line),
    ),
  );
}

async function goToLine(
  ctx: Context,
  editors: Editors,
  line: unknown,
): Promise<void> {
  const panel = editors.active();
  const vaults = ctx.vaults;
  if (!panel || !vaults) {
    return;
  }
  const document = panel.document;
  const version = document.version;
  const source = document.getText();
  const coordinates = new SourceCoordinates(source);
  const lineCount = coordinates.editor.lines;
  if (lineCount < 1) {
    return;
  }

  let target: number | undefined;
  if (typeof line === "number" && Number.isSafeInteger(line)) {
    target = Math.min(Math.max(1, line), lineCount);
  } else {
    const current = await currentLine(ctx.selections, panel.id);
    const text = await ctx.dialogs.input({
      prompt: t("Type a line number between 1 and {0}", lineCount),
      value: String(current),
      validate: (value) =>
        parseLineInput(value, lineCount) === undefined
          ? t("Type a line number between 1 and {0}", lineCount)
          : undefined,
    });
    if (text === undefined) {
      return;
    }
    target = parseLineInput(text, lineCount);
  }

  if (
    target === undefined ||
    editors.active() !== panel ||
    document.version !== version
  ) {
    return;
  }
  const offset = coordinates.toSource(coordinates.editor.line(target).from);
  await vaults.open(document.uri, { offset });
}
