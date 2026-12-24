import { BaseSyntaxError } from "./errors";

/** A token and where in the source it ends. */
export type Token = Lexeme & { end: number };

type Lexeme =
  | { kind: "number"; value: number }
  | { kind: "string"; value: string }
  | { kind: "regexp"; pattern: string; flags: string }
  | { kind: "ident"; value: string }
  | { kind: "op"; value: string }
  /** Punctuation, and any character the language has no use for. */
  | { kind: "punc"; value: string };

const OPERATORS = /(?:\|\||&&|==|!=|<=|>=|[<>+\-*/%!])/y;
/** A letter, `_`, `$` or any character past ASCII; digits after the first. */
const NAME = /(?:[A-Za-z_$]|(?!\s)\P{ASCII})(?:[\w$]|(?!\s)\P{ASCII})*/uy;
const NUMBER = /\d+(?:\.\d*)?|\.\d+/y;
const STRING = /"(?:\\.|[^"\\\n\r])*"|'(?:\\.|[^'\\\n\r])*'/y;
/** A `/` inside a class does not end the expression. */
const REGEXP = /\/((?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+)\/([a-z]*)/iy;

/** Whether an operand, not an operator, may come after `prev`. */
function beforeOperand(prev: Token | undefined): boolean {
  if (!prev || prev.kind === "op") {
    return true;
  }
  return prev.kind === "punc" && !/^[)\]}]$/.test(prev.value);
}

/** The text a quoted literal stands for, read as JSON reads its escapes. */
function unquote(literal: string): string {
  const body = literal
    .slice(1, -1)
    .replace(/\\(.)|"|\p{Cc}/gu, (match, escaped: string | undefined) => {
      if (escaped !== undefined) {
        return escaped === "'" ? "'" : match;
      }
      return match === '"' ? '\\"' : JSON.stringify(match).slice(1, -1);
    });
  try {
    return JSON.parse(`"${body}"`) as string;
  } catch (error) {
    throw new BaseSyntaxError((error as Error).message);
  }
}

function regexpToken(pattern: string, flags: string): Lexeme {
  try {
    new RegExp(pattern, flags);
  } catch (error) {
    throw new BaseSyntaxError((error as Error).message);
  }
  return { kind: "regexp", pattern, flags };
}

/** `pattern`'s match starting at `at`. */
function matchAt(
  pattern: RegExp,
  source: string,
  at: number,
): RegExpExecArray | null {
  pattern.lastIndex = at;
  return pattern.exec(source);
}

interface Read {
  token: Lexeme;
  length: number;
}

interface Position {
  source: string;
  at: number;
  prev: Token | undefined;
}

/** The literal at a position, or undefined. */
function literalToken({ source, at, prev }: Position): Read | undefined {
  const string = matchAt(STRING, source, at)?.[0];
  if (string) {
    return {
      token: { kind: "string", value: unquote(string) },
      length: string.length,
    };
  }
  const regexp = beforeOperand(prev) ? matchAt(REGEXP, source, at) : null;
  if (regexp) {
    return {
      token: regexpToken(regexp[1]!, regexp[2]!),
      length: regexp[0].length,
    };
  }
  // After an operand, `.5` is a member access.
  const number =
    source[at] === "." && !beforeOperand(prev)
      ? null
      : matchAt(NUMBER, source, at);
  return number
    ? {
        token: { kind: "number", value: Number(number[0]) },
        length: number[0].length,
      }
    : undefined;
}

function nextToken(position: Position): Read {
  const literal = literalToken(position);
  if (literal) {
    return literal;
  }
  const { source, at } = position;
  const name = matchAt(NAME, source, at)?.[0];
  if (name) {
    return { token: { kind: "ident", value: name }, length: name.length };
  }
  const op = matchAt(OPERATORS, source, at)?.[0];
  if (op) {
    return { token: { kind: "op", value: op }, length: op.length };
  }
  return { token: { kind: "punc", value: source[at]! }, length: 1 };
}

export function tokenizeExpr(source: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < source.length) {
    if (/\s/.test(source[at]!)) {
      at += 1;
      continue;
    }
    const { token, length } = nextToken({ source, at, prev: tokens.at(-1) });
    at += length;
    tokens.push({ ...token, end: at });
  }
  return tokens;
}
