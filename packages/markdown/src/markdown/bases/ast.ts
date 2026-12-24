import { t } from "@workshop/l10n";
import { BaseSyntaxError, parseError } from "./errors";
import { tokenizeExpr, type Token } from "./lexer";

export type BinaryOp =
  | "||"
  | "&&"
  | "=="
  | "!="
  | "<"
  | ">"
  | "<="
  | ">="
  | "+"
  | "-"
  | "*"
  | "/"
  | "%";

export type ExprNode =
  | { kind: "literal"; value: string | number | boolean | null }
  | { kind: "regexp"; pattern: string; flags: string }
  | { kind: "list"; items: ExprNode[] }
  | { kind: "ident"; name: string }
  | { kind: "unary"; op: "!" | "-"; arg: ExprNode }
  | { kind: "binary"; op: BinaryOp; left: ExprNode; right: ExprNode }
  | { kind: "member"; object: ExprNode; property: string }
  | { kind: "index"; object: ExprNode; index: ExprNode }
  | { kind: "call"; callee: ExprNode; args: ExprNode[] };

/** Binary operators, loosest first; each level is left-associative. */
const PRECEDENCE: readonly (readonly BinaryOp[])[] = [
  ["||"],
  ["&&"],
  ["==", "!="],
  ["<", ">", "<=", ">="],
  ["+", "-"],
  ["*", "/", "%"],
];

const KEYWORDS: ReadonlyMap<string, boolean | null> = new Map([
  ["true", true],
  ["false", false],
  ["null", null],
]);

class ExprParser {
  private pos = 0;

  constructor(private readonly tokens: Token[]) {}

  parse(): ExprNode {
    if (this.tokens.length === 0) {
      return { kind: "literal", value: null };
    }
    const node = this.parseBinary(0);
    if (this.pos < this.tokens.length) {
      // Where the whole expression before the leftover ends.
      throw parseError(this.tokens[this.pos - 1]!.end);
    }
    return node;
  }

  private parseBinary(level: number): ExprNode {
    const ops = PRECEDENCE[level];
    if (!ops) {
      return this.parseUnary();
    }
    let left = this.parseBinary(level + 1);
    for (let op = this.matchOp(ops); op; op = this.matchOp(ops)) {
      left = { kind: "binary", op, left, right: this.parseBinary(level + 1) };
    }
    return left;
  }

  private matchOp<Op extends string>(ops: readonly Op[]): Op | undefined {
    const token = this.tokens[this.pos];
    if (
      token?.kind === "op" &&
      (ops as readonly string[]).includes(token.value)
    ) {
      this.pos += 1;
      return token.value as Op;
    }
    return undefined;
  }

  private matchPunc(value: string): boolean {
    const token = this.tokens[this.pos];
    if (token?.kind === "punc" && token.value === value) {
      this.pos += 1;
      return true;
    }
    return false;
  }

  private expect(punc: string): void {
    if (!this.matchPunc(punc)) {
      throw parseError(0);
    }
  }

  private parseUnary(): ExprNode {
    const op = this.matchOp(["!", "-"] as const);
    return op
      ? { kind: "unary", op, arg: this.parseUnary() }
      : this.parsePostfix();
  }

  private parsePostfix(): ExprNode {
    let node = this.parsePrimary();
    for (;;) {
      if (this.matchPunc(".")) {
        node = { kind: "member", object: node, property: this.parseName() };
      } else if (this.matchPunc("(")) {
        node = this.parseCall(node);
      } else if (this.matchPunc("[")) {
        const index = this.parseBinary(0);
        this.expect("]");
        node = { kind: "index", object: node, index };
      } else {
        return node;
      }
    }
  }

  private parseName(): string {
    const next = this.tokens[this.pos++];
    if (next?.kind !== "ident") {
      throw parseError(0);
    }
    return next.value;
  }

  private parseCall(callee: ExprNode): ExprNode {
    if (callee.kind !== "ident" && callee.kind !== "member") {
      throw new BaseSyntaxError(t("Invalid function name"));
    }
    return { kind: "call", callee, args: this.parseItems(")") };
  }

  /** Expressions parted by commas, none trailing, up to `closing`. */
  private parseItems(closing: string): ExprNode[] {
    const items: ExprNode[] = [];
    if (this.matchPunc(closing)) {
      return items;
    }
    do {
      items.push(this.parseBinary(0));
    } while (this.matchPunc(","));
    this.expect(closing);
    return items;
  }

  private parsePrimary(): ExprNode {
    if (this.matchPunc("(")) {
      const inner = this.parseBinary(0);
      this.expect(")");
      return inner;
    }
    if (this.matchPunc("[")) {
      return { kind: "list", items: this.parseItems("]") };
    }
    return tokenToNode(this.tokens[this.pos++]);
  }
}

function tokenToNode(token: Token | undefined): ExprNode {
  if (token?.kind === "number" || token?.kind === "string") {
    return { kind: "literal", value: token.value };
  }
  if (token?.kind === "regexp") {
    return { kind: "regexp", pattern: token.pattern, flags: token.flags };
  }
  if (token?.kind !== "ident") {
    throw parseError(0);
  }
  const keyword = KEYWORDS.get(token.value);
  return keyword === undefined
    ? { kind: "ident", name: token.value }
    : { kind: "literal", value: keyword };
}

const parsed = new Map<string, ExprNode | BaseSyntaxError>();

function parseSource(source: string): ExprNode | BaseSyntaxError {
  try {
    return new ExprParser(tokenizeExpr(source)).parse();
  } catch (error) {
    // A stack run out on deep nesting does not parse either.
    return error instanceof BaseSyntaxError ? error : parseError(0);
  }
}

/** The expression's tree; throws `BaseSyntaxError` when it does not parse. */
export function parseExpr(source: string): ExprNode {
  let result = parsed.get(source);
  if (!result) {
    result = parseSource(source);
    parsed.set(source, result);
  }
  if (result instanceof BaseSyntaxError) {
    throw result;
  }
  return result;
}

/** The tree, or undefined for what does not parse: false, or empty, for every file. */
export function tryParseExpr(source: string): ExprNode | undefined {
  try {
    return parseExpr(source);
  } catch {
    return undefined;
  }
}
