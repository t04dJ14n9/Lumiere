import type { Text } from "@codemirror/state";
import type { Tree } from "@lezer/common";
import type { Footnote } from "./footnote-extract";
const continuation = /^(?: {2,4}| {0,3}\t)/;
// The first group is what precedes the marker: any blockquote prefix and indent.
const definitionStart =
  /^((?: {0,3}>[ \t]?)* {0,3})\[\^([^\]\s]+)\]:[ \t]*(.*)$/;

/** Where the marker is on `line`, if a definition starts there. */
export function definitionMarker(line: string): number | undefined {
  return definitionStart.exec(line)?.[1]!.length;
}

/**
 * The definition that starts on line `number`, read as `footnoteDefinitions`
 * reads it (continuation lines included), if one does; the syntax tree's
 * word on code and the like is not asked.
 */
export function definitionOnLine(
  doc: Text,
  number: number,
): Footnote | undefined {
  const match = definitionStart.exec(doc.line(number).text);
  return match ? readDefinition(doc, number, match).note : undefined;
}

export function footnoteDefinitions(
  doc: Text,
  tree: Tree,
  range?: { from: number; to: number },
): Footnote[] {
  const definitions: Footnote[] = [];
  const last = range ? doc.lineAt(range.to).number : doc.lines;
  for (
    let number = range ? doc.lineAt(range.from).number : 1;
    number <= last;
    number++
  ) {
    const line = doc.line(number);
    const match = definitionStart.exec(line.text);
    if (!match) {
      continue;
    }
    if (excludedDefinition(tree, line.from + match[1]!.length)) {
      continue;
    }
    const parsed = readDefinition(doc, number, match);
    definitions.push(parsed.note);
    number = parsed.lastLine;
  }
  return definitions;
}

function excludedDefinition(tree: Tree, at: number): boolean {
  let node = tree.resolveInner(at, 1);
  while (node.parent) {
    if (
      [
        "FencedCode",
        "CodeBlock",
        "Frontmatter",
        "MathBlock",
        "ObsidianComment",
      ].includes(node.name)
    ) {
      return true;
    }
    node = node.parent;
  }
  return false;
}

function readDefinition(doc: Text, number: number, match: RegExpExecArray) {
  const line = doc.line(number);
  const parts = [match[3]!];
  // Body offsets exclude continuation indentation; segments retain the source map.
  const segments = [
    { from: line.to - match[3]!.length, to: line.to, offset: 0 },
  ];
  let to = line.to;
  let length = match[3]!.length;
  // A quoted definition continues only on lines quoted as deeply.
  const depth = match[1]!.split(">").length - 1;
  const quote = new RegExp(`^(?: {0,3}>[ \\t]?){${depth}}`);
  const unquoted = (at: number) => {
    const text = doc.line(at).text;
    const prefix = quote.exec(text);
    return prefix ? text.slice(prefix[0].length) : undefined;
  };
  while (number < doc.lines) {
    const next = doc.line(number + 1);
    const content = unquoted(number + 1);
    if (content === undefined) {
      break;
    }
    if (continuation.test(content)) {
      const text = content.replace(continuation, "");
      segments.push({
        from: next.to - text.length,
        to: next.to,
        offset: length + 1,
      });
      parts.push(text);
      length += text.length + 1;
      to = next.to;
      number++;
    } else if (
      !content.trim() &&
      number + 2 <= doc.lines &&
      continuation.test(unquoted(number + 2) ?? "")
    ) {
      parts.push("");
      length++;
      to = next.to;
      number++;
    } else {
      break;
    }
  }
  const note: Footnote = {
    label: match[2]!,
    from: line.from,
    marker: line.from + match[1]!.length,
    to,
    text: parts.join("\n"),
    references: [],
    segments,
    ...(depth > 0 && { quoted: true as const }),
  };
  return { note, lastLine: number };
}
