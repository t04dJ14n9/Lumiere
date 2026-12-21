// Offline migration for a VS Code/Cursor settings.json. Keep comments,
// trailing commas and unrelated settings exactly where the user put them.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyEdits,
  modify,
  parseTree,
  type Node,
  type Edit,
  type ParseError,
} from "jsonc-parser";

function properties(node: Node) {
  const result = new Map<string, Node>();
  for (const prop of node.children ?? []) {
    const [key, value] = prop.children ?? [];
    if (!key || !value || key.type !== "string" || result.has(key.value)) {
      throw new Error(
        "Duplicate or invalid setting. Resolve it before migration.",
      );
    }
    result.set(key.value as string, prop);
  }
  return result;
}
function replace(node: Node, content: string): Edit {
  return {
    offset: node.offset,
    length: node.length,
    content: JSON.stringify(content),
  };
}
function editorEdits(node: Node): Edit[] {
  const edits: Edit[] = [];
  for (const prop of properties(node).values()) {
    const editor = prop.children![1]!;
    if (
      editor.type === "string" &&
      ["lumiere.markdown.editor", "lumiere.pdf.viewer"].includes(editor.value)
    ) {
      edits.push(
        replace(editor, editor.value.replace(/^lumiere\./, "vscodian.")),
      );
    }
  }
  return edits;
}

export function migrateSettings(text: string, keepAnnotations = false): string {
  const errors: ParseError[] = [];
  const root = parseTree(text, errors, { allowTrailingComma: true });
  if (!root || root.type !== "object" || errors.length) {
    throw new Error(
      "Expected a valid settings.json object with optional comments.",
    );
  }
  const settings = properties(root);
  const edits: Edit[] = [];
  for (const [key, prop] of settings) {
    if (key.startsWith("lumiere.")) {
      const renamed = key.replace(/^lumiere\./, "vscodian.");
      if (settings.has(renamed)) {
        throw new Error(
          "Both names exist for " + renamed + ". Resolve the conflict first.",
        );
      }
      edits.push(replace(prop.children![0]!, renamed));
    }
    if (
      key === "workbench.editorAssociations" &&
      prop.children?.[1]?.type === "object"
    ) {
      edits.push(...editorEdits(prop.children[1]));
    }
  }
  const result = applyEdits(text, edits);
  if (
    !keepAnnotations ||
    settings.has("lumiere.pdf.annotations.folder") ||
    settings.has("vscodian.pdf.annotations.folder")
  ) {
    return result;
  }
  return applyEdits(
    result,
    modify(
      result,
      ["vscodian.pdf.annotations.folder"],
      ".lumiere/pdf-annotations",
      {
        formattingOptions: {
          tabSize: 2,
          insertSpaces: true,
          eol: text.includes("\r\n") ? "\r\n" : "\n",
        },
      },
    ),
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [source, destination, flag, ...extra] = process.argv.slice(2);
  if (
    !source ||
    !destination ||
    extra.length ||
    (flag && flag !== "--keep-annotations")
  ) {
    throw new Error(
      "Usage: pnpm exec tsx scripts/migrate-settings.ts settings.json new.json [--keep-annotations]",
    );
  }
  // Never overwrite user settings or expose their contents on stdout.
  const input = readFileSync(source, "utf8");
  writeFileSync(
    destination,
    migrateSettings(input, flag === "--keep-annotations"),
    { flag: "wx", mode: 0o600 },
  );
}
