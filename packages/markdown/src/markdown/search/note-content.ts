/** What a search reads out of a note or canvas, given with `\n` line breaks. */
import { loadYaml } from "../properties/load-yaml";
import { metadata } from "../metadata";
import { canvasData } from "./canvas";

export interface NoteTag {
  name: string;
  /** Where it is written; absent when only the index's tag names are known. */
  place?: { from: number; to: number; inHeader: boolean };
}

export function noteTagPlaces(text: string): NoteTag[] {
  // Frontmatter tags are placed at the whole header, which starts the note.
  const header = /^---\n[\s\S]*?\n(?:---|\.\.\.)(?=\n|$)/.exec(text);
  return metadata(text).tags.map(({ tag, position }) => ({
    name: tag,
    place: {
      from: position.start.offset,
      to: position.end.offset,
      inHeader: position.start.offset < (header?.[0].length ?? 0),
    },
  }));
}

export function noteProperties(text: string): Record<string, unknown> {
  const header = /^---\n([\s\S]*?)\n(?:---|\.\.\.)(?:\n|$)/.exec(text);
  if (!header) {
    return {};
  }
  const document = loadYaml().parseDocument(header[1]!, { uniqueKeys: true });
  if (document.errors.length) {
    return {};
  }
  try {
    const value: unknown = document.toJS({ maxAliasCount: 100 });
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/**
 * The text of each text card, as they lie on the canvas. As in Obsidian,
 * nothing else on it is searched.
 */
export function canvasCards(source: string): string[] {
  return canvasData(source)
    .nodes.filter((node) => node.type === "text")
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((node) => (node.text ?? "").replace(/\r\n/g, "\n"));
}
