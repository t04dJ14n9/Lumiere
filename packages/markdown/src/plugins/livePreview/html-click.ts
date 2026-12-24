/**
 * What a click on an HTML element drawn in a line does. As in Obsidian, the
 * source is selected once the click is over, not on the press, so that a drag
 * or a double click selects the drawn text instead.
 */

import {
  latchClickDrag,
  type ClickToEditPress,
} from "../../webview/ui/block-pointer";

/** What inside an element keeps its clicks; a player only with its controls. */
const CONTROLS =
  "button, input, select, textarea, label, summary, audio[controls], video[controls]";
/**
 * How long a click waits for a second one before it counts as a single click.
 * Any longer and a plain click feels slow; a double click slower than this
 * selects the source after all.
 */
const DOUBLE_CLICK_GUARD_MS = 220;

/**
 * Whether a click there is the content's own. A link's is not, wherever the
 * link is, a `<summary>` or `<label>` included: it shows the source.
 */
export function isOwnClick(node: Element, target: EventTarget | null): boolean {
  const control =
    target instanceof Element ? target.closest(`a, ${CONTROLS}`) : null;
  return (
    control !== null && node.contains(control) && control.localName !== "a"
  );
}

/** Call `select` for each plain single click on `node` that selects no text. */
export function selectOnSingleClick(
  node: HTMLElement,
  select: () => void,
): void {
  let press: ClickToEditPress | undefined;
  node.addEventListener("mousedown", (event) => {
    press = { x: event.clientX, y: event.clientY, dragged: false };
    if (
      isPlain(event) &&
      !isOwnClick(node, event.target) &&
      !canSelectTextFrom(node, event)
    ) {
      event.preventDefault();
    }
  });
  node.addEventListener("click", (event) => {
    // A drag is no click, whether or not it could select anything.
    if (press) {
      latchClickDrag(press, event.clientX, event.clientY);
    }
    // A key activation counts no click, a double click two.
    if (
      isPlain(event) &&
      event.detail === 1 &&
      !press?.dragged &&
      !isOwnClick(node, event.target) &&
      !holdsSelectedText(node)
    ) {
      afterDoubleClickGuard(node, select);
    }
  });
}

/** The primary button alone: a modifier or another button means something else. */
function isPlain(event: MouseEvent): boolean {
  return (
    event.button === 0 &&
    !event.shiftKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey
  );
}

/**
 * Whether the browser may have the press, to select the element's text with.
 * Not on a link or picture, which it would drag away; nor where its caret
 * would land in the note's text (the outer half of the first or last
 * character), which reveals the source under the held button.
 */
function canSelectTextFrom(node: HTMLElement, event: MouseEvent): boolean {
  if ((event.target as Element).closest("a, img")) {
    return false;
  }
  const caret = node.ownerDocument.caretRangeFromPoint?.(
    event.clientX,
    event.clientY,
  );
  return Boolean(caret && node.contains(caret.startContainer));
}

function holdsSelectedText(node: HTMLElement): boolean {
  const selection = node.ownerDocument.getSelection();
  return Boolean(
    selection &&
    !selection.isCollapsed &&
    (node.contains(selection.anchorNode) || node.contains(selection.focusNode)),
  );
}

/** Run `select` shortly, unless the reader presses or types first. */
function afterDoubleClickGuard(node: HTMLElement, select: () => void): void {
  const doc = node.ownerDocument;
  const waiting = new doc.defaultView!.AbortController();
  const timer = setTimeout(() => {
    waiting.abort();
    if (node.isConnected) {
      select();
    }
  }, DOUBLE_CLICK_GUARD_MS);
  const cancel = () => {
    clearTimeout(timer);
    waiting.abort();
  };
  for (const type of ["mousedown", "keydown"]) {
    doc.addEventListener(type, cancel, {
      capture: true,
      signal: waiting.signal,
    });
  }
}
