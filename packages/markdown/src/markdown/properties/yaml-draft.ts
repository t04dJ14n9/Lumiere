import type { Document } from "yaml";
import { loadYaml } from "./load-yaml";
import {
  type PropertyValue,
  plainPropertyDates,
  propertyYamlInput,
  settablePropertyNode,
  settablePropertyValue,
} from "./values";
import { yamlSourceStart } from "./yaml-source-edit";

/** Only independently round-trippable drafts can safely be shown as JSON. */
export function propertyYamlDraft(
  body: string,
  node: unknown,
  value: unknown,
  document?: Document,
): string | undefined {
  if (!settablePropertyNode(node, document) || !settablePropertyValue(value)) {
    return undefined;
  }
  // A top-level alias edits a copy of its target, without copying its anchor.
  const text =
    loadYaml().isAlias(node) && document
      ? propertyYamlSource(body, node.resolve(document), undefined, true)
      : propertyYamlSource(body, node, document);
  if (text === undefined) {
    return undefined;
  }
  const parsed = propertyYamlInput(text);
  return parsed !== undefined &&
    yamlDraftEqual(parsed, plainPropertyDates(value))
    ? text
    : undefined;
}

/** Remove only the property's outer indentation, keeping nested YAML verbatim. */
export function propertyYamlSource(
  body: string,
  node: unknown,
  document?: Document,
  skipAnchor = false,
): string | undefined {
  if (!loadYaml().isNode(node) || !node.range) {
    return undefined;
  }
  const start = skipAnchor
    ? node.range[0]
    : yamlSourceStart(body, node, document);
  if (start === undefined) {
    return undefined;
  }
  const lineStart = body.lastIndexOf("\n", start - 1) + 1;
  const indent = /^ */.exec(body.slice(lineStart))![0];
  return body
    .slice(start, node.range[1])
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line, index) =>
      index > 0 && line.startsWith(indent) ? line.slice(indent.length) : line,
    )
    .join("\n");
}

/** Reuse source text only when it parses independently to the same value. */
function yamlDraftEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }
  if (
    !left ||
    !right ||
    typeof left !== "object" ||
    typeof right !== "object" ||
    Array.isArray(left) !== Array.isArray(right)
  ) {
    return false;
  }
  const keys = Object.keys(left);
  const rightKeys = Object.keys(right);
  const leftValues = Object.values(left);
  const rightValues = Object.values(right);
  return (
    keys.length === rightKeys.length &&
    keys.every(
      (key, index) =>
        key === rightKeys[index] &&
        yamlDraftEqual(leftValues[index], rightValues[index]),
    )
  );
}

/** The outer comments already sit outside the range the YAML edit replaces. */
export function jsonAsYamlDraft(
  value: PropertyValue,
  previous: unknown,
): string {
  const { Document } = loadYaml();
  const draft = new Document(value);
  copyComments(previous, draft.contents, true);
  return draft.toString({ lineWidth: 0, blockQuote: false }).trimEnd();
}

function copyComments(previous: unknown, next: unknown, root = false): void {
  const { isNode, isMap, isSeq, isScalar } = loadYaml();
  if (!isNode(previous) || !isNode(next)) {
    return;
  }
  if (!root) {
    next.comment = previous.comment ?? null;
    next.commentBefore = previous.commentBefore ?? null;
  }
  if (isSeq(previous) && isSeq(next)) {
    next.items.forEach((item, index) =>
      copyComments(previous.items[index], item),
    );
  }
  if (isMap(previous) && isMap(next)) {
    const pairs = new Map(
      previous.items.map((pair) => [String(pair.key), pair]),
    );
    for (const pair of next.items) {
      const old = pairs.get(String(pair.key));
      if (old && isScalar(old.key)) {
        copyComments(old.key, pair.key);
        copyComments(old.value, pair.value);
      }
    }
  }
}
