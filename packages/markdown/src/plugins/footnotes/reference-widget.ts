import { WidgetType, type EditorView } from "@codemirror/view";
import type { Footnote } from "../../markdown/metadata/footnotes";
import type { RenderPass, RenderService } from "../render/api";
import {
  destroyElement,
  untilDestroyed,
} from "../../webview/ui/element-lifetime";
import { placePreview } from "../../webview/ui/popover-position";
import { selectFootnoteDefinition } from "./select-definition";
import { t } from "@workshop/l10n";
/**
 * The text a reference shows: its source label (`[^30]` shows 30, `[^note]`
 * shows note), so the text matches what a reader sees in the source and in
 * the definition. An inline `^[text]` has no label and shows its number in
 * order of first reference.
 */
export function referenceText(note: Footnote): string {
  return note.label || String(note.number);
}

interface ReferenceOptions {
  render: RenderService;
  navigate(): void;
  measure(): void;
  /** It directly follows another reference: drawn after a comma. */
  follows?: boolean;
}

/** Both inline widgets and references inside rendered blocks use this control. */
export function mountReference(
  sup: HTMLElement,
  note: Footnote,
  options: ReferenceOptions,
): () => void {
  const reference = new ReferenceControl(sup, note, options);
  return () => reference.dispose();
}

class ReferenceControl {
  private readonly events = new AbortController();
  private readonly button = document.createElement("button");
  private readonly preview = document.createElement("span");
  private active = true;
  private rendered = false;
  private pass?: RenderPass;

  constructor(
    private readonly sup: HTMLElement,
    private readonly note: Footnote,
    private readonly options: ReferenceOptions,
  ) {
    this.button.type = "button";
    this.button.textContent = referenceText(note);
    this.button.setAttribute(
      "aria-label",
      t("Footnote {0}", referenceText(note)),
    );
    this.preview.className = "footnote-preview";
    this.preview.hidden = true;
    this.preview.setAttribute("role", "tooltip");
    // Not document text: the selection layer ignores it (with role=tooltip
    // and its absolute position, this is the explicit marker).
    this.preview.setAttribute("data-mw-selection-ignore", "");
    sup.classList.add("mw-footnote-ref");
    sup.classList.toggle("mw-footnote-ref-follows", options.follows === true);
    sup.replaceChildren(this.button, this.preview);
    this.registerEvents();
  }

  private hide(): void {
    this.preview.hidden = true;
  }

  private show(): void {
    this.preview.hidden = false;
    this.fit();
    if (this.rendered) {
      return;
    }
    this.rendered = true;
    void this.options.render
      .into(this.preview, this.note.text, {
        ancestry: ["footnote-preview"],
        measure: () => {
          this.fit();
          this.options.measure();
        },
      })
      .then((result) => {
        this.pass = result;
        if (!this.active) {
          void result.dispose();
          return;
        }
        this.fit();
      })
      .catch(() => {
        if (this.active) {
          this.preview.textContent = this.note.text;
          this.fit();
        }
      });
  }

  /** Keeps the open preview inside the webview; its size changes as it renders. */
  private fit(): void {
    if (this.preview.hidden) {
      return;
    }
    const root = this.sup.ownerDocument.documentElement;
    const box = this.preview.getBoundingClientRect();
    const { left, top, isAbove } = placePreview(
      { width: box.width, height: box.height },
      this.sup.getBoundingClientRect(),
      { width: root.clientWidth, height: root.clientHeight },
    );
    this.preview.style.left = `${left}px`;
    this.preview.style.top = `${top}px`;
    this.preview.classList.toggle("is-above", isAbove);
  }

  private registerEvents(): void {
    const options = { signal: this.events.signal };
    for (const event of ["mouseenter", "focusin"]) {
      this.sup.addEventListener(event, () => this.show(), options);
    }
    this.sup.addEventListener("mouseleave", () => this.hide(), options);
    this.sup.addEventListener(
      "focusout",
      (event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !this.sup.contains(event.relatedTarget)
        ) {
          this.hide();
        }
      },
      options,
    );
    this.sup.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          this.hide();
          this.button.focus();
        }
      },
      options,
    );
    this.button.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.options.navigate();
      },
      options,
    );
  }

  dispose(): void {
    this.active = false;
    this.events.abort();
    void this.pass?.dispose();
  }
}

export class FootnoteReference extends WidgetType {
  constructor(
    readonly note: Footnote,
    private readonly render: RenderService,
    private readonly navigate: (jump: () => void) => void = (jump) => jump(),
    private readonly follows = false,
  ) {
    super();
  }
  override eq(other: FootnoteReference): boolean {
    return (
      other instanceof FootnoteReference &&
      this.note.text === other.note.text &&
      this.note.label === other.note.label &&
      this.note.number === other.note.number &&
      this.note.from === other.note.from &&
      this.follows === other.follows
    );
  }
  override toDOM(view: EditorView): HTMLElement {
    const sup = document.createElement("sup");
    untilDestroyed(
      sup,
      mountReference(sup, this.note, {
        render: this.render,
        navigate: () => {
          this.navigate(() => selectFootnoteDefinition(view, this.note.from));
        },
        measure: () => view.requestMeasure(),
        follows: this.follows,
      }),
    );
    return sup;
  }
  override destroy(sup: HTMLElement): void {
    destroyElement(sup);
  }
}
