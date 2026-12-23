import type { Node, YAMLMap } from "yaml";
import { isJsonHeader, type headerParts } from "./header-parts";
import { yamlKey, type PropertyChange } from "./yaml-value";

type Header = NonNullable<ReturnType<typeof headerParts>>;

/**
 * A valueless property added before a flow header's `}`, the rest of the
 * header as it was. The null is spelled out: yaml writes the key alone there,
 * which the sheet cannot edit.
 */
export function addedFlowEntry(
  header: Header,
  map: YAMLMap,
  key: string,
): PropertyChange {
  const { body, offset, eol } = header;
  const quoted = isJsonHeader(body) || /[,[\]{}]/.test(key);
  const entry = `${quoted ? JSON.stringify(key) : yamlKey(key)}: null`;
  const change = (from: number, to: number, insert: string) => ({
    from: offset + from,
    to: offset + to,
    insert,
  });
  const close = map.range![1] - 1;
  const last = map.items.at(-1);
  if (!last) {
    return change(close, close, entry);
  }
  const keyRange = (last.key as Node).range!;
  const end = ((last.value as Node | null)?.range ?? keyRange)[1];
  const lineStart = body.lastIndexOf("\n", keyRange[0] - 1) + 1;
  const indent = body.slice(lineStart, keyRange[0]);
  const separator = /^[ \t]*$/.test(indent) ? eol + indent : " ";
  if (/^(?:\s|#.*\n)*,/.test(body.slice(end, close))) {
    const at = body.slice(0, close).trimEnd().length;
    return change(at, at, separator + entry);
  }
  // A comment on the last entry's line stays there, after the new comma.
  const lineEnd = body.indexOf("\n", end);
  const stop = lineEnd < 0 || lineEnd > close ? close : lineEnd;
  const rest = body.slice(end, stop).trimEnd();
  return change(end, end + rest.length, `,${rest}${separator}${entry}`);
}
