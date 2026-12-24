import { FindNavigation, findNavigationStep } from "./find-navigation";
import type { EditorView, Panel, ViewUpdate } from "@codemirror/view";
import {
  noteFindState,
  setFindMatch,
  setFindQuery,
} from "../../shared/note-find";
import {
  countLabel,
  findMatches,
  matchCount,
  stillFound,
  type FoundMatches,
} from "./find-count";
import {
  closeFind,
  findAll,
  previewFind,
  replaceAll,
  replaceNext,
  stepFind,
} from "./find-commands";
import { findActionFor } from "./find-keys";
import { t } from "@workshop/l10n";

const panels = new WeakMap<EditorView, FindPanel>();

function isMac(view: EditorView): boolean {
  return /Mac|iPhone|iPad/.test(
    view.dom.ownerDocument.defaultView?.navigator.platform ?? "",
  );
}

function button(
  label: string,
  title: string,
  run: () => void,
): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = label;
  element.title = title;
  element.setAttribute("aria-label", title);
  element.addEventListener("click", run);
  return element;
}

function field(placeholder: string, name: string): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = placeholder;
  input.setAttribute("aria-label", placeholder);
  input.name = name;
  input.spellcheck = false;
  return input;
}

/**
 * The input method's own Enter or Escape. Safari reports the one that ends a
 * composition after it, with only keyCode 229 to tell.
 */
function isInputMethodKey(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229;
}

/** Obsidian-style find bar: field, match count, previous/next, replace row. */
export class FindPanel implements Panel {
  readonly dom = document.createElement("div");
  readonly top = true;
  private readonly find = field(t("Find..."), "search");
  private readonly replace = field(t("Replace..."), "replace");
  private readonly count = document.createElement("span");
  private readonly replaceRow = document.createElement("div");
  private readonly caseToggle: HTMLButtonElement;
  private readonly navigation: FindNavigation;
  private readonly inputLifetime = new AbortController();
  private found?: FoundMatches;
  private pendingCount: ReturnType<typeof setTimeout> | undefined;
  /** The selection was offered to the field and has not been set since. */
  private isSelectionOffered = false;

  static of(view: EditorView): FindPanel | undefined {
    return panels.get(view);
  }

  constructor(private readonly view: EditorView) {
    this.navigation = new FindNavigation(view);
    panels.set(view, this);
    const { query } = noteFindState(view.state);
    this.find.value = query.search;
    this.replace.value = query.replace;
    this.find.setAttribute("main-field", "true");
    this.caseToggle = button("Aa", t("Match case"), () => this.toggleCase());
    this.caseToggle.setAttribute("aria-pressed", String(query.caseSensitive));
    this.build();
    this.refresh();
    for (const type of ["pointerdown", "keydown", "wheel", "touchstart"]) {
      view.dom.addEventListener(
        type,
        (event) => {
          if (
            event.target instanceof Node &&
            !this.dom.contains(event.target) &&
            !(event instanceof KeyboardEvent && findNavigationStep(event))
          ) {
            this.navigation.cancel();
          }
        },
        // Passive, so scrolling with the panel open does not wait for it.
        { capture: true, passive: true, signal: this.inputLifetime.signal },
      );
    }
  }

  private build(): void {
    this.dom.className = "mw-find";
    this.dom.setAttribute("role", "search");
    this.count.className = "mw-find-count";
    this.count.setAttribute("aria-live", "polite");
    const findRow = document.createElement("div");
    findRow.className = "mw-find-row";
    findRow.append(
      this.find,
      this.count,
      this.caseToggle,
      button("↑", t("Previous match (Shift+Enter)"), () => this.next(true)),
      button("↓", t("Next match (Enter)"), () => this.next()),
      button("≡", t("Find all (Alt+Enter)"), () => findAll(this.view)),
      button("⇄", t("Toggle replace"), () =>
        this.show(this.replaceRow.hidden !== false, false),
      ),
      button("×", t("Close (Escape)"), () => this.close()),
    );
    this.replaceRow.className = "mw-find-row";
    this.replaceRow.hidden = true;
    this.replaceRow.append(
      this.replace,
      button(t("Replace"), t("Replace"), () => replaceNext(this.view)),
      button(t("Replace all"), t("Replace all"), () => replaceAll(this.view)),
    );
    this.dom.append(findRow, this.replaceRow);
    this.find.addEventListener("input", () => this.commit(true));
    this.replace.addEventListener("input", () => this.commit(false));
    this.dom.addEventListener("keydown", (event) => this.keydown(event));
  }

  /** Focuses the find field, optionally with the replace row shown. */
  show(replace: boolean, useSelection = true): void {
    this.replaceRow.hidden = !replace;
    if (useSelection) {
      this.takeSelection();
    }
    const target = replace && this.find.value ? this.replace : this.find;
    target.focus();
    target.select();
  }

  /**
   * Puts a selection the reader made in the field and finds it from there. One
   * already offered leaves the field alone.
   */
  private takeSelection(): void {
    if (this.isSelectionOffered) {
      return;
    }
    this.isSelectionOffered = true;
    const { from, to } = this.view.state.selection.main;
    // The field holds one line: a selection over several loses its breaks.
    const selected = this.view.state.sliceDoc(from, to).replaceAll("\n", "");
    if (selected) {
      this.find.value = selected;
      this.commit(true);
    }
  }

  private commit(jump: boolean): void {
    const caseSensitive =
      this.caseToggle.getAttribute("aria-pressed") === "true";
    this.view.dispatch({
      effects: setFindQuery.of({
        search: this.find.value,
        replace: this.replace.value,
        caseSensitive,
      }),
    });
    if (jump) {
      this.navigation.preview(() => previewFind(this.view));
    }
  }

  private toggleCase(): void {
    const pressed = this.caseToggle.getAttribute("aria-pressed") === "true";
    this.caseToggle.setAttribute("aria-pressed", String(!pressed));
    this.commit(true);
  }

  /**
   * Enter in one of the two fields. Shift and Alt mean the same in both, and
   * neither changes the note.
   */
  private enter(event: KeyboardEvent): void {
    const inReplace = event.target === this.replace;
    if (inReplace && (event.ctrlKey || event.metaKey)) {
      replaceAll(this.view);
    } else if (event.altKey) {
      findAll(this.view);
    } else if (inReplace && !event.shiftKey && this.replace.value) {
      replaceNext(this.view);
    } else {
      // Enter alone never deletes; the buttons do.
      this.next(event.shiftKey);
    }
  }

  private keydown(event: KeyboardEvent): void {
    if (isInputMethodKey(event)) {
      return;
    }
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (event.altKey && findActionFor(event, isMac(this.view))) {
      // macOS Cmd+Option+F (Option+F types ƒ, so `key` is not "f").
      this.show(true, false);
    } else if (mod && (key === "f" || key === "h")) {
      this.show(key === "h", false);
    } else if (event.key === "Escape") {
      this.close();
    } else if (findNavigationStep(event)) {
      this.next(findNavigationStep(event) === "previous");
    } else if (
      event.key === "Enter" &&
      (event.target === this.find || event.target === this.replace)
    ) {
      this.enter(event);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  private close(): void {
    closeFind(this.view, true);
    this.view.focus();
  }

  next(reverse = false): boolean {
    return this.navigation.accept(() => stepFind(this.view, reverse));
  }

  private refresh(): void {
    clearTimeout(this.pendingCount);
    this.pendingCount = undefined;
    const { state } = this.view;
    const { query, current } = noteFindState(state);
    if (!stillFound(this.found, state, query)) {
      this.found = findMatches(state, query);
    }
    const count = matchCount(this.found, current);
    this.count.textContent = countLabel(query, count);
    this.dom.classList.toggle(
      "is-empty",
      Boolean(query.search) && count.total === 0,
    );
  }

  update(update: ViewUpdate): void {
    if (
      update.docChanged ||
      (update.selectionSet && !this.navigation.running)
    ) {
      this.navigation.cancel();
    }
    // Find's own steps set no selection while the bar is open.
    if (update.selectionSet) {
      this.isSelectionOffered = false;
    }
    const isFindChange = update.transactions.some((transaction) =>
      transaction.effects.some(
        (effect) => effect.is(setFindMatch) || effect.is(setFindQuery),
      ),
    );
    if (isFindChange) {
      this.refresh();
    } else if (update.docChanged) {
      // Typing in the note searches it again once the typing pauses, not
      // on every keystroke.
      this.pendingCount ??= setTimeout(() => this.refresh(), 150);
    }
  }

  destroy(): void {
    clearTimeout(this.pendingCount);
    this.inputLifetime.abort();
    this.navigation.cancel();
    panels.delete(this.view);
  }
}
