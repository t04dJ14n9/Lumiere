/**
 * A small evaluator of VS Code's when-clauses, for the operators VSCodian's
 * menus use: `&&`, `||`, `!`, parentheses, a bare key, and `==` / `!=` against
 * a quoted string or `true` / `false`. Anything else throws, so a clause
 * written with another operator is never read as true by mistake.
 *
 * A key the context does not know is undefined: a bare key is then false,
 * `== x` is false and `!= x` is true, as in VS Code.
 */
export type WhenContext = (key: string) => string | boolean | undefined;

type Token = string;

const TOKEN = /\s*(&&|\|\||==|!=|[()!]|'[^']*'|[A-Za-z0-9_.-]+)/uy;

function tokens(clause: string): Token[] {
  const found: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < clause.length) {
    const match = TOKEN.exec(clause);
    if (!match) {
      if (clause.slice(TOKEN.lastIndex).trim() === "") {
        break;
      }
      throw new Error(
        `Unsupported when-clause near "${clause.slice(TOKEN.lastIndex)}"`,
      );
    }
    found.push(match[1]!);
  }
  return found;
}

export function evaluateWhen(clause: string, context: WhenContext): boolean {
  const input = tokens(clause);
  let position = 0;
  const next = (): Token | undefined => input[position++];
  const peek = (): Token | undefined => input[position];

  const operand = (): string | boolean | undefined => {
    const word = next();
    if (word === undefined) {
      throw new Error(`Unfinished when-clause "${clause}"`);
    }
    if (word.startsWith("'")) {
      return word.slice(1, -1);
    }
    return word === "true" || word === "false"
      ? word === "true"
      : context(word);
  };

  const term = (): boolean => {
    if (peek() === "!") {
      next();
      return !term();
    }
    if (peek() === "(") {
      next();
      const inner = or();
      if (next() !== ")") {
        throw new Error(`Unbalanced parentheses in "${clause}"`);
      }
      return inner;
    }
    const key = next()!;
    const value = context(key);
    const operator = peek();
    if (operator !== "==" && operator !== "!=") {
      return Boolean(value);
    }
    next();
    const expected = operand();
    const equal = value !== undefined && String(value) === String(expected);
    return operator === "==" ? equal : !equal;
  };

  const and = (): boolean => {
    let result = term();
    while (peek() === "&&") {
      next();
      const right = term();
      result = result && right;
    }
    return result;
  };

  const or = (): boolean => {
    let result = and();
    while (peek() === "||") {
      next();
      const right = and();
      result = result || right;
    }
    return result;
  };

  const result = or();
  if (position < input.length) {
    throw new Error(`Unexpected "${peek()}" in when-clause "${clause}"`);
  }
  return result;
}
