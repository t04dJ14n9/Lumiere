// Date fields in a document: what only shows once focus, events and a redraw of
// the sheet meet the field.
import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import type { DatePreferences } from "../../../src/markdown/properties/dates/preferences";
import type { PropertyContext } from "../../../src/plugins/properties/context";
import { bindPropertyFields } from "../../../src/plugins/properties/fields";
import {
  propertyMarkup,
  reconcileProperties,
  rememberPropertyRows,
} from "../../../src/plugins/properties/sheet";

const NOTE = "---\ndue: 2024-05-02\nat: 2024-05-02T21:37:00\n---\n";

/** A sheet of `NOTE` in its own document, its fields bound. */
async function inPage(
  run: (page: ReturnType<typeof sheet>) => Promise<void> | void,
): Promise<void> {
  const { window } = new JSDOM("", { pretendToBeVisual: true });
  const { document, Element, HTMLElement, Event, FocusEvent } = window;
  const globals = {
    window,
    document,
    Element,
    HTMLElement,
    Event,
    FocusEvent,
    HTMLInputElement: window.HTMLInputElement,
    HTMLTextAreaElement: window.HTMLTextAreaElement,
    MutationObserver: window.MutationObserver,
    AbortController: window.AbortController,
    getComputedStyle: window.getComputedStyle,
    requestAnimationFrame: window.requestAnimationFrame,
    cancelAnimationFrame: window.cancelAnimationFrame,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  };
  const previous = Object.keys(globals).map(
    (name) =>
      [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  // jsdom has neither popovers nor layout.
  window.HTMLElement.prototype.showPopover = () => {};
  try {
    await run(sheet(window));
  } finally {
    for (const [name, descriptor] of previous) {
      if (descriptor) {
        Object.defineProperty(globalThis, name, descriptor);
      } else {
        Reflect.deleteProperty(globalThis, name);
      }
    }
    window.close();
  }
}

function sheet(window: JSDOM["window"]) {
  const document = window.document;
  const state = {
    note: NOTE,
    writes: [] as unknown[],
    preferences: {
      dateFormat: "default",
      firstDayOfWeek: "default",
      use24HourTime: "default",
      locale: "en-US",
      language: "en",
    } as DatePreferences,
  };
  const container = document.createElement("div");
  const elsewhere = document.createElement("button");
  document.body.append(container, elsewhere);
  const context: PropertyContext = {
    source: "current",
    copy() {},
    openMenu: () => () => {},
    datePreferences: () => state.preferences,
    propertyEditor: {
      source: "current",
      currentSource: () => state.note,
      set: (_header, key, value) => {
        state.writes.push(value);
        state.note = state.note.replace(
          new RegExp(`^${key}: .*$`, "m"),
          `${key}: ${String(value)}`,
        );
        reconcileProperties(container, state.note, context);
        return true;
      },
    },
  };
  container.innerHTML = propertyMarkup(state.note, context, true);
  rememberPropertyRows(container);
  bindPropertyFields(container, state.note, context);
  const field = (key: string) =>
    container.querySelector<HTMLElement>(
      `[data-date-field][data-property-input="${key}"]`,
    )!;
  const segment = (key: string, name: string) =>
    field(key).querySelector<HTMLElement>(`[data-segment="${name}"]`)!;
  const key = (value: string, init: KeyboardEventInit = {}) => {
    const event = new window.KeyboardEvent("keydown", {
      key: value,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    document.activeElement!.dispatchEvent(event);
    return event;
  };
  return {
    window,
    document,
    state,
    field,
    segment,
    key,
    type: (text: string) => [...text].forEach((char) => key(char)),
    /** The note as it is changed outside the sheet. */
    change(note: string) {
      state.note = note;
      reconcileProperties(container, note, context);
    },
    async leave() {
      elsewhere.focus();
      await new Promise((resolve) => setTimeout(resolve));
    },
  };
}

const text = (field: HTMLElement) =>
  [...field.querySelectorAll(":scope > span:not([hidden])")]
    .map((part) => part.textContent)
    .join("");

test("a date field shows the note's value once left, however it changed while in use", async () => {
  await inPage(async (page) => {
    page.segment("due", "day").focus();
    page.type("25");
    page
      .field("due")
      .dispatchEvent(new Event("property-commit", { cancelable: true }));
    assert.match(page.state.note, /due: 2024-05-25/);
    // Undone elsewhere: the note reads as it did when the row was drawn.
    page.change(NOTE);
    assert.equal(text(page.field("due")), "5/25/2024", "kept while in use");
    await page.leave();
    assert.equal(text(page.field("due")), "5/2/2024");
    assert.equal(page.state.writes.length, 1);
  });
});

test("the next calendar opened follows each change of the first day of the week", async () => {
  await inPage(async (page) => {
    const firstColumn = async () => {
      page
        .segment("due", "day")
        .dispatchEvent(
          new page.window.MouseEvent("mousedown", { bubbles: true }),
        );
      let header: Element | null = null;
      for (let turn = 0; turn < 200 && !header; turn++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        header = page.field("due").querySelector("[role=columnheader]");
      }
      const name = header?.getAttribute("aria-label");
      await page.leave();
      return name;
    };
    const names = [];
    for (const firstDayOfWeek of ["wednesday", "friday", "monday"] as const) {
      page.state.preferences = { ...page.state.preferences, firstDayOfWeek };
      names.push(await firstColumn());
    }
    assert.deepEqual(names, ["Wednesday", "Friday", "Monday"]);
  });
});

test("a refused paste is marked invalid until the next change", async () => {
  await inPage((page) => {
    const day = page.segment("due", "day");
    day.focus();
    const paste = new page.window.Event("paste", {
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(paste, "clipboardData", {
      value: { getData: () => "nonsense" },
    });
    day.dispatchEvent(paste);
    assert.equal(day.getAttribute("aria-invalid"), "true");
    page.key("ArrowUp");
    assert.equal(day.getAttribute("aria-invalid"), null);
  });
});

test("Ctrl or Cmd with a caret key stays in the field and writes nothing", async () => {
  await inPage((page) => {
    page.segment("due", "day").focus();
    page.type("25");
    for (const value of ["ArrowLeft", "ArrowRight", "ArrowUp", "Home", "End"]) {
      for (const held of [{ ctrlKey: true }, { metaKey: true }]) {
        assert.equal(page.key(value, held).defaultPrevented, true, value);
      }
    }
    assert.deepEqual(page.state.writes, []);
    // With Alt too it is the app's (switching tabs): the value goes in first.
    page.key("ArrowRight", { metaKey: true, altKey: true });
    assert.deepEqual(page.state.writes, ["2024-05-25"]);
  });
});

test("Left and Right follow a wrapped field line by line", async () => {
  await inPage((page) => {
    // Two lines, the time under the date.
    const boxes: Record<string, [number, number]> = {
      month: [0, 0],
      day: [20, 0],
      year: [40, 0],
      hour: [0, 20],
      minute: [20, 20],
      dayPeriod: [40, 20],
    };
    for (const [name, [left, top]] of Object.entries(boxes)) {
      page.segment("at", name).getBoundingClientRect = () =>
        ({ left, top, height: 16 }) as DOMRect;
    }
    page.segment("at", "second").getBoundingClientRect = () =>
      ({ left: 0, top: 0, height: 0 }) as DOMRect;
    page.segment("at", "month").focus();
    const visited = (value: string) =>
      Array.from({ length: 6 }, () => {
        page.key(value);
        return (page.document.activeElement as HTMLElement).dataset.segment;
      });
    assert.deepEqual(visited("ArrowRight"), [
      "day",
      "year",
      "hour",
      "minute",
      "dayPeriod",
      "dayPeriod",
    ]);
    assert.deepEqual(visited("ArrowLeft"), [
      "minute",
      "hour",
      "year",
      "day",
      "month",
      "month",
    ]);
  });
});

/** Open the popup of a segment, and wait for its code to load. */
async function popup(
  page: ReturnType<typeof sheet>,
  key: string,
  name: string,
): Promise<HTMLElement> {
  page
    .segment(key, name)
    .dispatchEvent(
      new page.window.MouseEvent("mousedown", { bubbles: true, button: 0 }),
    );
  let element: HTMLElement | null = null;
  for (let turn = 0; turn < 200 && !element; turn++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    element = page.field(key).querySelector<HTMLElement>("[role=dialog]");
  }
  return element!;
}

test("a date typed over the whole selection keeps its first digits", async () => {
  await inPage((page) => {
    page.segment("due", "year").focus();
    page.key("a", { ctrlKey: true });
    page.type("12312024");
    assert.equal(text(page.field("due")), "12/31/2024");
  });
});

test("full-width letters from an input method set AM or PM", async () => {
  await inPage((page) => {
    const period = page.segment("at", "dayPeriod");
    period.focus();
    for (const [data, expected] of [
      ["ａ", "AM"],
      ["ｐ", "PM"],
    ]) {
      period.dispatchEvent(
        new page.window.CompositionEvent("compositionend", {
          data: data!,
          bubbles: true,
        }),
      );
      assert.equal(period.textContent, expected);
    }
  });
});

test("the letters left of a half-typed segment are set apart from the digits", async () => {
  await inPage((page) => {
    const year = page.segment("due", "year");
    year.focus();
    page.type("20");
    const unfilled = year.querySelector(".date-unfilled")!;
    assert.equal(unfilled.textContent, "YY");
    assert.equal(unfilled.getAttribute("aria-hidden"), "true");
    assert.equal(year.textContent, "YY20");
    assert.equal(year.getAttribute("aria-valuetext"), "20");
    page.type("24");
    assert.equal(year.innerHTML, "2024");
  });
});

test("the calendar's month stays until the field's date changes", async () => {
  await inPage(async (page) => {
    const calendar = await popup(page, "due", "day");
    const title = () =>
      calendar.querySelector(".date-calendar-title")!.textContent;
    calendar.querySelector<HTMLElement>('[data-months="1"]')!.click();
    page.key("ArrowRight");
    assert.equal(title(), "June 2024");
    await popup(page, "due", "month");
    assert.equal(title(), "June 2024");
    page.key("ArrowUp");
    assert.equal(title(), "June 2024", "the month is now June");
    page.key("ArrowUp");
    assert.equal(title(), "July 2024");
    await page.leave();
  });
});

test("the time list brings the nearest five minutes and the hour to the middle", async () => {
  await inPage(async (page) => {
    // jsdom lays nothing out: each row is 10px down from the one above.
    Object.defineProperties(page.window.HTMLElement.prototype, {
      offsetTop: {
        get(this: HTMLElement) {
          return this.matches(".date-time")
            ? 10 * [...this.parentElement!.children].indexOf(this)
            : 0;
        },
      },
      offsetHeight: { get: () => 0 },
      clientHeight: { get: () => 0 },
    });
    const list = await popup(page, "at", "minute");
    const [hours, minutes] = [
      ...list.querySelectorAll<HTMLElement>("[role=listbox]"),
    ];
    const selected = () =>
      [...list.querySelectorAll("[aria-selected=true]")].map(
        (option) => option.textContent,
      );
    // 21:37 opens around 35, marking no minute.
    assert.deepEqual([hours!.scrollTop, minutes!.scrollTop], [210, 70]);
    assert.deepEqual(selected(), ["9 PM"]);
    page.type("58");
    page.key("ArrowLeft");
    assert.equal(minutes!.scrollTop, 110, "55 is the last row");
    // Scrolled by the reader, a step of the hour brings the row back.
    hours!.scrollTop = 0;
    page.key("ArrowLeft");
    page.key("ArrowUp");
    assert.equal(hours!.scrollTop, 220);
    await page.leave();
  });
});

test("a mirrored time list keeps the hours on the left", async () => {
  await inPage(async (page) => {
    page.state.preferences = { ...page.state.preferences, locale: "he-IL" };
    page.change(NOTE.replace("21:37", "21:35"));
    const list = await popup(page, "at", "minute");
    assert.equal(list.dir, "ltr");
    assert.deepEqual(
      [...list.querySelectorAll<HTMLElement>("[role=listbox]")].map(
        (column) => column.dir,
      ),
      ["rtl", "rtl"],
    );
    await page.leave();
  });
});
