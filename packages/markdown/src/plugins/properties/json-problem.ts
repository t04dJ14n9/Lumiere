/** Where a JSON draft stops being JSON, and what the parser says there. */
export interface JsonProblem {
  /** Offset in the draft. */
  at: number;
  line: number;
  column: number;
  detail: string;
}

const JSON_WORD =
  /"(?:[^"\\\n]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[{}[\],:]/g;

export function jsonProblem(text: string): JsonProblem | undefined {
  try {
    JSON.parse(text);
    return undefined;
  } catch (error) {
    const { message } = error as Error;
    // V8 gives no position for a stray word, so look for the first text that
    // is no part of JSON.
    const stray = text
      .replace(JSON_WORD, (word) => " ".repeat(word.length))
      .search(/\S/);
    const position = /at position (\d+)/.exec(message)?.[1];
    const at = Number(position ?? (stray < 0 ? text.length : stray));
    const before = text.slice(0, at).split("\n");
    return {
      at,
      line: before.length,
      column: before.at(-1)!.length + 1,
      detail: message.replace(
        /(?: in JSON)? at position.*$|, (?:\.\.\.)?".*"(?:\.\.\.)? is not valid JSON$/s,
        "",
      ),
    };
  }
}
