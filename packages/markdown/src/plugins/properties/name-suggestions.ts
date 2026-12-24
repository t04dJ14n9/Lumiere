import { validPropertyName } from "../../markdown/properties/types";
import { t } from "@workshop/l10n";
import { SuggestionPopup } from "./suggestion-popup";

export function propertyNameSuggestions(
  names: readonly string[],
  query: string,
): string[] {
  const text = query.trim().toLowerCase();
  return [...new Set(names.filter(validPropertyName))]
    .filter((name) => name.toLowerCase().includes(text))
    .sort((left, right) => {
      const prefix =
        Number(right.toLowerCase().startsWith(text)) -
        Number(left.toLowerCase().startsWith(text));
      return prefix || left.localeCompare(right);
    })
    .slice(0, 50);
}

/** Suggestions belong to one pending row, never to the document or another panel. */
export class PropertyNameSuggestions {
  private names: readonly string[] = [];
  private choices: string[] = [];
  /** The arrows moved to a row, so Tab and a save take it too. */
  private isChosen = false;
  private readonly popup: SuggestionPopup;

  constructor(
    private readonly input: HTMLInputElement,
    accept: () => void,
    /** Escape dismisses the unfinished draft (BH-008), not only the list. */
    private readonly onEscape?: () => void,
  ) {
    this.popup = new SuggestionPopup(input, input.parentElement!, {
      label: t("Vault property names"),
      idPrefix: "property-names",
      pick: (index) => {
        this.popup.selected = index;
        input.value = this.choices[index]!;
        accept();
      },
    });
    input.addEventListener("input", () => this.filter());
    input.addEventListener("focus", () => this.render(this.popup.selected));
    input.addEventListener("blur", () => this.hide());
    // Do not stopPropagation: form capture/bubble also dismisses the draft row.
    input.addEventListener("keydown", (event) => {
      if (event.isComposing || event.key !== "Escape" || !this.onEscape) {
        return;
      }
      event.preventDefault();
      // Do not stopPropagation — form capture also dismisses; either path may win.
      this.onEscape();
    });
  }

  receive(names: readonly string[]): void {
    if (!this.input.isConnected) {
      return;
    }
    this.names = names;
    this.filter();
  }

  /** The highlighted suggestion, which Enter accepts. */
  name(): string {
    return this.input.value.trim()
      ? (this.choices[this.popup.selected] ?? this.input.value.trim())
      : "";
  }

  /** What Tab and a save keep: the typed text unless the arrows chose a row. */
  keptName(): string {
    return this.isChosen ? this.name() : this.input.value.trim();
  }

  move(direction: number): void {
    if (!this.choices.length) {
      return;
    }
    this.isChosen = true;
    this.popup.move(direction);
  }

  hide(): void {
    this.popup.hide();
  }

  private filter(): void {
    this.choices = propertyNameSuggestions(this.names, this.input.value);
    this.isChosen = false;
    this.render(0);
  }

  private render(selected: number): void {
    this.popup.show(
      this.choices.map((label) => ({ label })),
      Math.max(0, selected),
    );
  }
}
