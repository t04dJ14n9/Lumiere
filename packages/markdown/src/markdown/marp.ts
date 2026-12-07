import { headerParts } from "./properties/frontmatter";

/**
 * Marp for VS Code treats a Markdown file as a deck when frontmatter at the
 * start of the file contains `marp: true` (the value is exactly `true`).
 * The pattern matches marp-vscode's own check.
 */
const MARP_LINE = /^(marp\s*: +)(.*)\s*$/m;

export function isMarpDocument(source: string): boolean {
  const text = stripBom(source);
  const header = headerParts(text);
  if (!header || marpFence(text, header) !== "---") {
    return false;
  }
  return MARP_LINE.exec(header.body)?.[2] === "true";
}

/** Insert or flip the `marp` flag. Other frontmatter bytes stay put. */
export function setMarpEnabled(source: string, enabled: boolean): string {
  const bom = source.charCodeAt(0) === 0xfeff ? "\uFEFF" : "";
  const text = bom ? source.slice(1) : source;
  const header = headerParts(text);
  if (!header || !marpFence(text, header)) {
    if (!enabled) {
      return source;
    }
    return `${bom}---\nmarp: true\n---\n\n${text}`;
  }
  const body = rewriteMarpLine(header.body, enabled, header.eol);
  if (body === header.body) {
    return source;
  }
  const closingAt = header.offset + header.body.length;
  return bom + text.slice(0, header.offset) + body + text.slice(closingAt);
}

function rewriteMarpLine(body: string, enabled: boolean, eol: string): string {
  const value = enabled ? "true" : "false";
  const line = MARP_LINE.exec(body);
  if (!line) {
    if (!enabled) {
      return body;
    }
    return `marp: ${value}${eol}${body}`;
  }
  if (line[2] === value) {
    return body;
  }
  // Only the flag: the match also holds the line break after it (`\s*`), and
  // when the flag is the last property that is the break before the fence.
  const start = line.index;
  const [, key = "", current = ""] = line;
  const end = start + key.length + current.length;
  return body.slice(0, start) + `marp: ${value}` + body.slice(end);
}

function stripBom(source: string): string {
  return source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
}

/** Marp historically skipped a non-ASCII-padded dot fence when looking for
 * its deck delimiter. Only edit flags inside the actual YAML header. */
function marpFence(
  text: string,
  header: NonNullable<ReturnType<typeof headerParts>>,
): string | undefined {
  const closingAt = header.offset + header.body.length;
  if (text.startsWith("---", closingAt)) {
    return "---";
  }
  return /^(---|\.\.\.)[ \t]*$/m.exec(text.slice(closingAt))?.[1];
}
