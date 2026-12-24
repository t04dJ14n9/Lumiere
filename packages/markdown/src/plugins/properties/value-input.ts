import { paintCode } from "./code-box";

/** Both native typed controls and editable text share draft/focus operations. */
export function isNativeInput(
  input: HTMLElement,
): input is HTMLInputElement | HTMLTextAreaElement {
  return input.tagName === "INPUT" || input.tagName === "TEXTAREA";
}

/** A segmented date field (date-field.ts): its stored text is in `data-value`. */
export function isDateField(input: HTMLElement): boolean {
  return input.dataset?.dateField !== undefined;
}

export function inputText(input: HTMLElement): string {
  if (isNativeInput(input)) {
    return input.value;
  }
  return isDateField(input)
    ? (input.dataset.value ?? "")
    : (input.textContent ?? "");
}

export function setInputText(input: HTMLElement, text: string): void {
  if (isNativeInput(input)) {
    input.value = text;
    paintCode(input);
  } else if (isDateField(input)) {
    input.dataset.value = text;
    input.dispatchEvent(new Event("property-value"));
  } else {
    input.textContent = text;
  }
}

export function setInputValidity(input: HTMLElement, message: string): void {
  if (isNativeInput(input)) {
    input.setCustomValidity(message);
    return;
  }
  if (message) {
    input.setAttribute("aria-invalid", "true");
  } else {
    input.removeAttribute("aria-invalid");
  }
  input.title = message;
}

export function setInputEditable(
  input: HTMLElement,
  isEditable: boolean,
): void {
  if (isNativeInput(input)) {
    input.disabled = !isEditable;
  } else if (isDateField(input)) {
    input
      .querySelectorAll<HTMLElement>("[data-segment]")
      .forEach((segment) => (segment.contentEditable = String(isEditable)));
  } else {
    input.contentEditable = String(isEditable);
  }
}

export function reportInputValidity(input: HTMLElement): void {
  if (isNativeInput(input)) {
    input.reportValidity();
  } else if (isDateField(input)) {
    // No bubble of the browser's for it: the sheet's message line says it.
    const message = input
      .closest(".properties")
      ?.querySelector(".property-message");
    if (message) {
      message.textContent = input.title;
    }
  }
}

export function focusInput(
  input: HTMLElement,
  selection: "start" | "end" | "all" = "start",
): void {
  if (isDateField(input)) {
    input
      .querySelector<HTMLElement>("[data-segment]")
      ?.focus({ preventScroll: true });
    return;
  }
  input.focus({ preventScroll: true });
  if (isNativeInput(input)) {
    if (input instanceof HTMLTextAreaElement || input.type === "text") {
      input.setSelectionRange(
        selection === "end" ? input.value.length : 0,
        selection === "start" ? 0 : input.value.length,
      );
    }
    return;
  }
  const range = input.ownerDocument.createRange();
  range.selectNodeContents(input);
  if (selection !== "all") {
    range.collapse(selection === "start");
  }
  const caret = input.ownerDocument.getSelection();
  caret?.removeAllRanges();
  caret?.addRange(range);
}

/** How many characters of the field's text come before its caret. */
export function caretOffset(input: HTMLElement): number {
  if (isNativeInput(input)) {
    return input.selectionStart ?? input.value.length;
  }
  const selection = input.ownerDocument.getSelection();
  if (!selection?.focusNode || !input.contains?.(selection.focusNode)) {
    return inputText(input).length;
  }
  const before = input.ownerDocument.createRange();
  before.selectNodeContents(input);
  before.setEnd(selection.focusNode, selection.focusOffset);
  return before.toString().length;
}

/** Put the caret `offset` characters into a field holding plain text. */
export function setCaret(input: HTMLElement, offset: number): void {
  if (isNativeInput(input)) {
    input.setSelectionRange(offset, offset);
    return;
  }
  const text = input.firstChild;
  if (text) {
    input.ownerDocument.getSelection()?.collapse(text, offset);
  }
}
