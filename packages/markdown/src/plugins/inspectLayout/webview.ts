import type { Plugin } from "@workshop/core";
import { serveViewSize } from "../../webview/ui/view-size";
import { watchInspectViews } from "../../webview/ui/inspect-view";
import { protocol } from "./protocol";

/**
 * The note's half: tells the host when its first Inspect view (a diagram or
 * image dialog) opens and its last closes, and answers how big the note is.
 * Idle until a dialog opens; the dialogs announce themselves with events on
 * the document, so they need no RPC.
 */
export const inspectLayoutWebview: Plugin = {
  name: "inspectLayout",
  inject: { required: ["rpc"] },
  apply(ctx) {
    ctx.effect(() => serveViewSize(ctx.rpc, window));
    ctx.effect(() =>
      watchInspectViews(document, {
        opened: () => tell(() => ctx.rpc.notify(protocol, "opened", {})),
        closed: () => tell(() => ctx.rpc.notify(protocol, "closed", {})),
      }),
    );
  },
};

/** A note that is closing may have no endpoint left to tell. */
function tell(send: () => void): void {
  try {
    send();
  } catch {
    // The host learns of a closed note from the panel's own close.
  }
}
