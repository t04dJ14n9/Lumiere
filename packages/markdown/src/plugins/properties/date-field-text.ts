import type { DateFieldModel } from "../../markdown/properties/dates/field";

/** What typing and the clipboard do to a date field. */
export interface DateTextTarget {
  model: DateFieldModel;
  /** Change the value and show it, unless the note is read-only. */
  change(action: () => void): void;
  paint(): void;
  /** Whether the last paste was refused. */
  reject(isRejected: boolean): void;
}

/**
 * Text reaches the model and never the segments, whether typed, composed,
 * pasted or copied.
 */
export function registerDateText(
  field: HTMLElement,
  target: DateTextTarget,
): void {
  registerTyping(field, target);
  registerClipboard(field, target);
}

function registerTyping(
  field: HTMLElement,
  { model, change, paint }: DateTextTarget,
): void {
  const type = (text: string) =>
    change(() => {
      // An input method may hand over full-width letters and signs.
      for (const char of text.normalize("NFKC")) {
        model.type(char);
      }
    });
  field.addEventListener("beforeinput", (event) => {
    // Composition cannot be cancelled: compositionend takes its text.
    if (event.inputType.includes("Composition")) {
      return;
    }
    event.preventDefault();
    if (event.inputType === "insertText" && event.data) {
      type(event.data);
    } else if (event.inputType === "deleteContentBackward") {
      change(() => model.erase(false));
    }
  });
  field.addEventListener("compositionend", (event) => {
    type(event.data);
    paint();
  });
  // What an input method writes into a segment is no edit of the draft.
  field.addEventListener("input", (event) => {
    if (event.target !== field) {
      event.stopImmediatePropagation();
    }
  });
}

function registerClipboard(
  field: HTMLElement,
  { model, change, reject }: DateTextTarget,
): void {
  field.addEventListener("copy", (event) => {
    if (model.copyText) {
      event.preventDefault();
      event.stopPropagation();
      event.clipboardData?.setData("text/plain", model.copyText);
    }
  });
  field.addEventListener("cut", (event) => event.preventDefault());
  field.addEventListener("paste", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const text = event.clipboardData?.getData("text/plain") ?? "";
    change(() => reject(!model.paste(text)));
  });
}
