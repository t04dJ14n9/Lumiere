import {
  DateFieldModel,
  type SegmentView,
} from "../../markdown/properties/dates/field";
import type {
  DateKind,
  DatePreferences,
} from "../../markdown/properties/dates/preferences";
import { segmentState } from "./date-markup";
import { registerDateText } from "./date-field-text";
import type { DatePopup, PopupHost, PopupKind } from "./date-popup";
import { isSelectAll } from "./select-all";

export interface DateFieldOptions {
  /** As they are now: a row that draws alike keeps its field across a change. */
  preferences(): DatePreferences;
  isReadOnly(): boolean;
}

/**
 * The behaviour of a segmented date field. `data-value` holds the stored text
 * the property's draft (field-draft.ts) reads, and changes only where a value
 * may be written: on leaving, on Enter, and when a save asks. The draft learns
 * of a visit from the `focus` and `blur` this sends it, so these listeners go
 * on the field before the draft's.
 */
export function bindDateField(
  field: HTMLElement,
  options: DateFieldOptions,
): void {
  new DateField(field, options);
}

const TIME: ReadonlySet<string> = new Set([
  "hour",
  "minute",
  "second",
  "dayPeriod",
]);

const isMacintosh = (field: HTMLElement): boolean =>
  /Mac|iPhone|iPad/u.test(
    field.ownerDocument.defaultView?.navigator.platform ?? "",
  );

/**
 * Segments in the order Right visits them. A narrow pane wraps a field, and a
 * mirrored one goes on to the right from a line into the line above it.
 */
function leftToRight(
  segments: readonly HTMLElement[],
  isRightToLeft: boolean,
): HTMLElement[] {
  const boxes = new Map(
    segments.map((segment) => [segment, segment.getBoundingClientRect()]),
  );
  // By the middle: fonts give the boxes of one line slightly different tops.
  const isAbove = (a: DOMRect, b: DOMRect) => a.top + a.height / 2 < b.top;
  const downward = isRightToLeft ? -1 : 1;
  return [...segments].sort((first, second) => {
    const [a, b] = [boxes.get(first)!, boxes.get(second)!];
    const lines = Number(isAbove(b, a)) - Number(isAbove(a, b));
    return downward * lines || a.left - b.left;
  });
}

/** The letters not yet typed over are kept apart, faint and unread. */
function writeText(element: HTMLElement, { text, unfilled }: SegmentView) {
  element.textContent = text.slice(unfilled.length);
  if (unfilled) {
    const letters = element.ownerDocument.createElement("span");
    letters.className = "date-unfilled";
    letters.setAttribute("aria-hidden", "true");
    letters.textContent = unfilled;
    element.prepend(letters);
  }
}

class DateField {
  private readonly model: DateFieldModel;
  private isVisiting = false;
  /** A paste was refused; said to assistive technology until the next change. */
  private isRejected = false;
  /** The stored form the draft holds, to tell a change from a mere visit. */
  private kept = "";
  private popup: DatePopup | undefined;
  /** The popup asked for, while its code is still loading. */
  private wanted: PopupKind | undefined;

  constructor(
    private readonly field: HTMLElement,
    private readonly options: DateFieldOptions,
  ) {
    this.model = new DateFieldModel({
      kind: field.dataset.propertyKind as DateKind,
      preferences: options.preferences(),
    });
    this.load();
    this.registerFocus();
    this.registerPointer();
    registerDateText(field, {
      model: this.model,
      change: (action) => this.change(action),
      paint: () => this.paint(),
      reject: (isRejected) => (this.isRejected = isRejected),
    });
    field.addEventListener("keydown", (event) => this.keyDown(event));
  }

  private segments(): HTMLElement[] {
    return [...this.field.querySelectorAll<HTMLElement>("[data-segment]")];
  }

  private load(): void {
    this.model.load(this.field.dataset.value ?? "");
    this.kept = this.model.leave();
  }

  private registerFocus(): void {
    const { field } = this;
    field.addEventListener("focusin", (event) => {
      const index = this.segments().indexOf(event.target as HTMLElement);
      if (!this.isVisiting) {
        this.begin();
      }
      if (index >= 0) {
        // Focus following the model (a key, a pick) keeps what was typed.
        if (index !== this.model.active) {
          this.model.focus(index);
        }
        this.paint();
      }
    });
    field.addEventListener("focusout", (event) => {
      const next = event.relatedTarget as Node | null;
      if (next) {
        if (!field.contains(next)) {
          this.leave();
        }
        return;
      }
      // Nowhere, or the window: only the document can say, once it settled.
      queueMicrotask(() => {
        const page = field.ownerDocument;
        if (!field.contains(page.activeElement)) {
          this.leave();
        } else if (!page.hasFocus()) {
          this.commitNow();
        }
      });
    });
    field.addEventListener("property-commit", () => this.save());
    // The draft put a value back (Escape).
    field.addEventListener("property-value", () => {
      this.load();
      this.paint();
    });
  }

  private begin(): void {
    this.isVisiting = true;
    this.field.dataset.dateVisiting = "true";
    // A refused draft is still there to be fixed.
    if (!this.field.dataset.propertyDirty) {
      this.load();
    }
    this.field.dispatchEvent(new FocusEvent("focus"));
  }

  private leave(): void {
    if (!this.isVisiting) {
      return;
    }
    this.isVisiting = false;
    delete this.field.dataset.dateVisiting;
    this.closePopup();
    this.settle();
    this.field.dispatchEvent(new FocusEvent("blur"));
  }

  /** What leaving writes becomes the draft, and the segments show it. */
  private settle(): void {
    this.keep(this.model.leave());
    this.isRejected = false;
    this.load();
    this.paint();
  }

  private keep(value: string): void {
    if (value !== this.kept) {
      this.kept = value;
      this.field.dataset.value = value;
      this.field.dispatchEvent(new Event("input"));
    }
  }

  /** A save takes a finished value, and leaves a half-typed one in the field. */
  private save(): void {
    const value = this.model.settledValue();
    if (value !== undefined) {
      this.keep(value);
    }
  }

  /** Write a finished value without leaving: the note may be closing. */
  private commitNow(): void {
    this.field.dispatchEvent(
      new Event("property-commit", { cancelable: true }),
    );
  }

  private paint(): void {
    const views = this.model.view();
    this.segments().forEach((element, index) => {
      const view = views[index]!;
      const { classes, attributes } = segmentState(view);
      element.className = classes;
      if (element.textContent !== view.text) {
        writeText(element, view);
      }
      const all = {
        ...attributes,
        // ARIA reads an empty `aria-invalid` as false.
        "aria-invalid": this.isRejected ? "true" : undefined,
      };
      for (const [name, value] of Object.entries(all)) {
        if (value === undefined) {
          element.removeAttribute(name);
        } else {
          element.setAttribute(name, value);
        }
      }
      element.toggleAttribute("hidden", view.isHidden);
    });
    const hasNoSeconds = views.some((view) => view.isHidden);
    this.field
      .querySelectorAll("[data-before-second]")
      .forEach((element) => element.toggleAttribute("hidden", hasNoSeconds));
    this.field.classList.toggle("is-all-selected", this.model.isAllSelected);
  }

  /** Show what an action left, with focus on the segment it arrived at. */
  private show(action: () => void): void {
    action();
    this.paint();
    this.focusActive();
    // The popup does not jump to the date a half-typed segment spells.
    if (!this.model.isTyping) {
      this.popup?.refresh();
    }
  }

  private focusActive(): void {
    const segment = this.segments()[this.model.active];
    if (segment !== this.field.ownerDocument.activeElement) {
      segment?.focus({ preventScroll: true });
    }
  }

  /** The calendar's code, and the time list's, load when one is first asked. */
  private openPopup(kind: PopupKind, isFocused = false): void {
    if (this.options.isReadOnly()) {
      return;
    }
    if (this.popup?.kind !== kind) {
      this.closePopup();
    }
    this.wanted = kind;
    void import("./date-popup").then(({ DatePopup }) => {
      if (this.wanted !== kind || !this.isVisiting) {
        return;
      }
      this.popup ??= new DatePopup(kind, this.popupHost());
      if (isFocused) {
        this.popup.focus();
      }
    });
  }

  private popupHost(): PopupHost {
    return {
      field: this.field,
      model: this.model,
      preferences: this.options.preferences(),
      change: (action) => this.change(action),
      close: () => this.closePopup(),
    };
  }

  /** Focus goes back to the field if the popup had it. */
  private closePopup(): void {
    this.wanted = undefined;
    const popup = this.popup;
    if (!popup) {
      return;
    }
    this.popup = undefined;
    const focused = this.field.ownerDocument.activeElement;
    if (focused?.closest(".date-popup") && this.field.contains(focused)) {
      this.focusActive();
    }
    popup.close();
  }

  private change(action: () => void): void {
    if (!this.options.isReadOnly()) {
      this.isRejected = false;
      this.show(action);
    }
  }

  private registerPointer(): void {
    this.field.addEventListener("mousedown", (event) => {
      // Focus is placed here: no caret, and no native selection to drag.
      event.preventDefault();
      const segments = this.segments();
      const pressed = (event.target as Element).closest<HTMLElement>(
        "[data-segment]",
      );
      // Elsewhere in the field: the segment last used in this visit.
      const last = this.isVisiting ? this.model.active : 0;
      const index = pressed ? segments.indexOf(pressed) : last;
      segments[index]?.focus({ preventScroll: true });
      this.show(() => this.model.focus(index));
      const isMacMenu = event.ctrlKey && isMacintosh(this.field);
      if (event.button === 0 && !isMacMenu) {
        this.openPopup(
          TIME.has(this.model.segments[index]!.name) ? "time" : "date",
        );
      }
    });
    this.field.addEventListener("dblclick", () =>
      this.show(() => this.model.selectAll()),
    );
    for (const type of ["drop", "dragstart"]) {
      this.field.addEventListener(type, (event) => event.preventDefault());
    }
  }

  private keyDown(event: KeyboardEvent): void {
    const isInPopup = !!(event.target as Element).closest(".date-popup");
    // keyCode 229: an input method holds the key.
    if (isInPopup || event.isComposing || event.keyCode === 229) {
      return;
    }
    if (event.key === "Enter") {
      this.enter(event);
    } else if (event.key === "Escape") {
      this.escape(event);
    } else if (event.ctrlKey || event.metaKey) {
      this.chord(event);
    } else if (event.key === "Tab") {
      this.tab(event);
    } else {
      const action = this.keyAction(event);
      if (action) {
        event.preventDefault();
        event.stopPropagation();
        action();
      }
    }
  }

  /** Enter saves and leaves (the draft does); Shift+Enter does nothing. */
  private enter(event: KeyboardEvent): void {
    if (event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
    } else {
      this.closePopup();
      this.settle();
    }
  }

  /** With a popup open Escape closes it alone; else the draft restores. */
  private escape(event: KeyboardEvent): void {
    if (this.popup || this.wanted) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.closePopup();
    }
  }

  private keyAction({ key, altKey }: KeyboardEvent): (() => void) | undefined {
    if (key === "ArrowUp" || (key === "ArrowDown" && !altKey)) {
      return () =>
        this.change(() => this.model.step(key === "ArrowUp" ? 1 : -1));
    }
    if (altKey) {
      return key === "ArrowDown"
        ? () => this.openPopup("date", true)
        : undefined;
    }
    if (key === "ArrowLeft" || key === "ArrowRight") {
      return () => this.moveSideways(key === "ArrowLeft" ? -1 : 1);
    }
    if (key === "Backspace" || key === "Delete") {
      return () => this.change(() => this.model.erase(key === "Delete"));
    }
    if (["Home", "End", "PageUp", "PageDown"].includes(key)) {
      return () => {};
    }
    return key.length === 1
      ? () => this.change(() => this.model.type(key))
      : undefined;
  }

  /** Left and Right go where they point, whichever way the text runs. */
  private moveSideways(delta: number): void {
    const segments = this.segments();
    const inSight = leftToRight(
      segments.filter((segment) => !segment.hidden),
      this.model.layout.isRightToLeft,
    );
    const next = inSight[inSight.indexOf(segments[this.model.active]!) + delta];
    this.show(() =>
      this.model.focus(next ? segments.indexOf(next) : this.model.active),
    );
  }

  private tab(event: KeyboardEvent): void {
    if (event.altKey) {
      event.stopPropagation();
      return;
    }
    const next = this.model.neighbour(event.shiftKey ? -1 : 1);
    if (next === undefined) {
      // Committed before the row moves focus, so it moves to the new row.
      this.settle();
      this.commitNow();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.show(() => this.model.focus(next));
  }

  private chord(event: KeyboardEvent): void {
    const key = event.key.toLowerCase();
    // Caret movement, not an app shortcut (Alt would make it one). The
    // browser's own walks into other segments, or out of the field.
    if (!event.altKey && /^(arrow|home|end)/u.test(key)) {
      event.preventDefault();
      return;
    }
    if (isSelectAll(event, isMacintosh(this.field))) {
      this.show(() => this.model.selectAll());
    } else if (key === "s") {
      // The draft commits and asks for the save.
      this.save();
      return;
    } else if (key === "tab") {
      event.stopPropagation();
      return;
    } else if (!["z", "y", "backspace", "delete"].includes(key)) {
      // Copy, cut and paste follow as their own events. Any other shortcut
      // may close or switch the note, so a finished value goes in first.
      if (!["c", "x", "v", "control", "meta", "shift", "alt"].includes(key)) {
        this.commitNow();
      }
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }
}
