import { iconHTML } from "./icons";
import type { IconNode } from "lucide";

/**
 * Any Lucide icon by its name, `arrow-right` with or without `lucide-`, as
 * SVG; a question mark for a name there is none of. The whole set is large,
 * so it loads with the first icon asked for, from a script of its own
 * (scripts/build.mjs).
 */
export async function lucideIcon(name: string): Promise<string> {
  const icons = (await import("./lucide-icons")) as unknown as Record<
    string,
    unknown
  >;
  const exported = name
    .trim()
    .toLowerCase()
    .replace(/^lucide-/, "")
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
  const node = Object.hasOwn(icons, exported) ? icons[exported] : undefined;
  return iconHTML(
    (Array.isArray(node) ? node : icons.CircleHelp) as IconNode,
    "bases-icon",
  );
}
