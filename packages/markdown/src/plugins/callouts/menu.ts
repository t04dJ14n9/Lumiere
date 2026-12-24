import { ViewPlugin } from "@codemirror/view";
import type { Context } from "@workshop/core";
import type {} from "../editor/api";
import type {} from "../commands/api";
import { WITHOUT_CARET_ITEMS } from "../../shared/menu-context";
import { contributionId } from "../../shared/setting-schema";
import { menuSelection } from "../../webview/ui/menu-selection";
import { selectRenderedSource } from "../../webview/ui/source-selection";
import { protocol } from "./protocol";
import {
  calloutAt,
  markCallout,
  markedCallout,
  removalOfCallout,
  typeChange,
  type Callout,
} from "./type";

/**
 * Edit Callout and Change Callout Type: the menu's act on the drawn callout
 * right-clicked, the command on the innermost one at the caret.
 */
export function registerCalloutMenu(ctx: Context): void {
  const view = ctx.editor.view;
  let clicked: HTMLElement | undefined;
  recordClickedCallout(ctx, (callout) => {
    clicked = callout;
  });
  /** The callout drawn where the menu opened, if it is still there. */
  const clickedAt = () =>
    clicked?.isConnected ? view.posAtDOM(clicked) : undefined;
  const changeType = (at: number | undefined, which: "outer" | "inner") => {
    const callout =
      at === undefined ? undefined : calloutAt(view.state, at, which);
    if (!callout || view.state.readOnly) {
      return false;
    }
    // Not awaited: the list stays open as long as the reader likes, and the
    // command that opened it has a time limit.
    void pickType(ctx, callout).catch((error) =>
      ctx.logger.error("Change Callout Type failed", error),
    );
    return true;
  };
  ctx.effect(() =>
    ctx.commands.register("editor:change-callout-type", () =>
      changeType(view.state.selection.main.head, "inner"),
    ),
  );
  ctx.effect(() =>
    ctx.commands.register("editor:change-menu-callout-type", () =>
      changeType(clickedAt(), "outer"),
    ),
  );
  ctx.effect(() =>
    ctx.commands.register("editor:edit-menu-callout", () => {
      const at = clickedAt();
      const callout =
        at === undefined ? undefined : calloutAt(view.state, at, "outer");
      if (!callout) {
        return false;
      }
      selectRenderedSource(view, callout, { settled: true });
      return true;
    }),
  );
}

/**
 * Stamp a right-clicked callout's menu keys, and remember which it was. With
 * no text selected its menu has nothing that acts at the caret.
 */
function recordClickedCallout(
  ctx: Context,
  record: (callout: HTMLElement) => void,
): void {
  const view = ctx.editor.view;
  const openMenu = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    const callout = target?.closest<HTMLElement>(".hybrid-callout");
    if (!callout) {
      return;
    }
    record(callout);
    const atCaret = view.plugin(menuSelection)!.hasReaderSelection
      ? {}
      : {
          ...WITHOUT_CARET_ITEMS,
          [contributionId("selectionOnHeading")]: false,
        };
    callout.setAttribute(
      "data-vscode-context",
      JSON.stringify({
        [contributionId("onCallout")]: !view.state.readOnly,
        ...atCaret,
      }),
    );
  };
  ctx.effect(() =>
    ctx.editor.extend([
      menuSelection,
      ViewPlugin.define(() => {
        // Capture: before VS Code's window listener reads the context.
        view.dom.addEventListener("contextmenu", openMenu, true);
        return {
          destroy: () =>
            view.dom.removeEventListener("contextmenu", openMenu, true),
        };
      }),
    ]),
  );
}

async function pickType(ctx: Context, callout: Callout): Promise<void> {
  const view = ctx.editor.view;
  const mark = markCallout(view.state, callout);
  const picked = await ctx.rpc.call(
    protocol,
    "pickType",
    { current: callout.type },
    { timeout: Number.POSITIVE_INFINITY },
  );
  const found = markedCallout(view.state, mark);
  if (!found || view.state.readOnly) {
    return;
  }
  if (picked.remove) {
    view.dispatch({
      changes: removalOfCallout(view.state, found),
      userEvent: "input.callout",
    });
  } else if (picked.type !== undefined && picked.type !== found.type) {
    view.dispatch({
      changes: typeChange(found, picked.type),
      userEvent: "input.callout",
    });
  }
  view.focus();
}
