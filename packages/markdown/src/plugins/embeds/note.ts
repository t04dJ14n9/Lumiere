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

/**
 * Note embeds one render shows at once, the nested ones counted. Depth alone
 * does not bound the work: a note that embeds two notes, each of which embeds
 * two more, down twelve levels, shows 8,190. The size of the embed caches
 * (resource-cache.ts), which a render's embeds are meant to fit in.
 */
export const MAX_NOTE_EMBEDS = 256;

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

/**
 * What a render tree may still embed, found by the `ancestry` its passes pass
 * down: every embed of a pass and every pass nested in it share one count.
 */
const budgets = new WeakMap<readonly string[], { remaining: number }>();

/**
 * What the embed of a note section shows, or why it is refused. The embed
 * holds one of the render's `MAX_NOTE_EMBEDS` until it calls `release`, when it
 * is shown again or its pass ends.
 */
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
  const budget = budgets.get(ancestry) ?? { remaining: MAX_NOTE_EMBEDS };
  if (budget.remaining <= 0) {
    throw new RefusedEmbed("too many");
  }
  budget.remaining -= 1;
  const nested = [...ancestry, key];
  budgets.set(ancestry, budget);
  budgets.set(nested, budget);
  let isHeld = true;
  return {
    ...selection,
    ancestry: nested,
    sourceLine: text.slice(0, selection.from).split("\n").length - 1,
    release() {
      if (isHeld) {
        isHeld = false;
        budget.remaining += 1;
      }
    },
  };
}
