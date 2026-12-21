import type { RenderPass, RenderService } from "../render/api";
import type { Resources } from "../resources/api";
import { renderPreview } from "./content";
import { createPreviewPopup, mountPreviewPopup, setPreviewBody } from "./popup";
import { t } from "@workshop/l10n";

export interface PreviewContext {
  resources: Resources;
  render: RenderService;
  open(href: string, source?: string, wiki?: boolean): void;
}
export function canPreview(href: string, wiki = false): boolean {
  if (!href) {
    return false;
  }
  // A wikilink is a vault path or alias: a colon is not a URI scheme.
  // Real URLs (`https://…`, `//host`) stay un-previewed in either syntax.
  if (wiki) {
    return !/^(?:[a-z][a-z\d+.-]*:\/\/|\/\/)/i.test(href);
  }
  return !/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href);
}

/**
 * Hovering previews a link by default with Mod (Cmd or Ctrl) held, as Obsidian's
 * editor hover source does by default (`defaultMod`). The same holds for
 * links rendered inside tables, callouts and embeds: they are in the editor
 * too, so a plain hover over a table full of links does not pop previews.
 */
export function isPreviewHover(
  event: Pick<MouseEvent, "metaKey" | "ctrlKey">,
): boolean {
  return event.metaKey || event.ctrlKey;
}
export function linkPreviews(
  root: HTMLElement,
  context: () => PreviewContext,
  restoreFocus?: () => void,
  plainHover = () => false,
): {
  dispose(): void;
  refresh(): void;
  close(): void;
  preview(link: HTMLElement): void;
} {
  return new LinkPreviews(root, context, restoreFocus, plainHover);
}

/** Hover/focus lifetime and asynchronous ownership for one editor's preview. */
class LinkPreviews {
  private readonly abort = new AbortController();
  private hovered: HTMLElement | null = null;
  private shown: HTMLElement | null = null;
  private popup?: HTMLElement;
  private body?: HTMLElement;
  private hideTimer?: ReturnType<typeof setTimeout>;
  private showTimer?: ReturnType<typeof setTimeout>;
  private generation = 0;
  private renderedPass?: RenderPass;
  private reload?: () => void;

  constructor(
    private readonly root: HTMLElement,
    private readonly context: () => PreviewContext,
    private readonly restoreFocus?: () => void,
    private readonly plainHover = () => false,
  ) {
    this.registerHover();
    this.registerKeyboard();
    this.registerFocus();
  }

  close(): void {
    this.cancelShow();
    this.hovered = null;
    this.dismissPopup();
  }

  // The old card's 200 ms grace period can expire while a different link
  // is still waiting for its 300 ms hover. Keep that link and its timer.
  private dismissPopup(): void {
    const focused = this.popup?.contains(document.activeElement);
    clearTimeout(this.hideTimer);
    // A closed or replaced popup cannot acquire a late resource/render result.
    this.generation++;
    this.shown = null;
    delete this.reload;
    if (this.body) {
      void this.renderedPass?.dispose();
      delete this.renderedPass;
    }
    this.popup?.remove();
    delete this.popup;
    delete this.body;
    if (focused && document.hasFocus()) {
      this.restoreFocus?.();
    }
  }

  private async show(link: HTMLElement, keyboard = false): Promise<void> {
    const href = link.dataset.href ?? link.getAttribute("href");
    const wiki =
      link.dataset.wiki === "true" || link.classList.contains("internal-link");
    if (!href || !canPreview(href, wiki)) {
      return;
    }
    if (this.shown === link) {
      if (keyboard) {
        this.popup?.querySelector<HTMLButtonElement>("button")?.focus();
      }
      return;
    }
    this.close();
    this.shown = link;
    const base = this.context();
    const source =
      link.closest<HTMLElement>("[data-note-source]")?.dataset.noteSource;
    const elements = createPreviewPopup({
      href,
      open: () => {
        base.open(
          href,
          source,
          link.dataset.wiki === "true" ||
            link.classList.contains("internal-link"),
        );
        this.close();
      },
      close: () => this.close(),
    });
    this.popup = elements.popup;
    this.body = elements.body;
    // Focus handlers must see the popup before opening it moves focus.
    mountPreviewPopup(this.root, link, elements, keyboard);
    this.reload = () => {
      void this.load(base, href, source, wiki);
    };
    await this.load(base, href, source, wiki);
  }

  private async load(
    base: PreviewContext,
    href: string,
    source: string | undefined,
    wiki: boolean,
  ): Promise<void> {
    const request = ++this.generation;
    if (this.body) {
      void this.renderedPass?.dispose();
      delete this.renderedPass;
      setPreviewBody(this.body, t("Loading…"), "loading");
    }
    try {
      const resource = await base.resources.load(
        href,
        source,
        wiki ? "wikilink" : "markdown",
      );
      if (!this.body || request !== this.generation) {
        return;
      }
      if (!resource) {
        setPreviewBody(this.body, t("No preview available"), "empty");
        return;
      }
      this.body.classList.remove("mod-empty");
      const next = await renderPreview({
        body: this.body,
        resource,
        href,
        ...(source === undefined ? {} : { source }),
        wiki,
        render: base.render,
      });
      await this.commitRender(request, next);
    } catch (error) {
      this.paintLoadError(request, error);
    }
  }

  private async commitRender(
    request: number,
    next: RenderPass | undefined,
  ): Promise<void> {
    if (request !== this.generation) {
      await next?.dispose();
      return;
    }
    if (next) {
      this.renderedPass = next;
      return;
    }
    // Attachment prompt already wrote body text; mark Obsidian empty chrome.
    this.body?.classList.add("mod-empty");
    delete this.renderedPass;
  }

  private paintLoadError(request: number, error: unknown): void {
    if (!this.body || request !== this.generation) {
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    setPreviewBody(
      this.body,
      message.replace(/^Error:\s*/i, "") || t("No preview available"),
      "empty",
    );
  }

  private registerHover(): void {
    const options = { signal: this.abort.signal };
    this.root.addEventListener(
      "mousemove",
      (event) => this.move(event),
      options,
    );
    document.addEventListener(
      "mouseover",
      (event) => this.mouseOver(event),
      options,
    );
    document.addEventListener(
      "mouseout",
      (event) => {
        if (!event.relatedTarget) {
          this.leave();
        }
      },
      options,
    );
  }

  private move(event: MouseEvent): void {
    if (
      !(event.target instanceof Element) ||
      this.popup?.contains(event.target)
    ) {
      return;
    }
    const link = event.target.closest<HTMLElement>("a[href], [data-href]");
    if (link !== this.hovered) {
      this.cancelShow();
      this.hovered = link;
    }
    if (link && (this.plainHover() || isPreviewHover(event))) {
      this.scheduleShow(link);
    } else {
      this.cancelShow();
    }
  }

  private mouseOver(event: MouseEvent): void {
    const node = event.target as Node;
    if (
      this.popup?.contains(node) ||
      this.shown?.contains(node) ||
      document.querySelector(".image-inspector[open]")
    ) {
      this.keepPopup();
      return;
    }
    if (!this.hovered?.contains(node)) {
      this.leave();
    }
  }

  private keepPopup(): void {
    clearTimeout(this.hideTimer);
    this.cancelShow();
    this.hovered = null;
  }

  private leave(): void {
    this.cancelShow();
    this.hovered = null;
    // Allow crossing the gap to the card. A keyboard-opened card keeps
    // focus until Escape or a focus change, even if the pointer moves.
    if (this.popup && !this.popup.contains(document.activeElement)) {
      clearTimeout(this.hideTimer);
      this.hideTimer = setTimeout(() => this.dismissPopup(), 200);
    }
  }

  private cancelShow(): void {
    clearTimeout(this.showTimer);
    delete this.showTimer;
  }

  private registerKeyboard(): void {
    document.addEventListener("keydown", (event) => this.keyDown(event), {
      signal: this.abort.signal,
      capture: true,
    });
    document.addEventListener(
      "keyup",
      (event) => {
        if (
          (event.key === "Control" || event.key === "Meta") &&
          !this.plainHover() &&
          !isPreviewHover(event)
        ) {
          this.cancelShow();
        }
      },
      { signal: this.abort.signal },
    );
  }

  private keyDown(event: KeyboardEvent): void {
    if (insideImageInspector(event.target)) {
      return;
    }
    if (event.key === "Escape") {
      this.cancelShow();
      if (!this.popup) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.close();
    }
    if ((event.key === "Control" || event.key === "Meta") && this.hovered) {
      this.scheduleShow(this.hovered);
    }
  }

  /**
   * Preview `link` with the focus in the popup, as Preview Link at Caret
   * does from the Command Palette.
   */
  preview(link: HTMLElement): void {
    if (this.root.contains(link)) {
      void this.show(link, true);
    }
  }

  private scheduleShow(link: HTMLElement): void {
    if (
      this.showTimer !== undefined ||
      this.shown === link ||
      this.popup?.contains(document.activeElement)
    ) {
      return;
    }
    this.showTimer = setTimeout(() => {
      delete this.showTimer;
      if (this.hovered === link && this.root.contains(link)) {
        void this.show(link);
      }
    }, 300);
  }

  private registerFocus(): void {
    const options = { signal: this.abort.signal };
    window.addEventListener("blur", () => this.close(), options);
    document.addEventListener(
      "focusin",
      (event) => {
        if (insideImageInspector(event.target)) {
          return;
        }
        if (this.popup?.contains(event.target as Node)) {
          this.keepPopup();
        } else if (this.popup) {
          this.close();
        }
      },
      options,
    );
  }

  dispose(): void {
    this.abort.abort();
    this.close();
  }
  refresh(): void {
    this.reload?.();
  }
}

function insideImageInspector(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest(".image-inspector");
}
