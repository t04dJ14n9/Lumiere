/** Controls inside a rendered block keep their own click behaviour. */
const interactive =
  "a, button, input, select, textarea, summary, label, [contenteditable='true'], [data-href]:not([data-missing-note]), .internal-link, .external-link, img, .image-embed, .embed-actions";

/** Movement beyond this cancels click-to-edit for the active press. */
export const CLICK_DRAG_PX = 3;

/** Active click-to-edit press; `dragged` latches once the threshold is crossed. */
export type ClickToEditPress = {
  readonly x: number;
  readonly y: number;
  dragged: boolean;
};

/**
 * Reveal source on a true click, not on mousedown. Mousedown-to-edit jumped
 * the viewport (`scrollIntoView` to the fence start) and swallowed drags, so
 * Mermaid/math blocks could not be selected without scrolling to the block top.
 */
export function bindClickToEdit(
  shell: HTMLElement,
  edit: () => void,
  signal: AbortSignal,
  editSummary = false,
): void {
  let press: ClickToEditPress | null = null;
  const clearPress = (): void => {
    press = null;
  };
  const takePress = (): ClickToEditPress | null => {
    const active = press;
    clearPress();
    return active;
  };

  shell.addEventListener(
    "mousedown",
    (event) => {
      if (
        event.button !== 0 ||
        isBlockControl(shell, event.target, editSummary)
      ) {
        clearPress();
        return;
      }
      press = { x: event.clientX, y: event.clientY, dragged: false };
    },
    { signal },
  );
  watchClickToEditGesture({
    shell,
    edit,
    signal,
    getPress: () => press,
    takePress,
    editSummary,
  });
}

/** Document-level move / release / cancel for one click-to-edit gesture. */
function watchClickToEditGesture(input: {
  shell: HTMLElement;
  edit: () => void;
  signal: AbortSignal;
  getPress: () => ClickToEditPress | null;
  takePress: () => ClickToEditPress | null;
  editSummary: boolean;
}): void {
  const { shell, edit, signal, getPress, takePress } = input;
  const doc = shell.ownerDocument;
  const win = doc.defaultView;
  doc.addEventListener(
    "mousemove",
    (event) => {
      const press = getPress();
      if (press) {
        latchClickDrag(press, event.clientX, event.clientY);
      }
    },
    { capture: true, signal },
  );
  const onRelease = (event: Event): void => {
    const active = takePress();
    if (
      active &&
      event.type === "mouseup" &&
      event instanceof MouseEvent &&
      clickToEditReleaseCommits({
        press: active,
        button: event.button,
        overWidget: eventTargetInside(shell, event.target),
        onControl: isBlockControl(shell, event.target, input.editSummary),
      })
    ) {
      edit();
    }
  };
  for (const target of [doc, win]) {
    target?.addEventListener("mouseup", onRelease, { capture: true, signal });
    target?.addEventListener("pointercancel", () => takePress(), {
      capture: true,
      signal,
    });
  }
  win?.addEventListener("blur", () => takePress(), { signal });
}

/**
 * Whether CodeMirror should leave this event to the widget (true) or drive
 * mouse selection through it (false). `selectionchange` targets the Document;
 * CM still asks the widget that owns the selection anchor, so returning true
 * keeps native Mermaid/SVG label selections. Pointer ownership is bounded to
 * the widget shell — never via unbounded `target.closest(interactive)`.
 *
 * Blank diagram/math/code area also stays with the widget. If CM handled
 * mousedown it would place the caret inside the replace range and Live Preview
 * would reveal source without Edit / click-to-edit (including when the press
 * ends outside the widget). Selection drags that start outside still work:
 * CodeMirror's MouseSelection listens on the document for move/up.
 */
export function markdownBlockIgnoresEvent(event: Event): boolean {
  return markdownBlockIgnoresEventKind({
    type: event.type,
    targetIsElement: event.target instanceof Element,
    controlInsideWidget: pointerControlInsideWidget(event.target),
    nativeSelectableLabel: isNativeSelectableLabelTarget(event.target),
  });
}

/** Pure decision table for {@link markdownBlockIgnoresEvent} (unit-tested). */
export function markdownBlockIgnoresEventKind(input: {
  type: string;
  targetIsElement: boolean;
  controlInsideWidget: boolean;
  nativeSelectableLabel: boolean;
}): boolean {
  if (input.type === "selectionchange") {
    return true;
  }
  if (!input.targetIsElement) {
    return false;
  }
  // Controls and SVG labels keep native handling. Blank diagram/math/code area
  // must also stay with the widget: handing mousedown to CM parks the caret in
  // the replace range and reveals source without Edit / click-to-edit.
  return (
    input.controlInsideWidget ||
    input.nativeSelectableLabel ||
    input.targetIsElement
  );
}

/** Latch drag once the press travels beyond the click threshold. */
export function latchClickDrag(
  press: ClickToEditPress,
  clientX: number,
  clientY: number,
  threshold = CLICK_DRAG_PX,
): void {
  if (
    !press.dragged &&
    Math.hypot(clientX - press.x, clientY - press.y) > threshold
  ) {
    press.dragged = true;
  }
}

/**
 * Whether a mouseup should run click-to-edit. Requires an active matching
 * press that never crossed the drag threshold, ending over the widget (not a
 * control). Outside release / cancel clears the press without committing.
 */
export function clickToEditReleaseCommits(input: {
  press: ClickToEditPress | null;
  button: number;
  overWidget: boolean;
  onControl: boolean;
}): boolean {
  return (
    input.press !== null &&
    !input.press.dragged &&
    input.button === 0 &&
    input.overWidget &&
    !input.onControl
  );
}

function pointerControlInsideWidget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  const shell = target.closest(".hybrid-block");
  return shell instanceof HTMLElement && isBlockControl(shell, target);
}

/** True when the event target is Mermaid SVG label text inside a widget. */
export function isNativeSelectableLabelTarget(
  target: EventTarget | null,
): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  const shell = target.closest(".hybrid-block");
  return shell instanceof HTMLElement && isNativeSelectableLabel(shell, target);
}

export function isBlockControl(
  shell: HTMLElement,
  target: EventTarget | null,
  editSummary = false,
): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  const control = target.closest(interactive);
  if (editSummary && control?.tagName.toLowerCase() === "summary") {
    return false;
  }
  return Boolean(control && control !== shell && shell.contains(control));
}

/**
 * Mermaid labels are SVG `<text>` / `<tspan>`, or HTML inside a
 * `<foreignObject>`: every label once the vault's diagrams are trusted
 * (`htmlLabels`; see diagrams.css), and a few diagram types' labels always. Keep their mouse events so native selection can start; CM
 * still owns blank diagram area.
 */
function isNativeSelectableLabel(shell: HTMLElement, target: Element): boolean {
  let node: Element | null = target;
  while (node && node !== shell) {
    const tag = node.tagName.toLowerCase();
    if (
      (tag === "text" || tag === "tspan" || tag === "foreignobject") &&
      node.closest("svg") &&
      shell.contains(node)
    ) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
}

export function eventTargetInside(
  shell: HTMLElement,
  target: EventTarget | null,
): boolean {
  return target instanceof Node && shell.contains(target);
}
