import {
  addMonths,
  firstWeekday,
  monthCells,
  movedDay,
  sameDay,
  utc,
  type Day,
} from "../../markdown/properties/dates/calendar";
import { isRightToLeft } from "../../markdown/properties/dates/layout";
import { isPossibleDate } from "../../markdown/properties/dates/value";
import { propertyFlairIcon } from "../../webview/ui/icons";
import { button, make } from "./date-popup-dom";
import type { PopupHost, PopupView } from "./date-popup";
import { t } from "@workshop/l10n";

function format(
  language: string,
  options: Intl.DateTimeFormatOptions,
): (day: Day) => string {
  const formatter = new Intl.DateTimeFormat(language, {
    calendar: "gregory",
    numberingSystem: "latn",
    timeZone: "UTC",
    ...options,
  });
  return (day) => formatter.format(utc(day));
}

/** A month of days, with its own keys once focus is on one. */
export class Calendar implements PopupView {
  readonly element: HTMLElement;
  private readonly title: HTMLElement;
  private readonly month: HTMLElement;
  private readonly days: HTMLButtonElement[] = [];
  private readonly arrows: HTMLButtonElement[];
  private readonly footer: HTMLButtonElement[];
  private readonly isRightToLeft: boolean;
  private readonly firstDay: number;
  /** The day the month shown and the keyboard stand on. */
  private current: Day;
  private picked: Day | undefined;

  constructor(private readonly host: PopupHost) {
    const { preferences } = host.model;
    const page = host.field.ownerDocument;
    this.isRightToLeft = isRightToLeft(preferences.language);
    this.firstDay = firstWeekday(host.preferences);
    this.current = today();
    this.element = make(page, "div", "date-popup date-calendar");
    this.element.dir = this.isRightToLeft ? "rtl" : "ltr";
    this.element.setAttribute("role", "dialog");
    this.element.setAttribute("aria-label", t("Choose date"));
    this.title = make(page, "span", "date-calendar-title");
    this.arrows = [
      this.arrow(-1, t("Previous month")),
      this.arrow(1, t("Next month")),
    ];
    this.footer = this.footerButtons();
    const header = make(page, "div", "date-calendar-header");
    header.append(this.title, ...this.arrows);
    const foot = make(page, "div", "date-calendar-footer");
    foot.append(...this.footer);
    this.month = this.grid();
    this.element.append(header, this.month, foot);
    this.element.addEventListener("keydown", (event) => this.keyDown(event));
  }

  private arrow(months: number, label: string): HTMLButtonElement {
    const arrow = button(
      this.element.ownerDocument,
      "date-calendar-arrow",
      () => this.show(addMonths(this.current, months)),
    );
    arrow.setAttribute("aria-label", label);
    arrow.innerHTML = propertyFlairIcon("collapse");
    arrow.dataset.months = String(months);
    return arrow;
  }

  private footerButtons(): HTMLButtonElement[] {
    const { model } = this.host;
    const page = this.element.ownerDocument;
    const clear = button(page, "date-calendar-clear", () => {
      this.host.change(() => model.clear());
      this.host.close();
    });
    clear.textContent = t("Clear");
    const now = button(page, "date-calendar-today", () => {
      this.host.change(() => model.pickToday());
      this.host.close();
    });
    now.textContent = model.kind === "date" ? t("Today") : t("Now");
    return [clear, now];
  }

  /** Weekday names, then always six weeks. */
  private grid(): HTMLElement {
    const page = this.element.ownerDocument;
    const { language } = this.host.model.preferences;
    const narrow = format(language, { weekday: "narrow" });
    const long = format(language, { weekday: "long" });
    const grid = make(page, "div", "date-calendar-grid");
    grid.setAttribute("role", "grid");
    const names = make(page, "div", "date-calendar-week");
    names.setAttribute("role", "row");
    for (let column = 0; column < 7; column++) {
      // 1 September 2024 was a Sunday.
      const day = { year: 2024, month: 9, day: 1 + this.firstDay + column };
      const name = make(page, "span", "date-calendar-weekday");
      name.setAttribute("role", "columnheader");
      name.setAttribute("aria-label", long(day));
      name.textContent = narrow(day);
      names.append(name);
    }
    grid.append(names);
    for (let week = 0; week < 6; week++) {
      const row = make(page, "div", "date-calendar-week");
      row.setAttribute("role", "row");
      for (let column = 0; column < 7; column++) {
        const cell = button(page, "date-calendar-day", () => this.pick(cell));
        cell.setAttribute("role", "gridcell");
        cell.tabIndex = -1;
        this.days.push(cell);
        row.append(cell);
      }
      grid.append(row);
    }
    return grid;
  }

  private pick(cell: HTMLButtonElement): void {
    const [year, month, day] = JSON.parse(cell.dataset.day!) as number[];
    this.host.change(() => this.host.model.pickDay(year!, month!, day!));
    this.host.close();
  }

  refresh(): void {
    const { draft } = this.host.model;
    const picked = isPossibleDate(draft)
      ? { year: draft.year!, month: draft.month!, day: draft.day! }
      : undefined;
    // Only another date moves the month: else it stays where the chevrons went.
    if (picked && !(this.picked && sameDay(picked, this.picked))) {
      this.current = picked;
    }
    this.picked = picked;
    this.draw();
  }

  private show(day: Day | undefined): void {
    if (day) {
      this.current = day;
      this.draw();
    }
  }

  private draw(): void {
    const { language } = this.host.model.preferences;
    const { year, month } = this.current;
    this.title.textContent = format(language, {
      month: "long",
      year: "numeric",
    })(this.current);
    this.month.setAttribute("aria-label", this.title.textContent);
    const label = format(language, { dateStyle: "full" });
    const now = today();
    monthCells(year, month, this.firstDay).forEach((day, index) => {
      const cell = this.days[index]!;
      cell.disabled = !day;
      cell.textContent = day ? String(day.day) : "";
      if (!day) {
        return;
      }
      cell.dataset.day = JSON.stringify([day.year, day.month, day.day]);
      cell.setAttribute("aria-label", label(day));
      cell.classList.toggle("is-outside", day.isOutside);
      cell.setAttribute(
        "aria-selected",
        String(!!this.picked && sameDay(day, this.picked)),
      );
      if (sameDay(day, now)) {
        cell.setAttribute("aria-current", "date");
      } else {
        cell.removeAttribute("aria-current");
      }
    });
    this.arrows.forEach((arrow) => {
      arrow.disabled = !addMonths(this.current, Number(arrow.dataset.months));
    });
  }

  private currentCell(): HTMLButtonElement {
    const key = JSON.stringify([
      this.current.year,
      this.current.month,
      this.current.day,
    ]);
    return this.days.find((cell) => cell.dataset.day === key)!;
  }

  focus(): void {
    this.currentCell().focus({ preventScroll: true });
  }

  private keyDown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    // The row and the property's draft have keys of their own.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      this.host.close();
    } else if (event.key === "Tab") {
      event.preventDefault();
      this.cycle(event);
    } else if (this.days.includes(event.target as HTMLButtonElement)) {
      this.moveDay(event);
    }
  }

  /** Previous, next, the current day, Clear, Today. */
  private cycle({ target, shiftKey }: KeyboardEvent): void {
    const stops = [...this.arrows, this.currentCell(), ...this.footer].filter(
      (stop) => !stop.disabled,
    );
    const at = stops.indexOf(target as HTMLButtonElement);
    stops[(at + (shiftKey ? -1 : 1) + stops.length) % stops.length]!.focus();
  }

  private moveDay(event: KeyboardEvent): void {
    const day = movedDay(this.current, event, {
      firstDay: this.firstDay,
      isRightToLeft: this.isRightToLeft,
    });
    if (day) {
      this.show(day);
      this.focus();
    }
    if (day || /^(Arrow|Page|Home|End)/.test(event.key)) {
      event.preventDefault();
    }
  }
}

function today(): Day {
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  };
}
