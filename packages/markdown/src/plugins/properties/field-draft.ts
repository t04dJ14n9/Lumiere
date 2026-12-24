import {
  frontmatter,
  propertyInput,
  propertyYamlInput,
  settablePropertyValue,
  type PropertyValue,
} from "../../markdown/properties";
import { propertyNode } from "../../markdown/properties/edits";
import {
  jsonAsYamlDraft,
  propertyYamlSource,
} from "../../markdown/properties/yaml-draft";
import type { PropertyKind } from "../../markdown/properties/types";
import type { PropertyEditor } from "./control-edits";
import {
  codeBoxOf,
  codeProblem,
  goToCodeProblem,
  paintCode,
  reviewCodeProblem,
  showCodeProblem,
} from "./code-box";
import {
  focusInput,
  inputText,
  isDateField,
  isNativeInput,
  reportInputValidity,
  setInputEditable,
  setInputText,
  setInputValidity,
} from "./value-input";
import { bindValueSuggestions } from "./value-suggestions";
import { t } from "@workshop/l10n";

/** Parsed frontmatter snapshot shared across property field bindings. */
export type PropertyBaseline = NonNullable<ReturnType<typeof frontmatter>>;

/** Only an actual edit commits, so focusing a mismatched widget cannot erase YAML. */
export class PropertyField {
  private original: string;
  private isDirty = false;
  private readonly key: string;
  private readonly container: HTMLElement;
  private readonly input: HTMLElement;
  private readonly source: string;
  private readonly editor: PropertyEditor;
  /** The header the draft was started from. */
  private baseline: PropertyBaseline | undefined;
  /** Frontmatter bytes when editing started — reject commits if they change. */
  private expectedRaw = "";
  /** JSON snapshot of this property's value when editing started. */
  private baselineValue = "";

  constructor(options: {
    container: HTMLElement;
    input: HTMLElement;
    source: string;
    editor: PropertyEditor;
    baseline?: PropertyBaseline;
  }) {
    this.container = options.container;
    this.input = options.input;
    this.source = options.source;
    this.editor = options.editor;
    this.key = options.input.dataset.propertyInput!;
    if (options.baseline) {
      this.applyBaseline(options.baseline);
    } else {
      this.captureBaseline(options.source);
    }
    this.original = inputText(options.input);
    setInputEditable(options.input, !!options.editor);
    this.registerEvents();
    this.registerLink();
  }

  private row(): HTMLElement | null {
    return this.container.querySelector(
      `[data-property-row="${CSS.escape(this.key)}"]`,
    );
  }

  private cancel(): void {
    this.isDirty = false;
    delete this.input.dataset.propertyDirty;
    delete this.input.dataset.propertyEditing;
    setInputText(this.input, this.original);
    setInputValidity(this.input, "");
    showCodeProblem(this.input, "");
    this.closeDisplay();
    this.editor?.refresh?.();
  }

  private display(): HTMLElement | null | undefined {
    const value =
      this.input.closest?.(".metadata-property-value") ??
      this.input.parentElement;
    return value?.querySelector<HTMLElement>("[data-property-display]");
  }

  private closeDisplay(): void {
    const display = this.display();
    if (display) {
      const scrollTop = codeBoxOf(this.input)?.scrollTop;
      this.input.hidden = true;
      display.hidden = false;
      if (scrollTop !== undefined) {
        display.scrollTop = scrollTop;
      }
    }
  }

  private parsedValue(): PropertyValue | undefined {
    const kind = this.input.dataset.propertyKind ?? "text";
    const text = inputText(this.input);
    if (kind === "json") {
      try {
        const value: unknown = JSON.parse(text);
        return settablePropertyValue(value) ? value : undefined;
      } catch {
        return undefined;
      }
    }
    if (kind === "yaml") {
      return propertyYamlInput(text);
    }
    return propertyInput(kind as PropertyKind, text);
  }

  private reject(message: string): false {
    setInputValidity(this.input, message);
    // A code field says why in place; the browser's bubble would cover it.
    if (showCodeProblem(this.input, codeProblem(this.input) ?? message)) {
      goToCodeProblem(this.input);
    } else {
      reportInputValidity(this.input);
    }
    return false;
  }

  private applyBaseline(header: PropertyBaseline | undefined): void {
    this.baseline = header;
    this.expectedRaw = header?.raw ?? "";
    try {
      this.baselineValue = JSON.stringify(header?.values?.[this.key]);
    } catch {
      // Recursive aliases cannot stringify; treat as opaque until reopened.
      this.baselineValue = "cycle";
    }
  }

  private captureBaseline(
    source = this.editor?.currentSource?.() ?? this.source,
  ): void {
    this.applyBaseline(frontmatter(source));
  }

  /** This property's YAML as written, comments included. */
  private ownSource(header: PropertyBaseline | undefined): string | undefined {
    if (!header?.yaml) {
      return undefined;
    }
    const { body, document } = header.yaml;
    return propertyYamlSource(body, propertyNode(document, this.key), document);
  }

  private invalidMessage(): string {
    if (this.input.dataset.propertyKind === "json") {
      return t("Enter valid JSON for this property.");
    }
    return this.input.dataset.propertyKind === "yaml"
      ? t("Enter valid YAML for this property.")
      : t("Enter a valid value for this property type.");
  }

  private conflicted(live: PropertyBaseline | undefined): boolean {
    try {
      return JSON.stringify(live?.values?.[this.key]) !== this.baselineValue;
    } catch {
      return this.baselineValue !== "cycle";
    }
  }

  private apply(value: PropertyValue): boolean {
    this.input.dataset.propertyCommitting = "true";
    delete this.input.dataset.propertyEditing;
    try {
      let yaml: string | undefined;
      if (this.input.dataset.propertyKind === "json") {
        yaml = jsonAsYamlDraft(value);
      } else if (this.input.dataset.propertyKind === "yaml") {
        yaml = inputText(this.input);
      }
      return this.editor?.set(this.expectedRaw, this.key, value, yaml) ?? false;
    } finally {
      delete this.input.dataset.propertyCommitting;
    }
  }

  private commit(): boolean {
    if (!this.isDirty || this.input.dataset.propertyCommitting) {
      return true;
    }
    const value = this.parsedValue();
    const invalidNative =
      isNativeInput(this.input) && !this.input.checkValidity();
    if (value === undefined || invalidNative) {
      return this.reject(this.invalidMessage());
    }
    const live = frontmatter(this.editor?.currentSource?.() ?? this.source);
    // Other properties may have changed while a refused draft waited here.
    if (live && this.ownSource(live) === this.ownSource(this.baseline)) {
      this.expectedRaw = live.raw;
    }
    if (this.conflicted(live) || !this.apply(value)) {
      this.input.dataset.propertyEditing = "true";
      return this.reject(t("The property changed. Reopen it and try again."));
    }
    this.isDirty = false;
    delete this.input.dataset.propertyDirty;
    this.captureBaseline();
    this.original = inputText(this.input);
    return true;
  }

  private registerLink(): void {
    const display = this.display();
    const edit = display?.querySelector<HTMLElement>("[data-property-edit]");
    if (!edit || !display) {
      return;
    }
    edit.hidden = !this.editor;
    const selection =
      this.input.dataset.propertyKind === "yaml" ? "end" : "all";
    const openEditor = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      display.hidden = true;
      this.input.hidden = false;
      focusInput(this.input, selection);
    };
    edit.addEventListener("click", openEditor);
    if (this.editor) {
      display.addEventListener("click", (event) => {
        const interactive =
          event.target instanceof Element
            ? event.target.closest(
                "a, button, input, textarea, [contenteditable='true'], summary, [role=button]",
              )
            : null;
        if (
          !(event.target instanceof Element) ||
          (interactive && display.contains(interactive)) ||
          this.input.ownerDocument?.getSelection?.()?.isCollapsed === false
        ) {
          return;
        }
        openEditor(event);
      });
    }
  }

  private registerEvents(): void {
    this.registerSuggestions();
    this.input.addEventListener("focus", () => {
      // Retained idle rows keep their DOM input across reconciles; refresh the
      // conflict baseline when a new edit begins so earlier edits do not block it.
      if (!this.isDirty) {
        this.captureBaseline();
        this.original = inputText(this.input);
      }
      this.input.dataset.propertyEditing = "true";
    });
    this.input.addEventListener("input", () => {
      this.isDirty = true;
      this.input.dataset.propertyDirty = "true";
      setInputValidity(this.input, "");
      paintCode(this.input);
      reviewCodeProblem(this.input);
    });
    this.input.addEventListener("property-commit", (event) => {
      if (!this.commit()) {
        event.preventDefault();
      }
    });
    this.input.addEventListener("keydown", (event) => this.keyDown(event));
    this.input.addEventListener("blur", () => {
      if (this.commit()) {
        delete this.input.dataset.propertyEditing;
        this.closeDisplay();
        this.editor?.refresh?.();
      }
    });
    this.input.addEventListener("paste", (event) => {
      // A date field takes a paste as a whole value itself.
      if (!isNativeInput(this.input) && !isDateField(this.input)) {
        event.preventDefault();
        // Keep arbitrary clipboard markup out of the property DOM.
        this.input.ownerDocument.execCommand(
          "insertText",
          false,
          event.clipboardData?.getData("text/plain") ?? "",
        );
      }
    });
  }

  private registerSuggestions(): void {
    const { valueLookup } = this.editor ?? {};
    if (valueLookup && this.input.dataset.propertyKind === "text") {
      bindValueSuggestions(this.input, {
        lookup: () => valueLookup(this.key, []),
        commit: () => this.commitAndLeave(),
      });
    }
  }

  private commitAndLeave(): void {
    if (this.commit()) {
      this.closeDisplay();
      this.row()?.focus();
    }
  }

  private keyDown(event: KeyboardEvent): void {
    if (event.isComposing) {
      return;
    }
    if (this.saveShortcut(event) || this.enterCommit(event)) {
      return;
    }
    if (event.key !== "Escape") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.cancel();
    // As in Obsidian; a tall sheet must not scroll for it.
    this.input
      .closest<HTMLElement>("[data-property-row]")
      ?.focus({ preventScroll: true });
  }

  private saveShortcut(event: KeyboardEvent): boolean {
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "s") {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    if (this.commit()) {
      this.editor?.action?.("save");
    }
    return true;
  }

  private enterCommit(event: KeyboardEvent): boolean {
    if (event.key !== "Enter" || event.shiftKey) {
      return false;
    }
    if (
      this.input.tagName === "TEXTAREA" &&
      !(event.metaKey || event.ctrlKey)
    ) {
      return true;
    }
    event.preventDefault();
    event.stopPropagation();
    this.commitAndLeave();
    return true;
  }
}
