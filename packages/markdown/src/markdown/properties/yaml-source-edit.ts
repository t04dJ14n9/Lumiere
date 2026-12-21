import type { Document, Node } from "yaml";
import { loadYaml } from "./load-yaml";
import type { headerParts } from "./header-parts";
import { valueStart, type PropertyChange } from "./yaml-value";

/** YAML node ranges start after tags and anchors. Include both on read and replacement. */
export function yamlSourceStart(
  body: string,
  node: Node,
  document?: Document,
): number | undefined {
  if (!node.range) {
    return undefined;
  }
  if (!node.tag) {
    return valueStart(body, node.range[0], node.anchor);
  }
  const map = document?.contents;
  const key = loadYaml().isMap(map)
    ? map.items.find((pair) => pair.value === node)?.key
    : undefined;
  if (!loadYaml().isNode(key) || !key.range) {
    return undefined;
  }
  const from = key.range[1];
  const prefix = body.slice(from, node.range[0]);
  const match = /^(?:[\s:]|#[^\n]*\n)*(?=[!&])/.exec(prefix);
  return match ? from + match[0].length : undefined;
}

/** Keep the validated draft as text; decoding and serializing would lose comments. */
export function setPropertyYamlChange(
  source: string,
  header: NonNullable<ReturnType<typeof headerParts>> & { document: Document },
  node: unknown,
  draft: string,
): PropertyChange | undefined {
  if (!loadYaml().isNode(node) || !node.range) {
    return undefined;
  }
  const start = yamlSourceStart(header.body, node, header.document);
  if (start === undefined) {
    return undefined;
  }
  const lineStart = header.body.lastIndexOf("\n", start - 1) + 1;
  const prefix = header.body.slice(lineStart, start);
  const inline = /\S/.test(prefix);
  const text = draft.replace(/\r\n/g, "\n");
  const contents = loadYaml().parseDocument(text).contents;
  const blockCollection =
    (loadYaml().isMap(contents) || loadYaml().isSeq(contents)) &&
    !contents.flow;
  const startsOnNewLine = inline && (blockCollection || /^\s*#/.test(text));
  const indent = /^ */.exec(prefix)![0] + (startsOnNewLine ? "  " : "");
  let insert = text
    .split("\n")
    .map((line, index) => (index > 0 && line ? indent + line : line))
    .join(header.eol);
  if (startsOnNewLine) {
    insert = header.eol + indent + insert;
  } else if (source[header.offset + start - 1] === ":") {
    insert = " " + insert;
  }
  const from =
    header.offset +
    (startsOnNewLine ? lineStart + prefix.trimEnd().length : start);
  const to = header.offset + node.range[1];
  if (source.slice(from, to).endsWith("\n") && !insert.endsWith("\n")) {
    insert += header.eol;
  }
  return { from, to, insert };
}
