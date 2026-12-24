export interface PopupRow {
  label: string;
  detail?: string | undefined;
}

/** The list under a property field; its owner decides what it offers. */
export class SuggestionPopup {
  private readonly popup: HTMLElement;
  private rows: readonly PopupRow[] = [];
  /** The highlighted row, or -1 for none. */
  selected = -1;

  constructor(
    private readonly input: HTMLElement,
    parent: HTMLElement,
    private readonly options: {
      label: string;
      idPrefix: string;
      pick(index: number): void;
    },
  ) {
    this.popup = input.ownerDocument.createElement("div");
    this.popup.className = "property-name-suggestions";
    this.popup.setAttribute("role", "listbox");
    this.popup.setAttribute("aria-label", options.label);
    this.popup.id = `${options.idPrefix}-${crypto.getRandomValues(new Uint32Array(1))[0]}`;
    input.setAttribute("aria-controls", this.popup.id);
    parent.append(this.popup);
    this.hide();
  }

  get isOpen(): boolean {
    return !this.popup.hidden;
  }

  set left(pixels: number) {
    this.popup.style.left = `${pixels}px`;
  }

  show(rows: readonly PopupRow[], selected: number): void {
    this.rows = rows;
    this.selected = selected;
    this.render();
  }

  move(direction: number): void {
    const { length } = this.rows;
    if (this.selected < 0) {
      this.selected = direction > 0 ? 0 : length - 1;
    } else {
      this.selected = (this.selected + direction + length) % length;
    }
    this.render();
  }

  hide(): void {
    this.popup.hidden = true;
    this.input.setAttribute("aria-expanded", "false");
    this.input.removeAttribute("aria-activedescendant");
  }

  private render(): void {
    this.popup.replaceChildren();
    this.popup.hidden =
      !this.rows.length ||
      this.input.ownerDocument.activeElement !== this.input;
    this.input.setAttribute("aria-expanded", String(!this.popup.hidden));
    this.input.removeAttribute("aria-activedescendant");
    this.rows.forEach(({ label, detail }, index) => {
      const option = this.input.ownerDocument.createElement("div");
      option.id = `${this.popup.id}-${index}`;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(index === this.selected));
      option.textContent = label;
      if (detail) {
        const note = this.input.ownerDocument.createElement("span");
        note.className = "property-suggestion-detail";
        note.textContent = detail;
        option.append(note);
      }
      // Keeps focus in the field, whose blur would commit what is typed.
      option.addEventListener("mousedown", (event) => {
        event.preventDefault();
        this.options.pick(index);
      });
      this.popup.append(option);
    });
    const active = this.popup.children[this.selected];
    if (active && !this.popup.hidden) {
      this.input.setAttribute("aria-activedescendant", active.id);
      active.scrollIntoView?.({ block: "nearest" });
    }
  }
}
