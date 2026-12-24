import { periodWord } from "../../markdown/properties/dates/words";
import { button, make } from "./date-popup-dom";
import type { PopupHost, PopupView } from "./date-popup";
import { t } from "@workshop/l10n";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const MINUTES = Array.from({ length: 12 }, (_, step) => step * 5);

const nearestRow = (minute: number): number =>
  Math.min(MINUTES.at(-1)!, Math.round(minute / 5) * 5);

/** An hour as the field writes it, with AM or PM where the locale puts it. */
function hourLabel(hour: number, { model }: PopupHost): string {
  const { parts, isTwelveHour } = model.layout;
  const at = (name: string) =>
    parts.findIndex((part) => "name" in part && part.name === name);
  const { isPadded } = parts[at("hour")] as { isPadded: boolean };
  const number = String(isTwelveHour ? hour % 12 || 12 : hour).padStart(
    isPadded ? 2 : 1,
    "0",
  );
  if (!isTwelveHour) {
    return number;
  }
  const word = periodWord(model.preferences.language, hour);
  const period = at("dayPeriod");
  const between = parts[period + 1];
  if (period > at("hour")) {
    return `${number} ${word}`;
  }
  return `${word}${between && "literal" in between ? between.literal : ""}${number}`;
}

/** Every hour and each fifth minute; the field keeps the keyboard. */
export class TimeList implements PopupView {
  readonly element: HTMLElement;
  private readonly hours: HTMLElement;
  private readonly minutes: HTMLElement;

  constructor(private readonly host: PopupHost) {
    const page = host.field.ownerDocument;
    this.element = make(page, "div", "date-popup date-times");
    // Hours then minutes, as a time reads, whatever the field's direction.
    this.element.dir = "ltr";
    this.element.setAttribute("role", "dialog");
    this.element.setAttribute("aria-label", t("Choose time"));
    this.hours = this.column(
      t("Hour"),
      HOURS.map((hour) => this.option(hour, hourLabel(hour, host), "hour")),
    );
    this.minutes = this.column(
      t("Minute"),
      MINUTES.map((minute) =>
        this.option(minute, String(minute).padStart(2, "0"), "minute"),
      ),
    );
    this.element.append(this.hours, this.minutes);
  }

  private column(label: string, options: HTMLElement[]): HTMLElement {
    const column = make(this.element.ownerDocument, "div", "date-times-column");
    column.dir = this.host.model.layout.isRightToLeft ? "rtl" : "ltr";
    column.setAttribute("role", "listbox");
    column.setAttribute("aria-label", label);
    column.append(...options);
    return column;
  }

  private option(
    value: number,
    text: string,
    unit: "hour" | "minute",
  ): HTMLElement {
    const option = button(this.element.ownerDocument, "date-time", () => {
      const { model } = this.host;
      if (unit === "hour") {
        this.host.change(() => model.pickHour(value));
      } else {
        this.host.change(() => model.pickMinute(value));
        this.host.close();
      }
    });
    option.setAttribute("role", "option");
    option.tabIndex = -1;
    option.textContent = text;
    option.dataset.value = String(value);
    return option;
  }

  refresh(): void {
    const { model } = this.host;
    const now = new Date();
    const hour = model.hourOfDay;
    const { minute } = model.draft;
    this.mark(this.hours, hour, hour ?? now.getHours());
    this.mark(this.minutes, minute, nearestRow(minute ?? now.getMinutes()));
  }

  /** Mark the field's value, and bring the row `centred` to the middle. */
  private mark(
    column: HTMLElement,
    value: number | undefined,
    centred: number,
  ): void {
    for (const option of column.children as HTMLCollectionOf<HTMLElement>) {
      const number = Number(option.dataset.value);
      option.setAttribute("aria-selected", String(number === value));
      if (number === centred) {
        const top = option.offsetTop - column.offsetTop;
        column.scrollTop =
          top - (column.clientHeight - option.offsetHeight) / 2;
      }
    }
  }
}
