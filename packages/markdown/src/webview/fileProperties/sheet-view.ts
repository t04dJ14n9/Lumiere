import { t } from "@workshop/l10n";
import type { PropertyEdit } from "../../markdown/properties";
import type {
  PropertyKind,
  PropertyTypes,
} from "../../markdown/properties/types";
import type { PropertyContext } from "../../plugins/properties/context";
import { bindPropertyControls } from "../../plugins/properties/controls";
import { bindPropertyFields } from "../../plugins/properties/fields";
import { bindPropertyLists } from "../../plugins/properties/lists";
import { sanitize } from "../../plugins/properties/sanitize";
import {
  propertyMarkup,
  reconcileProperties,
  rememberPropertyRows,
} from "../../plugins/properties/sheet";
import {
  inputText,
  reportInputValidity,
  setInputText,
  setInputValidity,
} from "../../plugins/properties/value-input";
import { createMenu } from "../ui/menu";
import type { Draft, EditLedger } from "./ledger";

/** What the view asks of the extension host besides edits. */
export interface SheetHost {
  names(): Promise<readonly string[]>;
  setType(key: string, kind: PropertyKind | null): void;
  action(action: "save" | "undo" | "redo"): void;
  focusNote(): void;
  copy(text: string): void;
  readClipboard(): Promise<string>;
  openLink(link: {
    href: string;
    wiki: boolean;
    side: boolean;
    tab: boolean;
  }): void;
}

const SOURCE = "file-properties";
/** The inputs a draft can be typed in, by the attribute that names their role. */
const DRAFT_ROLES = [
  "data-property-input",
  "data-property-list-input",
  "data-property-chip-edit",
  "data-property-name",
];

/**
 * The inline Properties sheet, mounted in the File Properties view over the
 * edit ledger instead of a CodeMirror document.
 */
export class FilePropertiesSheet {
  private types: PropertyTypes = {};
  private readonly container: HTMLElement;
  private readonly status: HTMLElement;
  private mountedToken: number | undefined;
  private unbind: (() => void) | undefined;
  private readonly context: PropertyContext;

  constructor(
    root: HTMLElement,
    private readonly ledger: EditLedger,
    private readonly host: SheetHost,
  ) {
    this.status = document.createElement("p");
    this.status.className = "file-properties-status";
    this.status.setAttribute("role", "status");
    this.container = document.createElement("div");
    this.container.className = "file-properties-sheet";
    // The sheet's own lookups for where to put the focus after an edit.
    this.container.dataset.propertyOwner = "";
    root.append(this.status, this.container);
    this.context = this.createContext();
    this.container.addEventListener("click", (event) => this.followLink(event));
  }

  setTypes(types: PropertyTypes): void {
    this.types = types;
    this.render();
  }

  /** Draw the sheet from what the ledger shows, keeping the focused draft. */
  render(): void {
    const token = this.ledger.target;
    if (token === undefined) {
      this.unmount();
      this.status.textContent = t("Open a note to see its properties.");
      return;
    }
    this.status.textContent = "";
    const source = this.ledger.source();
    if (
      this.mountedToken !== token ||
      !reconcileProperties(this.container, source, this.context)
    ) {
      this.mount(token, source);
    }
  }

  /** Commit every draft, as a save does. False when one is invalid. */
  commitDrafts(): boolean {
    let isValid = true;
    for (const input of this.container.querySelectorAll<HTMLElement>(
      "input, textarea, [contenteditable]",
    )) {
      if (
        input.isConnected &&
        !input.dispatchEvent(new Event("property-commit", { cancelable: true }))
      ) {
        isValid = false;
      }
    }
    return isValid;
  }

  /**
   * Put refused drafts back in their inputs, with the reason. A draft whose
   * input is gone (a chip's editor, a new row) is quoted in the notice.
   */
  restore(drafts: readonly Draft[]): void {
    const message = t(
      "The properties changed before this edit was saved. Check the value and try again.",
    );
    const unplaced = drafts.filter(
      (draft) => !this.restoreDraft(draft, message),
    );
    this.report(
      unplaced.length === 0
        ? message
        : t(
            "These property edits were not saved, because the properties changed first: {0}",
            unplaced.map((draft) => `“${draft.text}”`).join(", "),
          ),
    );
  }

  /** Drafts still typed and not committed: invalid ones, after `commitDrafts`. */
  pendingDrafts(): Draft[] {
    return [
      ...this.container.querySelectorAll<HTMLElement>(
        DRAFT_ROLES.map((role) => `[${role}]`).join(", "),
      ),
    ].flatMap((input) => {
      const draft = draftOf(input);
      return draft && isPending(input, draft) ? [draft] : [];
    });
  }

  private restoreDraft(draft: Draft, message: string): boolean {
    const row = draft.key
      ? this.container.querySelector<HTMLElement>(
          `[data-property-row="${CSS.escape(draft.key)}"]`,
        )
      : null;
    const input = row?.querySelector<HTMLElement>(`[${draft.role}]`);
    if (!input || draft.role === "data-property-chip-edit") {
      return false;
    }
    input.hidden = false;
    setInputText(input, draft.text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    setInputValidity(input, message);
    reportInputValidity(input);
    return true;
  }

  /** Say something about the sheet, as its own notices do. */
  report(message: string): void {
    const notice =
      this.container.querySelector<HTMLElement>(".property-message") ??
      this.status;
    notice.textContent = message;
    notice.setAttribute("role", "alert");
  }

  private mount(token: number, source: string): void {
    this.unmount();
    this.mountedToken = token;
    this.container.innerHTML = sanitize(
      propertyMarkup(source, this.context, true),
    );
    rememberPropertyRows(this.container);
    bindPropertyFields(this.container, source, this.context);
    const lists = bindPropertyLists(this.container, source, this.context);
    const controls = bindPropertyControls(
      this.container,
      source,
      this.context,
      document.scrollingElement as HTMLElement,
    );
    this.unbind = () => {
      lists();
      controls();
    };
  }

  private unmount(): void {
    this.unbind?.();
    this.unbind = undefined;
    this.mountedToken = undefined;
    this.container.replaceChildren();
  }

  private edit(expected: string, operation: PropertyEdit): boolean {
    const displayed = [
      ...this.container.querySelectorAll<HTMLElement>(
        ".metadata-properties > [data-property-row]",
      ),
    ].map((row) => row.dataset.propertyRow!);
    const draft = this.committingDraft();
    return this.ledger.edit(expected, operation, {
      displayed,
      ...(draft ? { draft } : {}),
    });
  }

  /**
   * The input whose commit is making this edit, as the sheet marks it. A
   * chip's editor commits through its list, which marks the list's own
   * input, so the focused chip editor is the draft then.
   */
  private committingDraft(): Draft | undefined {
    const committing = this.container.querySelector<HTMLElement>(
      "[data-property-committing]",
    );
    const focused = this.focusedInput();
    const chip =
      focused?.hasAttribute("data-property-chip-edit") &&
      (!committing ||
        committing.closest("[data-property-list]") ===
          focused.closest("[data-property-list]"))
        ? focused
        : undefined;
    const input = chip ?? committing ?? focused;
    return input && draftOf(input);
  }

  private focusedInput(): HTMLElement | undefined {
    const active = document.activeElement;
    return active instanceof HTMLElement && this.container.contains(active)
      ? active
      : undefined;
  }

  private createContext(): PropertyContext {
    const openMenu = createMenu();
    return {
      source: SOURCE,
      propertyEditor: {
        source: SOURCE,
        currentSource: () => this.ledger.source(),
        refresh: () => queueMicrotask(() => this.render()),
        set: (expected, key, value, yaml) =>
          this.edit(expected, {
            type: "set",
            key,
            value,
            ...(yaml === undefined ? {} : { yaml }),
          }),
        edit: (expected, operation) => this.edit(expected, operation),
        isReadOnly: () => this.ledger.target === undefined,
        types: () => this.types,
        names: () => this.host.names(),
        // The view lists the properties; it has no heading to fold them under.
        collapsed: () => false,
        setCollapsed: () => {},
        setType: (key, kind) => this.host.setType(key, kind),
        focusBody: () => this.host.focusNote(),
        action: (action) => {
          if (action === "save" || action === "undo" || action === "redo") {
            this.host.action(action);
          }
        },
      },
      copy: (text) => this.host.copy(text),
      readClipboard: () => this.host.readClipboard(),
      openMenu: (...args) => {
        const [owner, items, point, report, label] = args;
        return openMenu({
          owner,
          items,
          point,
          error: report,
          ...(label === undefined ? {} : { label }),
        });
      },
    };
  }

  /** Links in values open from the host, which resolves them in the note's vault. */
  private followLink(event: MouseEvent): void {
    const link =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>("a[href], [data-href]")
        : null;
    const href = link?.getAttribute("href") ?? link?.dataset.href;
    if (!link || !href) {
      return;
    }
    event.preventDefault();
    const mod = event.metaKey || event.ctrlKey;
    this.host.openLink({
      href,
      wiki:
        link.dataset.wiki === "true" ||
        link.classList.contains("internal-link"),
      side: mod && event.altKey,
      tab: mod && !event.altKey,
    });
  }
}

function draftOf(input: HTMLElement): Draft | undefined {
  const role = DRAFT_ROLES.find((name) => input.hasAttribute(name));
  if (!role) {
    return undefined;
  }
  const key =
    input.closest<HTMLElement>("[data-property-row]")?.dataset.propertyRow ??
    "";
  return { key, role, text: inputText(input) };
}

/** Whether an input holds text that is not in the note. */
function isPending(input: HTMLElement, draft: Draft): boolean {
  if (input.dataset.propertyDirty) {
    return true;
  }
  if (draft.role === "data-property-name") {
    return draft.text !== "" && draft.text !== draft.key;
  }
  return draft.role !== "data-property-input" && draft.text !== "";
}
