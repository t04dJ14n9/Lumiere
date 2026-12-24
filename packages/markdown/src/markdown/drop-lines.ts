import type { Text } from "@codemirror/state";

/**
 * The changes that take the lines `numbers` (ascending, each once) out of
 * `doc`, line breaks and all. A line goes with the break before it, or, when
 * every line above goes too, with the one after it.
 */
export function dropLines(
  doc: Text,
  numbers: readonly number[],
): { from: number; to: number }[] {
  return numbers.map((number, index) => {
    const { from, to } = doc.line(number);
    return number === index + 1
      ? { from, to: Math.min(to + 1, doc.length) }
      : { from: from - 1, to };
  });
}
