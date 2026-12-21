import { Facet, type Extension } from "@codemirror/state";
import { ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";
import type { CaretMode, CaretModeSource } from "./api";
import {
  caretAppearance,
  type CaretAppearance,
  type CaretSettings,
  type VimCaretProfile,
} from "./caret";
import { measureCarets, type CaretGeometry } from "./caret-geometry";
import { editorSettings } from "./settings";

interface CaretSource extends CaretModeSource {
  settings(view: EditorView): CaretSettings;
}

/**
 * Vim off: the native caret is drawn as Obsidian's. `vscodian.markdown.vim.caretStyle`
 * belongs to the Vim plugin and is not read without it.
 */
const nativeSource: CaretSource = {
  mode: () => "typing",
  profile: () => "obsidian",
  settings: (view) => view.state.facet(editorSettings),
};
const caretSource = Facet.define<CaretSource, CaretSource>({
  combine: (values) => values.at(-1) ?? nativeSource,
});

/** A modal source that gives no profile keeps the legacy VSCodeVim shapes. */
function profileOf(source: CaretSource, view: EditorView): VimCaretProfile {
  return source.profile?.(view) ?? "vscodevim";
}

class CaretView {
  private source: CaretSource;
  private readonly layer: HTMLElement;
  private appearance: CaretAppearance;
  private appearanceKey = "";
  /** The profile and variables `appearance` was drawn with. */
  private profile: VimCaretProfile | undefined;
  private variables: Record<string, string> = {};
  private unwatch: (() => void) | undefined;
  private isExplicitMove = true;
  private restartsBlink = true;
  private readonly measurement = {
    read: () =>
      measureCarets(this.view, this.appearance, this.source.mode(this.view)),
    write: (geometry: CaretGeometry[]) => this.draw(geometry),
  };

  constructor(private readonly view: EditorView) {
    this.source = view.state.facet(caretSource);
    this.layer = view.scrollDOM.appendChild(
      view.dom.ownerDocument.createElement("div"),
    );
    this.layer.className = "cm-layer cm-cursorLayer mw-caret-layer";
    this.layer.setAttribute("aria-hidden", "true");
    this.appearance = this.applyAppearance();
    this.watchMode();
    this.refresh();
  }

  update(update: ViewUpdate): void {
    const source = update.state.facet(caretSource);
    const sourceChanged = source !== this.source;
    if (sourceChanged) {
      this.unwatch?.();
      this.source = source;
      this.watchMode();
    }
    this.trackMove(update);
    const activeChange =
      sourceChanged ||
      update.selectionSet ||
      update.docChanged ||
      update.focusChanged;
    if (activeChange || this.isAppearanceStale(update)) {
      this.appearance = this.applyAppearance();
    }
    this.restartsBlink ||= activeChange;
    if (
      update.geometryChanged ||
      update.viewportChanged ||
      update.focusChanged ||
      update.startState !== update.state
    ) {
      this.view.requestMeasure(this.measurement);
    }
  }

  /**
   * Whether the settings or the source's profile are not what the appearance
   * was drawn with. The profile is a setting the source reads on demand (Vim's
   * `vscodian.markdown.vim.caretStyle`), so a change reaches the view only as an
   * update that carries nothing else.
   */
  private isAppearanceStale(update: ViewUpdate): boolean {
    return (
      update.startState.facet(editorSettings) !==
        update.state.facet(editorSettings) ||
      profileOf(this.source, this.view) !== this.profile
    );
  }

  /**
   * Edits map the caret through text changes; that is not explicit navigation.
   * Plain typing: arrows and clicks are explicit navigation. A modal source
   * moves the selection from code (VSCodeVim does the same, and
   * `cursorSmoothCaretAnimation: explicit` skips it), so only a click counts.
   */
  private trackMove(update: ViewUpdate): void {
    if (!update.selectionSet && !update.docChanged) {
      return;
    }
    const clicked = update.transactions.some((transaction) =>
      transaction.isUserEvent("select.pointer"),
    );
    this.isExplicitMove =
      update.selectionSet &&
      !update.docChanged &&
      (this.source.mode(this.view) === "typing" || clicked);
  }

  private watchMode(): void {
    this.unwatch = this.source.watch?.(this.view, () => this.refresh());
  }

  private refresh(): void {
    this.appearance = this.applyAppearance();
    this.restartsBlink = true;
    this.view.requestMeasure(this.measurement);
  }

  private applyAppearance(): CaretAppearance {
    const mode = this.source.mode(this.view);
    const profile = profileOf(this.source, this.view);
    const appearance = caretAppearance(
      this.source.settings(this.view),
      mode,
      this.isExplicitMove,
      profile,
    );
    const key = JSON.stringify([
      mode,
      appearance.style,
      profile,
      appearance.variables,
    ]);
    if (key !== this.appearanceKey) {
      this.appearanceKey = key;
      this.view.dom.dataset.caretMode = mode;
      this.view.dom.dataset.caretStyle = appearance.style;
      this.view.dom.dataset.caretProfile = profile;
      this.profile = profile;
      // A variable the new look does not set must not keep the old one's value.
      for (const property of Object.keys(this.variables)) {
        if (!(property in appearance.variables)) {
          this.layer.style.removeProperty(property);
        }
      }
      for (const [property, value] of Object.entries(appearance.variables)) {
        this.layer.style.setProperty(property, value);
      }
      this.variables = appearance.variables;
    }
    return appearance;
  }

  private draw(geometries: CaretGeometry[]): void {
    while (this.layer.children.length > geometries.length) {
      this.layer.lastElementChild?.remove();
    }
    geometries.forEach((geometry, index) => {
      const cursor =
        (this.layer.children[index] as HTMLElement | undefined) ??
        this.createCursor();
      Object.assign(cursor.style, {
        left: `${geometry.left}px`,
        top: `${geometry.top}px`,
        width: `${geometry.width}px`,
        height: `${geometry.height}px`,
      });
      const shape = cursor.firstElementChild as HTMLElement;
      Object.assign(shape.style, geometry.font, {
        lineHeight: `${geometry.height}px`,
      });
      shape.textContent = geometry.text;
      shape.dataset.char = geometry.text;
      cursor.dataset.part = geometry.part;
      if (this.restartsBlink) {
        for (const animation of shape.getAnimations()) {
          animation.currentTime = 0;
        }
      }
    });
    this.restartsBlink = false;
  }

  private createCursor(): HTMLElement {
    const cursor = this.layer.appendChild(
      this.view.dom.ownerDocument.createElement("div"),
    );
    cursor.className = "mw-caret";
    const shape = cursor.appendChild(
      this.view.dom.ownerDocument.createElement("span"),
    );
    shape.className = "mw-caret-shape";
    return cursor;
  }

  destroy(): void {
    this.unwatch?.();
    this.layer.remove();
    delete this.view.dom.dataset.caretMode;
    delete this.view.dom.dataset.caretStyle;
  }
}

const caretView = ViewPlugin.fromClass(CaretView);

/** The caret's current mode: `typing` unless a modal source (Vim) says otherwise. */
export function caretModeOf(view: EditorView): CaretMode {
  return view.state.facet(caretSource).mode(view);
}

/**
 * Whether the caret fills its line box (`vscodevim`) instead of being as tall
 * as the character's font box, which the selection layer's Vim visual tint
 * depends on.
 */
export function caretFillsLine(view: EditorView): boolean {
  return profileOf(view.state.facet(caretSource), view) === "vscodevim";
}

/** The same plugin instance draws typing carets and any injected modal source. */
export function caretExtension(source?: CaretSource): Extension {
  return [caretView, ...(source ? [caretSource.of(source)] : [])];
}

/** Nested modal editors read the outer note's native settings, as its font does. */
export function caretFactory(settings: () => CaretSettings) {
  return (source: CaretModeSource): Extension =>
    caretExtension({ ...source, settings });
}
