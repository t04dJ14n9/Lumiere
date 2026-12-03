/**
 * The viewer's side of the conversation with the extension. See
 * `shared/messages.ts` for the message flow.
 */
import type { HostMessage, ViewerPatch } from "../shared/messages";
import { createOutbox, type OutgoingMessage } from "./outbox";
import { prepareReadingPosition } from "./reading-position";
import { HostInbox } from "../shared/host-inbox";
import { rememberAnnotationLoad } from "./annotation-load-state";
import { rememberPageColors } from "./page-colors";
import { createLoadReceiver, fetchPdfBytes } from "./load";
import { prepareSidePanel } from "./side-panel/state";

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

type NavigationMessage = Exclude<HostMessage, { type: "load" }>;

const vscode = acquireVsCodeApi();
const outbox = createOutbox((message) => vscode.postMessage(message));
const inbox = new HostInbox<NavigationMessage>();

export function currentHostGeneration(): number {
  return inbox.generation;
}

/** Send a message (after any pending state report). */
export function postToHost(message: OutgoingMessage): void {
  outbox.post(message);
}

/** Report a change in the viewer's state; changes are batched per frame. */
export function reportToHost(patch: ViewerPatch): void {
  outbox.report(patch);
}

/**
 * Receive navigation messages in the mounted viewer. Messages that arrive
 * while the PDF is still opening are delivered once a listener attaches.
 */
export function listenToHost(
  next: (message: NavigationMessage) => void,
  generation: number,
): () => void {
  return inbox.listen(next, generation);
}

/**
 * Start the conversation. `onLoad` receives each PDF the host sends. A load
 * retires the previous viewer's inbox at once, even while its bytes are
 * still on their way, so navigation sent after it waits for the new viewer.
 */
export function connectToHost(onLoad: (data: ArrayBuffer) => void): void {
  const receiveBytes = createLoadReceiver(
    {
      open: onLoad,
      fail: (message) => postToHost({ type: "error", message }),
    },
    fetchPdfBytes,
  );
  window.addEventListener(
    "message",
    (event: MessageEvent<HostMessage | undefined>) => {
      const message = event.data;
      if (!message || typeof message !== "object") {
        return;
      }
      if (message.type === "load") {
        inbox.beginLoad();
        outbox.loaded(message.load);
        rememberAnnotationLoad(
          message.load,
          message.sha256,
          message.annotations,
        );
        prepareReadingPosition(message.settings, message.position);
        prepareSidePanel(message.sidePanel);
        receiveBytes(message);
      } else {
        if (message.type === "refocused") {
          takeKeyboard();
          return;
        }
        if (message.type === "pageColors") {
          // The engine draws its first pictures in these colours, before the
          // viewer is there to hear the message from the inbox.
          rememberPageColors(message.effective);
        }
        inbox.receive(message);
      }
    },
  );
  postToHost({ type: "ready" });
  for (const type of ["focus", "blur"]) {
    window.addEventListener(type, () => console.log(`[kb] ${performance.now().toFixed(0)} window ${type} hasFocus=${document.hasFocus()}`));
  }
  window.addEventListener("message", (event) => {
    const t = (event.data as { type?: string } | undefined)?.type;
    if (t === "focus" || t === "refocused") console.log(`[kb] ${performance.now().toFixed(0)} msg ${t}`);
  });
  window.addEventListener("keydown", (event) => console.log(`[kb] ${performance.now().toFixed(0)} keydown ${event.key}`), true);
}

/**
 * The extension has just given the keyboard back to the viewer's editor: VS
 * Code focused the webview's frame, and hands the focus on to this page 50 ms
 * later. It drops that hand-off when a "blurred" report from the frame
 * (polled every 250 ms) lands in between, and the keys then reach nothing
 * until a click. Take the keyboard now: it is what the extension asked for.
 */
function takeKeyboard(): void {
  const before = document.hasFocus();
  if (!document.hasFocus()) {
    window.focus();
  }
  console.log(`[kb] ${performance.now().toFixed(0)} refocused before=${before} after=${document.hasFocus()}`);
}
