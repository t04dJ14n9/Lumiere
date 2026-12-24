import { nestedAncestry } from "./budget";
import { noteName } from "./missing";
import { noteFragment } from "../../markdown/metadata/fragments";
import { t } from "@workshop/l10n";

/** The embedded note exists but has no such heading or block. */
export class MissingSection extends Error {
  constructor() {
    super(t("Embedded section not found"));
  }
}
/** Embeds deeper than this are not shown. */
const MAX_EMBED_DEPTH = 12;

/** Why a note embed is not shown: a loop, a nest too deep, or a render with too many. */
export type RefusedReason = "circular" | "too deep" | "too many";

export class RefusedEmbed extends Error {
  constructor(readonly reason: RefusedReason) {
    super(REFUSED_MESSAGES[reason]());
  }
}

const REFUSED_MESSAGES: Record<RefusedReason, () => string> = {
  circular: () => t("Circular embed"),
  "too deep": () => t("Embeds nested too deeply"),
  "too many": () => t("Too many embeds"),
};

export function embeddedNote(
  text: string,
  source: string,
  target: string,
  ancestry: readonly string[],
) {
  const fragment = target.includes("#")
    ? target.slice(target.indexOf("#") + 1)
    : "";
  const key = `${source}#${fragment}`;
  if (ancestry.includes(key)) {
    throw new RefusedEmbed("circular");
  }
  if (ancestry.length >= MAX_EMBED_DEPTH) {
    throw new RefusedEmbed("too deep");
  }
  const selection = noteFragment(text, fragment);
  if (!selection) {
    throw new MissingSection();
  }
  return {
    ...selection,
    ancestry: nestedAncestry(ancestry, key),
    sourceLine: text.slice(0, selection.from).split("\n").length - 1,
  };
}

/**
 * An embed's content, under the note's name when it shows the whole note: a
 * heading or block is only part of it and goes untitled.
 */
export function withNoteTitle(
  content: HTMLElement,
  target: string,
  source: string,
): HTMLElement[] {
  if (/#./.test(target)) {
    return [content];
  }
  const title = document.createElement("div");
  title.className = "note-embed-title";
  title.textContent = noteName(source) ?? "";
  return [title, content];
}
