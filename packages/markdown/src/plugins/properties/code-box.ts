import { t } from "@workshop/l10n";
import { escape } from "../../markdown/html/helpers";
import { jsonProblem, type JsonProblem } from "./json-problem";

export type CodeKind = "json" | "yaml";

type Token = [type: string | undefined, text: string];

/** A longer value stays plain: its spans would slow the note's opening. */
const COLOUR_LIMIT = 10_000;

const JSON_TOKEN =
  /("(?:[^"\\\n]|\\.)*"?)(?=(\s*:)?)|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(true|false)|(null)|([{}[\],:])|[^"\d{}[\],:tfn-]+|./g;

function jsonTokens(text: string): Token[] {
  return [...text.matchAll(JSON_TOKEN)].map((match) => {
    const [all, string, colon, number, boolean, empty, punctuation] = match;
    if (string) {
      return [colon ? "property" : "string", all];
    }
    if (number) {
      return ["number", all];
    }
    if (boolean) {
      return ["boolean", all];
    }
    if (empty) {
      return ["constant", all];
    }
    return [punctuation ? "punctuation" : undefined, all];
  });
}

const YAML_LINE =
  /^(\s*(?:-(?:\s+|$))*)((?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#'"[{|>][^#]*?)(?=:(?:\s|$)))?(:(?=\s|$))?(\s*)(.*)$/s;

function yamlScalarType(text: string): string {
  if (/^(?:true|false|yes|no|on|off)$/i.test(text)) {
    return "boolean";
  }
  if (/^(?:null|~)$/i.test(text)) {
    return "constant";
  }
  if (
    /^[+-]?(?:0x[\da-fA-F]+|0o[0-7]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)$/.test(
      text,
    )
  ) {
    return "number";
  }
  return /^(?:[|>][+-]?\d*|[[\]{},])$/.test(text) ? "punctuation" : "string";
}

function yamlValueTokens(text: string): Token[] {
  const comment = /(^|\s+)#.*$/.exec(/^["']/.test(text) ? "" : text);
  const value = comment ? text.slice(0, comment.index) : text;
  const parts = /^[[{]/.test(value)
    ? (value.match(
        /"(?:[^"\\]|\\.)*"|'[^']*'|[[\]{},]|:\s|\s+|[^[\]{},:\s"']+|./g,
      ) ?? [])
    : [value];
  const tokens = parts.map((part): Token => {
    if (!part.trim()) {
      return [undefined, part];
    }
    return [part.startsWith(":") ? "punctuation" : yamlScalarType(part), part];
  });
  return comment ? [...tokens, ["comment", comment[0]]] : tokens;
}

/** Line by line: enough for the small drafts a property holds. */
function yamlTokens(text: string): Token[] {
  let blockIndent: number | undefined;
  return text.split("\n").flatMap((line, index): Token[] => {
    const newline: Token[] = index ? [[undefined, "\n"]] : [];
    const indent = line.length - line.trimStart().length;
    if (blockIndent !== undefined && (!line.trim() || indent > blockIndent)) {
      return [...newline, ["string", line]];
    }
    const [, lead = "", key = "", colon = "", space = "", rest = ""] =
      YAML_LINE.exec(line) ?? [];
    blockIndent = /^[|>][+-]?\d*\s*(?:#.*)?$/.test(rest) ? indent : undefined;
    return [
      ...newline,
      ["punctuation", lead],
      ["property", key],
      ["punctuation", colon],
      [undefined, space],
      ...yamlValueTokens(rest),
    ];
  });
}

function codeTokens(text: string, kind: CodeKind): Token[] {
  if (text.length > COLOUR_LIMIT) {
    return [[undefined, text]];
  }
  return kind === "json" ? jsonTokens(text) : yamlTokens(text);
}

/**
 * The colouring over a code field, as code blocks colour it. A final empty
 * line gets a space, so it takes the height the textarea gives it.
 */
export function highlightData(text: string, kind: CodeKind): string {
  const html = codeTokens(text, kind)
    .map(([type, part]) =>
      type && part
        ? `<span class="token ${type}">${escape(part)}</span>`
        : escape(part),
    )
    .join("");
  return !text || text.endsWith("\n") ? `${html} ` : html;
}

/** A code field: the textarea that is edited, and on top its text in colours. */
export function codeBox(
  textarea: string,
  text: string,
  kind: CodeKind,
): string {
  return `<span class="property-code"><span class="property-code-paint" aria-hidden="true">${highlightData(text, kind)}</span>${textarea}</span>`;
}

export function paintCode(input: HTMLElement): void {
  const paint = input.previousElementSibling;
  if (paint?.classList.contains("property-code-paint")) {
    paint.innerHTML = highlightData(
      (input as HTMLTextAreaElement).value,
      input.dataset.propertyKind === "json" ? "json" : "yaml",
    );
  }
}

export function codeBoxOf(input: HTMLElement): HTMLElement | null {
  return input.closest?.<HTMLElement>(".property-code") ?? null;
}

/** How far a row's JSON or YAML is scrolled, shown or being edited. */
export function codeScrollTop(row: HTMLElement): number {
  const boxes = row.querySelectorAll(".mod-unknown, .property-code");
  return Math.max(0, ...[...boxes].map((box) => box.scrollTop));
}

export function scrollCode(row: HTMLElement, top: number): void {
  for (const box of row.querySelectorAll(".mod-unknown, .property-code")) {
    box.scrollTop = top;
  }
}

let problemCount = 0;

/**
 * Says under a code field why its draft was refused, and announces it. An
 * empty reason clears it. Returns whether the input is a code field.
 */
export function showCodeProblem(input: HTMLElement, reason: string): boolean {
  const box = codeBoxOf(input);
  if (!box) {
    return false;
  }
  problemNote(box)?.remove();
  box.toggleAttribute("data-property-invalid", reason !== "");
  if (!reason) {
    input.removeAttribute("aria-invalid");
    input.removeAttribute("aria-describedby");
    return true;
  }
  const note = input.ownerDocument.createElement("p");
  note.id = `property-code-problem-${++problemCount}`;
  note.className = "property-code-problem";
  note.setAttribute("role", "alert");
  note.textContent = reason;
  box.after(note);
  input.setAttribute("aria-invalid", "true");
  input.setAttribute("aria-describedby", note.id);
  return true;
}

function problemNote(box: HTMLElement): Element | null {
  const next = box.nextElementSibling;
  return next?.classList.contains("property-code-problem") ? next : null;
}

/** Once refused, a JSON draft's reason follows the typing until it is gone. */
export function reviewCodeProblem(input: HTMLElement): void {
  const box = codeBoxOf(input);
  const note = box && problemNote(box);
  if (!note) {
    return;
  }
  const reason = codeProblem(input);
  if (reason) {
    // The refusal was announced; each key after it is not.
    note.removeAttribute("role");
    note.textContent = reason;
  } else {
    showCodeProblem(input, "");
  }
}

/** Puts the caret where a refused JSON draft stops being JSON, in view. */
export function goToCodeProblem(input: HTMLElement): void {
  const field = input as HTMLTextAreaElement;
  const box = codeBoxOf(field);
  const problem = jsonDraftProblem(field);
  if (!box || !problem) {
    return;
  }
  field.setSelectionRange(problem.at, problem.at);
  if (box.scrollHeight <= box.clientHeight) {
    return;
  }
  const range = field.ownerDocument.createRange();
  const texts = field.ownerDocument.createTreeWalker(
    field.previousElementSibling!,
    NodeFilter.SHOW_TEXT,
  );
  let left = problem.at;
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    if (left <= text.length) {
      range.setStart(text, left);
      const { top, height } = range.getBoundingClientRect();
      const middle = box.getBoundingClientRect().top + box.clientHeight / 2;
      box.scrollTop += top + height / 2 - middle;
      return;
    }
    left -= text.length;
  }
}

function jsonDraftProblem(input: HTMLElement): JsonProblem | undefined {
  return input.dataset.propertyKind === "json"
    ? jsonProblem((input as HTMLTextAreaElement).value)
    : undefined;
}

/** What is wrong with a JSON draft, or undefined when it parses. */
export function codeProblem(input: HTMLElement): string | undefined {
  const problem = jsonDraftProblem(input);
  return (
    problem &&
    t("Line {0}, column {1}: {2}", problem.line, problem.column, problem.detail)
  );
}
