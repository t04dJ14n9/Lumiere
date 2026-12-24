/**
 * Reads a base's filters and formulas, without evaluating them over files,
 * for which files that are not notes they could select or look up. Such a
 * file has no properties or tags, and only a canvas has links, so most filters
 * over notes cannot be true of it. The files notes and canvases link need not
 * be asked for to be found: their paths are known (`link-resolver.ts`). An
 * answer may name more files than the base uses; it names fewer only for a
 * `link()` to a file nothing links whose extension the base does not write,
 * which is then drawn as missing.
 */
import { extensionOf, splitLinktext } from "../../shared/vault-path";
import { tryParseExpr, type ExprNode } from "./ast";
import { Budget } from "./budget";
import { equals } from "./compare";
import type { EvalContext } from "./context";
import { combineFilters } from "./evaluate";
import { allScopes, anyScope, type FileScope } from "./file-scope";
import { LAMBDAS } from "./lambdas";
import { member } from "./members";
import { callMethod } from "./methods";
import { unary } from "./operators";
import { isAddress } from "./property-values";
import { createEvalContext, literal } from "./runtime";
import { filterExpressions } from "./syntax-problems";
import type { BaseDefinition, BaseFilter } from "./types";
import { NULL_VAL, bool, isTruthy, type RuntimeVal } from "./values";

/** The only files besides notes with links. */
const CANVASES: FileScope = { ext: "canvas" };

export function fileScope(definition: BaseDefinition): FileScope {
  const filters = [
    definition.filters,
    ...definition.views.map((view) => view.filters),
  ];
  const expressions = [
    ...filters.flatMap(filterExpressions),
    ...Object.values(definition.formulas),
    ...Object.values(definition.summaries),
  ];
  return anyScope([
    ...expressions.map((source) => lookupScope(tryParseExpr(source))),
    ...definition.views.map((view) =>
      filterScope(combineFilters(definition.filters, view.filters)),
    ),
  ]);
}

/** The files an expression finds by a link or a name. */
function lookupScope(node: unknown): FileScope {
  if (typeof node !== "object" || node === null) {
    return false;
  }
  const { kind, callee, value } = node as {
    kind?: string;
    callee?: ExprNode;
    value?: unknown;
  };
  // A text `[[…]]` compares as the link it writes.
  if (kind === "literal" && typeof value === "string") {
    const link = /^\[\[([^|\]]*)[^\]]*\]\]$/.exec(value);
    return link ? namedScope(link[1]!) : false;
  }
  const own =
    kind === "call" && callee ? callLookup(callee, node as CallNode) : false;
  return anyScope([own, ...Object.values(node).map(lookupScope)]);
}

type CallNode = Extract<ExprNode, { kind: "call" }>;

function callLookup(callee: ExprNode, { args }: CallNode): FileScope {
  if (callee.kind === "member") {
    return ["asfile", "linksto"].includes(callee.property.toLowerCase());
  }
  const name = callee.kind === "ident" ? callee.name.toLowerCase() : "";
  if (name === "file") {
    return true;
  }
  const [target] = args;
  return name === "link" && target ? targetScope(target) : false;
}

/**
 * The files of the extension a `link()` writes, as `"a.png"` and
 * `name + ".png"` do; a target read from the row or `this` writes none.
 */
function targetScope(target: ExprNode): FileScope {
  const isJoined = target.kind === "binary" && target.op === "+";
  const written = isJoined ? target.right : target;
  if (
    written.kind !== "literal" ||
    typeof written.value !== "string" ||
    isAddress(written.value)
  ) {
    return false;
  }
  // What is joined on ends a name: `.png` alone is no dot file here.
  return namedScope(isJoined ? `name${written.value}` : written.value);
}

/** A link with no extension, or `.md`, can only find a note. */
function namedScope(linktext: string): FileScope {
  const ext = extensionOf(splitLinktext(linktext).path).toLowerCase();
  return ["", "md", "markdown"].includes(ext) ? false : { ext };
}

function filterScope(filter: BaseFilter | undefined): FileScope {
  if (!filter) {
    return true;
  }
  switch (filter.kind) {
    case "expr": {
      const node = tryParseExpr(filter.expr);
      return node ? expressionScope(node) : false;
    }
    case "and":
      return allScopes(filter.items.map(filterScope));
    case "or":
      return anyScope(filter.items.map(filterScope));
    case "not":
      return true;
  }
}

function expressionScope(node: ExprNode): FileScope {
  const value = emptyFileValue(node);
  if (value) {
    return isTruthy(value);
  }
  switch (node.kind) {
    case "binary":
      return binaryScope(node.op, node.left, node.right);
    case "call":
      return callScope(node.callee, node.args);
    default:
      return true;
  }
}

/**
 * What `node` is for a file without properties, worked out by the evaluator's
 * own operations so that the two agree, or undefined when it depends on the
 * file or on something else.
 */
function emptyFileValue(node: ExprNode): RuntimeVal | undefined {
  try {
    return readEmpty(node);
  } catch {
    // It fails on such a file, which the view then says.
    return undefined;
  }
}

/** The evaluator's context for a file that has nothing. */
function emptyContext(): EvalContext {
  return createEvalContext({
    formulas: {},
    nowMs: Date.now(),
    budget: new Budget(),
    resolveLink: () => undefined,
  });
}

/** `this`, `note`, `file` and `formula`, whatever their case. */
const NOT_PROPERTIES = new Set(["file", "this", "note", "formula"]);

function readEmpty(node: ExprNode): RuntimeVal | undefined {
  switch (node.kind) {
    case "literal":
      return literal(node.value);
    case "ident":
      return NOT_PROPERTIES.has(node.name.toLowerCase()) ? undefined : NULL_VAL;
    case "member":
    case "index":
      return emptyRead(node);
    case "unary": {
      const arg = emptyFileValue(node.arg);
      return arg && unary(node.op, arg);
    }
    case "binary":
      return emptyEquality(node.op, node.left, node.right);
    case "call":
      return emptyCall(node.callee, node.args);
    default:
      return undefined;
  }
}

/** `note.x`, `x.y` and `x[0]`. */
function emptyRead(
  node: Extract<ExprNode, { kind: "member" | "index" }>,
): RuntimeVal | undefined {
  if (node.object.kind === "ident" && node.object.name === "note") {
    return NULL_VAL;
  }
  const object = emptyFileValue(node.object);
  if (!object) {
    return undefined;
  }
  if (node.kind === "member") {
    return member(object, node.property, emptyContext());
  }
  return object.kind === "null" ? NULL_VAL : undefined;
}

function emptyEquality(
  op: string,
  left: ExprNode,
  right: ExprNode,
): RuntimeVal | undefined {
  if (op !== "==" && op !== "!=") {
    return undefined;
  }
  const a = emptyFileValue(left);
  const b = emptyFileValue(right);
  if (!a || !b) {
    return undefined;
  }
  return bool(equals(a, b, emptyContext()) === (op === "=="));
}

function emptyCall(callee: ExprNode, args: ExprNode[]): RuntimeVal | undefined {
  if (callee.kind !== "member") {
    return undefined;
  }
  const name = callee.property;
  const receiver = emptyFileValue(callee.object);
  // These read their arguments their own way.
  if (!receiver || name === "if" || LAMBDAS.has(name.toLowerCase())) {
    return undefined;
  }
  // Nearly every function of an empty value is empty, whatever `this` it gets.
  const values = args.map((arg) =>
    receiver.kind === "null" && isThis(arg) ? NULL_VAL : emptyFileValue(arg),
  );
  if (!values.every((value) => value !== undefined)) {
    return undefined;
  }
  return callMethod({ name, receiver, args: values }, emptyContext());
}

/** `this` or `this.file`. */
function isThis(node: ExprNode): boolean {
  const named = node.kind === "member" ? node.object : node;
  return (
    named.kind === "ident" &&
    named.name.toLowerCase() === "this" &&
    (node.kind !== "member" || node.property.toLowerCase() === "file")
  );
}

function binaryScope(op: string, left: ExprNode, right: ExprNode): FileScope {
  if (op === "&&") {
    return allScopes([expressionScope(left), expressionScope(right)]);
  }
  if (op === "||") {
    return anyScope([expressionScope(left), expressionScope(right)]);
  }
  if (["<", ">", "<=", ">="].includes(op)) {
    // An empty side makes a comparison false, whatever the other is.
    return ![left, right].some((side) => emptyFileValue(side)?.kind === "null");
  }
  if (op !== "==") {
    return true;
  }
  return allScopes([extensionScope(left, right), extensionScope(right, left)]);
}

/** `file.ext == "png"`, read with `file.ext` on the left. */
function extensionScope(field: ExprNode, other: ExprNode): FileScope {
  if (
    !isFileField(field, "ext") ||
    other.kind !== "literal" ||
    typeof other.value !== "string"
  ) {
    return true;
  }
  const ext = other.value.toLowerCase();
  // Notes are always sent.
  return ext === "md" || ext === "markdown" ? false : { ext };
}

function isFileField(node: ExprNode, field: string): boolean {
  return (
    node.kind === "member" &&
    node.object.kind === "ident" &&
    node.object.name === "file" &&
    node.property.toLowerCase() === field
  );
}

function callScope(callee: ExprNode, args: ExprNode[]): FileScope {
  if (callee.kind !== "member") {
    return true;
  }
  const method = callee.property.toLowerCase();
  const { object } = callee;
  if (object.kind === "ident" && object.name === "file") {
    if (method === "haslink") {
      return CANVASES;
    }
    if (method === "hastag" || method === "hasproperty") {
      return false;
    }
    const folder = args[0];
    return method === "infolder" && folder?.kind === "literal"
      ? { folder: String(folder.value).replace(/\\/g, "/") }
      : true;
  }
  if (method !== "contains" && method !== "containsany") {
    return true;
  }
  if (isFileField(object, "links")) {
    return CANVASES;
  }
  return !isFileField(object, "tags") && !isFileField(object, "embeds");
}
