import type { RenderPass } from "../render/api";
import { decodeLinkPath } from "../../shared/vault-path";
import { ImageLoadError, missingEmbedText, noteName } from "./missing";
import { IMAGE_EMBED } from "./embed-actions";
import { MissingSection, RefusedEmbed } from "./note";
import { namesNote } from "./clicks";
import { embedIsWiki } from "./embed-wiki";
import type { ImageStandIns } from "./stand-in";

/**
 * Say a missing note's name as an unresolved link, so the link gestures create
 * it. A `<span>` marked as no control of its widget: a plain click on it
 * reveals the embed's source, like a click beside it.
 */
function offerMissingNote(
  surface: HTMLElement,
  target: string,
  wiki: boolean,
): void {
  const path = target.split("|")[0]!.trim();
  if (!namesNote(path.split("#")[0]!, wiki)) {
    return;
  }
  const link = document.createElement("span");
  link.className = "md-link md-link-rendered is-unresolved";
  // A Markdown destination is percent-encoded; its name reads decoded.
  link.textContent = wiki ? path : decodeLinkPath(path);
  link.dataset.href = path;
  link.dataset.wiki = String(wiki);
  link.dataset.missingNote = "";
  const [before = "", after = ""] = missingEmbedText("\0").split("\0");
  const rest = document.createElement("span");
  rest.textContent = after;
  surface.textContent = before;
  surface.append(link, rest);
}

/**
 * What an embed that could not be shown says, and the surface it says it on:
 * the embed itself, or the block that stands in for a Markdown `<img>`, which
 * shows no text. Remembers the title each embed had, so a file that arrives
 * later gives it back.
 */
export class EmbedErrors {
  /** The title an embed had before an error replaced it. */
  private readonly ownTitles = new Map<HTMLElement, string>();

  constructor(
    private readonly pass: RenderPass,
    private readonly standIns: ImageStandIns,
    /** False once the pass has ended: nothing is written then. */
    private readonly isActive: () => boolean,
  ) {}

  show(node: HTMLElement, target: string, error: unknown): void {
    if (!this.isActive()) {
      return;
    }
    if (!this.ownTitles.has(node)) {
      this.ownTitles.set(node, node.title);
    }
    // After showImage wraps a markdown <img>, the error surface is the
    // .image-embed host; before, the <img> itself cannot show text.
    const surface = this.standIns.surfaceFor(node);
    surface.classList.remove(IMAGE_EMBED);
    surface.classList.add("unresolved-embed");
    const text = missingEmbedText(target, {
      note: noteName(this.pass.documentUri),
      section: error instanceof MissingSection,
      refused: error instanceof RefusedEmbed ? error.reason : undefined,
      fetchFailed: error instanceof ImageLoadError,
    });
    surface.textContent = text;
    // Only the plain not-found text is about a file that is not there. Raw
    // HTML's <img> is an image whatever its path; a Markdown one
    // (`note-image`) may embed a note.
    const isHtmlImage =
      node instanceof HTMLImageElement &&
      !node.classList.contains("note-image");
    if (!isHtmlImage && text === missingEmbedText(target)) {
      offerMissingNote(surface, target, embedIsWiki(node));
    }
    surface.title = String(error);
    this.pass.measure();
  }

  /** An embed that said it could not be shown shows its file now. */
  clear(node: HTMLElement): void {
    const title = this.ownTitles.get(node);
    if (title === undefined) {
      return;
    }
    this.ownTitles.delete(node);
    if (this.standIns.restore(node)) {
      return;
    }
    node.classList.remove("unresolved-embed");
    node.title = title;
  }
}
