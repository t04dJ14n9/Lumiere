/**
 * The calendar or the time list under a date field. Loaded when one is first
 * opened (date-field.ts).
 */
import type { DateFieldModel } from "../../markdown/properties/dates/field";
import { isRightToLeft } from "../../markdown/properties/dates/layout";
import type { DatePreferences } from "../../markdown/properties/dates/preferences";
import { Calendar } from "./date-calendar";
import { TimeList } from "./date-times";

export type PopupKind = "date" | "time";

/** What a popup reads of its field and does to it. */
export interface PopupHost {
  field: HTMLElement;
  model: DateFieldModel;
  /** The settings as the popup opens. */
  preferences: DatePreferences;
  /** Change the value; the field repaints and takes focus where it says. */
  change(action: () => void): void;
  close(): void;
}

export interface PopupView {
  element: HTMLElement;
  /** Follow the field's value. */
  refresh(): void;
  /** Move focus into the popup, where it takes focus. */
  focus?(): void;
}

/** Kept this far inside the window, and this far from the field. */
const MARGIN = 10;
const GAP = 4;

export class DatePopup {
  private readonly view: PopupView;
  private readonly events = new AbortController();
  private readonly hover: HTMLElement;

  constructor(
    readonly kind: PopupKind,
    private readonly host: PopupHost,
  ) {
    this.view = kind === "date" ? new Calendar(host) : new TimeList(host);
    const { element } = this.view;
    element.popover = "manual";
    this.hover = element.ownerDocument.createElement("div");
    this.hover.className = "date-popup-hover";
    this.hover.hidden = true;
    element.prepend(this.hover);
    host.field.append(element);
    element.showPopover();
    this.view.refresh();
    this.place();
    this.keepFocusInField();
    this.followPointer();
    this.closeWhenLeftBehind();
  }

  refresh(): void {
    this.view.refresh();
  }

  focus(): void {
    this.view.focus?.();
  }

  close(): void {
    this.events.abort();
    this.view.element.remove();
  }

  private listen<K extends keyof HTMLElementEventMap>(
    target: EventTarget,
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void,
  ): void {
    target.addEventListener(type, listener as EventListener, {
      capture: target !== this.view.element,
      signal: this.events.signal,
    });
  }

  /** A press in the popup leaves focus, the row and the field alone. */
  private keepFocusInField(): void {
    const { element } = this.view;
    this.listen(element, "mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    for (const type of ["pointerdown", "dblclick"] as const) {
      this.listen(element, type, (event) => event.stopPropagation());
    }
    this.listen(element, "contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
  }

  private followPointer(): void {
    const { element } = this.view;
    this.listen(element, "pointerover", (event) => {
      const target = (event.target as Element).closest("button");
      if (!target || target.disabled) {
        return;
      }
      const at = target.getBoundingClientRect();
      const popup = element.getBoundingClientRect();
      Object.assign(this.hover.style, {
        left: `${at.left - popup.left - element.clientLeft}px`,
        top: `${at.top - popup.top - element.clientTop + element.scrollTop}px`,
        width: `${at.width}px`,
        height: `${at.height}px`,
      });
      this.hover.hidden = false;
    });
    this.listen(element, "pointerleave", () => (this.hover.hidden = true));
    this.listen(element, "wheel", () => (this.hover.hidden = true));
  }

  private closeWhenLeftBehind(): void {
    const { field } = this.host;
    const page = field.ownerDocument;
    const view = page.defaultView!;
    const close = () => this.host.close();
    this.listen(page, "pointerdown", (event) => {
      if (!field.contains(event.target as Node)) {
        close();
      }
    });
    // Only what scrolls the field away: the time list scrolls itself.
    this.listen(page, "scroll", (event) => {
      if ((event.target as Node).contains(field)) {
        close();
      }
    });
    view.addEventListener("resize", close, { signal: this.events.signal });
    view.addEventListener("blur", close, { signal: this.events.signal });
  }

  /** Below the field, or above it, or shortened on the roomier side. */
  private place(): void {
    const { field } = this.host;
    const { element } = this.view;
    const view = field.ownerDocument.defaultView!;
    // The first of the time's segments: AM or PM leads in some locales.
    const anchor =
      this.kind === "time"
        ? field.querySelector(
            '[data-segment="hour"], [data-segment="dayPeriod"]',
          )!
        : field;
    const at = anchor.getBoundingClientRect();
    const line = field.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = element;
    // Aligned by the app's direction, whichever way the content runs.
    const isMirrored = isRightToLeft(this.host.model.preferences.language);
    const start = isMirrored ? at.right - width : at.left;
    const widest = view.innerWidth - MARGIN - width;
    element.style.left = `${Math.max(MARGIN, Math.min(start, widest))}px`;
    const below = view.innerHeight - line.bottom - GAP - MARGIN;
    const above = line.top - GAP - MARGIN;
    const room = Math.max(below, above);
    const isBelow = height <= below || (height > above && below >= above);
    element.style.maxHeight = `${room}px`;
    element.style.top = isBelow
      ? `${line.bottom + GAP}px`
      : `${line.top - GAP - Math.min(height, room)}px`;
  }
}
