/** How long after a refocus the page must have said it has the keyboard. */
export const REFOCUS_CHECK_MS = 400;

/**
 * Gives the keyboard back to the viewer, and asks once more if the page has
 * not said it has it a moment later. VS Code hands the focus to the page
 * 50 ms after it focuses the webview, and drops it when a "blurred" report
 * from the webview (polled every 250 ms) lands in between: the keys then
 * reach nothing until the reader clicks. By the second request that report
 * has arrived, so it goes through.
 */
export class PanelRefocus {
  /** Whether the page has the keyboard, as it last said. */
  private pageFocused = false;
  private check: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly refocus: () => void) {}

  request(): void {
    this.refocus();
    clearTimeout(this.check);
    this.check = setTimeout(() => {
      this.check = undefined;
      if (!this.pageFocused) {
        this.refocus();
      }
    }, REFOCUS_CHECK_MS);
  }

  /** The page gained or lost the keyboard; a new page starts without it. */
  pageSaid(focused: boolean): void {
    this.pageFocused = focused;
  }

  dispose(): void {
    clearTimeout(this.check);
  }
}
