/**
 * How long after "refocused" the page waits before taking the keyboard
 * itself: past VS Code's own hand-off (50 ms) and its focus of the webview's
 * frame, which comes from another process and can land a moment after the
 * message. Taken any sooner, that late focus pulls the keyboard back up into
 * the frame, which shows nothing (seen in CI).
 */
export const SETTLE_MS = 150;

/** What the taker needs of a window: the page's own, or VS Code's frame. */
export interface FocusWindow {
  readonly document: { hasFocus(): boolean };
  focus(): void;
  addEventListener(type: "focus", listener: () => void): void;
}

/**
 * The extension gave the keyboard back to the viewer's editor: VS Code
 * focused the webview's frame, and hands the focus on to this page 50 ms
 * later. It drops that hand-off when a "blurred" report from the frame
 * (polled every 250 ms) lands in between, and the keys then reach nothing
 * until a click. Once VS Code is done, take the keyboard if the frame holds
 * it and this page does not.
 *
 * `frame` is the window "refocused" came from: VS Code's frame, which hides
 * itself from the page (it sets the page's `window.parent` to the page), so
 * the message is the only way to reach it. Once the focus has left the
 * webview (a picker, the workbench), the frame does not have it, and the
 * page leaves it there. A frame it cannot read takes nothing.
 */
export function keyboardTaker(
  page: FocusWindow,
  schedule: (run: () => void, ms: number) => unknown = setTimeout,
  unschedule: (handle: unknown) => void = (handle) =>
    clearTimeout(handle as ReturnType<typeof setTimeout>),
): { expect(frame: unknown): void } {
  let pending: unknown;
  const cancel = (): void => {
    unschedule(pending);
    pending = undefined;
  };
  page.addEventListener("focus", cancel);
  return {
    expect(frame) {
      cancel();
      if (!frame || frame === page) {
        return;
      }
      pending = schedule(() => {
        pending = undefined;
        try {
          if (
            !page.document.hasFocus() &&
            (frame as FocusWindow).document.hasFocus()
          ) {
            page.focus();
          }
        } catch {
          // Another origin's frame: not VS Code's, so leave the focus be.
        }
      }, SETTLE_MS);
    },
  };
}
