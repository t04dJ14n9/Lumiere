import { SuggestionPopup, type PopupRow } from "./suggestion-popup";
import { caretOffset, inputText, setCaret, setInputText } from "./value-input";
import { t } from "@workshop/l10n";

export interface ValueChoice extends PopupRow {
  /** The field's text once taken, and where the caret goes (else its end). */
  text: string;
  caret?: number;
  /** What Tab types without committing; absent, Tab takes like Enter. */
  completion?: { text: string; caret: number };
}

export interface ValueChoices {
  choices: readonly ValueChoice[];
  /** The row typing highlights, or -1 to leave Enter to the typed text. */
  selected: number;
}

/** What one focus of a field offers; made again at the next focus. */
export type ValueLookup = (
  text: string,
  caret: number,
) => Promise<ValueChoices>;

interface Field {
  lookup(): ValueLookup;
  /** Commit what was taken, as Enter does in this field. */
  commit(): void;
}

/** Binds the list to a field. Nothing is made or asked for before its first focus. */
export function bindValueSuggestions(input: HTMLElement, field: Field): void {
  const list = new ValueSuggestions(input, field);
  input.addEventListener("focus", () => list.open());
  input.addEventListener("input", () => list.filter());
  input.addEventListener("blur", () => list.close());
  // Ahead of the field's own keys, which must yield to an open list.
  input.addEventListener("keydown", (event) => list.keyDown(event), true);
}

class ValueSuggestions {
  private popup: SuggestionPopup | undefined;
  private lookup: ValueLookup | undefined;
  private choices: readonly ValueChoice[] = [];
  private request = 0;
  /** The rows shown answer older text than the field holds. */
  private isStale = false;
  private isTaking = false;

  constructor(
    private readonly input: HTMLElement,
    private readonly field: Field,
  ) {}

  open(): void {
    this.lookup = this.field.lookup();
    void this.ask(true);
  }

  filter(): void {
    if (this.lookup && !this.isTaking) {
      void this.ask(false);
    }
  }

  close(): void {
    this.request++;
    this.popup?.hide();
  }

  keyDown(event: KeyboardEvent): void {
    if (event.isComposing) {
      return;
    }
    if (!this.popup?.isOpen) {
      // An answer still on its way must not open over what Enter committed.
      if (event.key === "Enter" || event.key === "Escape") {
        this.request++;
      }
      return;
    }
    if (this.handles(event)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }

  /** Whether the open list used the key up. */
  private handles(event: KeyboardEvent): boolean {
    const popup = this.popup!;
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return false;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      popup.move(event.key === "ArrowDown" ? 1 : -1);
      return true;
    }
    if (event.key === "Escape") {
      this.close();
      return true;
    }
    return (event.key === "Enter" || event.key === "Tab") && this.accept(event);
  }

  /** Enter or Tab on the list: false leaves the key to the field. */
  private accept(event: KeyboardEvent): boolean {
    const choice = this.isStale
      ? undefined
      : this.choices[this.popup!.selected];
    this.close();
    if (!choice || (event.key === "Tab" && event.shiftKey)) {
      return false;
    }
    if (event.key === "Enter" && event.shiftKey) {
      // As in Obsidian: keep what was typed.
      this.field.commit();
    } else {
      this.take(choice, event.key === "Tab");
    }
    return true;
  }

  private take(choice: ValueChoice, isTab: boolean): void {
    const completion = isTab ? choice.completion : undefined;
    const { text, caret = text.length } = completion ?? choice;
    this.close();
    // Taking what the field holds is no edit: it must not rewrite the YAML.
    if (text !== inputText(this.input)) {
      setInputText(this.input, text);
      setCaret(this.input, caret);
      // What Tab only typed is asked about again, so Enter can still finish it.
      this.isTaking = !completion;
      this.input.dispatchEvent(new Event("input"));
      this.isTaking = false;
    } else if (completion) {
      this.filter();
    }
    if (!completion) {
      this.field.commit();
    }
  }

  private async ask(isFocus: boolean): Promise<void> {
    const request = ++this.request;
    const text = inputText(this.input);
    this.isStale = true;
    const answer = await this.lookup!(text, caretOffset(this.input)).catch(
      () => undefined,
    );
    if (request !== this.request || !this.input.isConnected) {
      return;
    }
    this.isStale = false;
    this.choices = answer?.choices ?? [];
    // On focus only the field's own value is highlighted, so that Enter
    // alone never replaces it with a longer one.
    const selected = isFocus
      ? this.choices.findIndex((choice) => choice.text === text)
      : (answer?.selected ?? -1);
    if (!this.popup && !this.choices.length) {
      return;
    }
    this.popup ??= this.createPopup();
    this.popup.show(this.choices, selected);
  }

  private createPopup(): SuggestionPopup {
    const row = this.input.closest<HTMLElement>("[data-property-row]");
    const popup = new SuggestionPopup(
      this.input,
      row ?? this.input.parentElement!,
      {
        label: t("Property value suggestions"),
        idPrefix: "property-values",
        pick: (index) => this.take(this.choices[index]!, false),
      },
    );
    popup.left =
      this.input.closest<HTMLElement>(".metadata-property-value")?.offsetLeft ??
      0;
    return popup;
  }
}
