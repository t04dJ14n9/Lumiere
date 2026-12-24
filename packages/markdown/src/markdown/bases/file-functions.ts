import type { EvalContext } from "./context";
import { folderOfPath } from "./file-fields";
import { functionTable } from "./functions";
import { tagMatches } from "./list-functions";
import { contentText, toText } from "./text";
import type { BaseNoteEntry } from "./types";
import { bool, type RuntimeVal } from "./values";

/** Whole folder names, sub-folders included; `""` and `/` hold every file. */
function inFolder(entry: BaseNoteEntry, raw: string): boolean {
  const target = raw.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const folder = folderOfPath(entry.path).replace(/^\/+|\/+$/g, "");
  return !target || folder === target || folder.startsWith(`${target}/`);
}

/** A target that resolves is matched by file; any other by its exact text. */
function hasLink(
  entry: BaseNoteEntry,
  wanted: RuntimeVal,
  ctx: EvalContext,
): boolean {
  if (wanted.kind === "file" || wanted.kind === "this") {
    return entry.resolved?.includes(wanted.entry.path) ?? false;
  }
  const written = contentText(wanted);
  const file = ctx.resolveLink(written);
  if (file) {
    return entry.resolved?.includes(file.path) ?? false;
  }
  return entry.links.includes(written);
}

export const FILE_FUNCTIONS = functionTable<BaseNoteEntry>({
  asLink: {
    params: [["display", "any"]],
    required: 0,
    run: (entry, [display]) => ({
      kind: "link",
      target: entry.path,
      ...(display && display.kind !== "null" && { display }),
    }),
  },
  hasLink: {
    params: [["otherFile", "target"]],
    run: (entry, [other], ctx) => bool(hasLink(entry, other!, ctx)),
  },
  hasProperty: {
    params: [["name", "string"]],
    run: (entry, [name]) =>
      bool(Object.hasOwn(entry.frontmatter ?? {}, contentText(name!))),
  },
  hasTag: {
    rest: ["values", "string"],
    run: (entry, args) =>
      bool(
        args.some((wanted) =>
          entry.tags.some((tag) => tagMatches(tag, toText(wanted))),
        ),
      ),
  },
  inFolder: {
    params: [["folder", "string"]],
    run: (entry, [folder]) => bool(inFolder(entry, contentText(folder!))),
  },
});
