/**
 * Keeps the `<` and `>` a reader typed in a quoted Mermaid label.
 *
 * Mermaid hands a label to an HTML sanitizer, which takes `<h_t, k_t>` for an
 * unknown tag and drops it, whether HTML labels are on or off. Written as the
 * entity codes `#lt;` and `#gt;` (Mermaid's own syntax, `#name;`) the same
 * text survives. Only the copy of the source handed to Mermaid is rewritten,
 * never the note.
 *
 * Not `&lt;`: its `;` ends a statement in sequence, class, state and user
 * journey diagrams and breaks the parse, and pie, quadrant, xychart and
 * others draw it as `&lt;`. Mermaid turns `#lt;` into a placeholder before it
 * parses and back when it draws, and every type listed below draws it as `<`.
 *
 * A `$$...$$` span is KaTeX only with HTML labels on, and Mermaid hands it to
 * KaTeX with `<` as `&lt;`, a parse error that takes the whole diagram. There
 * the span's brackets are written as KaTeX's own `\lt` and `\gt`. With HTML
 * labels off the span is drawn as typed, so it is text like the rest.
 */

/**
 * The diagram types (Mermaid's own ids, from `mermaid.detectType`) measured to
 * draw `#lt;` and `#gt;` as `<` and `>` in a quoted label, with HTML labels on
 * and off, in Mermaid 12.4. Others are left as written: sankey fails to parse
 * it, and the rest were not measured.
 */
const ENTITY_LABEL_DIAGRAMS: ReadonlySet<string> = new Set([
  "flowchart",
  "flowchart-v2",
  "flowchart-elk",
  "sequence",
  "classDiagram",
  "stateDiagram",
  "er",
  "mindmap",
  "pie",
  "quadrantChart",
  "xychart",
  "requirement",
  "kanban",
  "block",
  "architecture",
  "gitGraph",
  "c4",
  "treemap",
  "packet",
  "journey",
  "timeline",
  "gantt",
  "treeView",
  "ishikawa",
]);

/**
 * The HTML elements a label may hold. In a vault that is allowed, Mermaid draws
 * each of these as the element it names (measured with HTML labels on, 12.4),
 * so they stay tags. Left out are those that are no text for a label, and
 * `<script>`, `<style>`, `<iframe>`, `<form>`, `<input>`, `<button>`, `<svg>`
 * and the like: written out as `<script>` they read as typed.
 */
const LABEL_TAGS = [
  "a",
  "abbr",
  "address",
  "article",
  "aside",
  "b",
  "bdi",
  "bdo",
  "big",
  "blockquote",
  "br",
  "caption",
  "center",
  "cite",
  "code",
  "col",
  "colgroup",
  "data",
  "dd",
  "del",
  "details",
  "dfn",
  "div",
  "dl",
  "dt",
  "em",
  "figcaption",
  "figure",
  "font",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "i",
  "img",
  "ins",
  "kbd",
  "li",
  "mark",
  "nav",
  "ol",
  "p",
  "pre",
  "q",
  "rp",
  "rt",
  "ruby",
  "s",
  "samp",
  "section",
  "small",
  "span",
  "strike",
  "strong",
  "sub",
  "summary",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "time",
  "tr",
  "tt",
  "u",
  "ul",
  "var",
  "wbr",
].join("|");

/**
 * One attribute: a name, and a value that is single-quoted (a double quote
 * would end the label) or bare.
 */
const ATTRIBUTE = String.raw`\s+[\w:-]+(?:\s*=\s*(?:'[^'<>]*'|[^\s'"<>=\x60]+))?`;

/** An HTML tag of a label, or else one `<` or `>`. */
const TAG_OR_ANGLE = new RegExp(
  String.raw`</(?:${LABEL_TAGS})\s*>|<(?:${LABEL_TAGS})(?:${ATTRIBUTE})*\s*/?>|[<>]`,
  "gi",
);

/**
 * What is left alone, or looked into, in the order it can start: a `%%{...}%%`
 * directive, a `%%` comment to the end of the line, the free text of
 * `accTitle:` and `accDescr:` (a line, or a `{...}` block), and a
 * double-quoted string. A string runs to its closing quote, over lines, as in
 * Mermaid: pairing the closing quote of a broken label with the next label's
 * opening one would take the arrow between them for text.
 */
const SKIPPED_OR_QUOTED =
  /%%\{[\s\S]*?\}%%|%%[^\n]*|^[ \t]*accTitle[ \t]*:[^\n]*|^[ \t]*accDescr[ \t]*(?::[^\n]*|\{[^}]*\})|"[^"]*"/gm;

const FRONT_MATTER = /^\s*---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

const ANGLE = /[<>]/;

const MATH_SPAN = /(\$\$[\s\S]*?\$\$)/;

/** A bracket, with the space KaTeX needs after a control word that meets a letter. */
const LATEX_ANGLE = /([<>])(\s?)/g;

const ENTITIES: Record<string, string> = { "<": "#lt;", ">": "#gt;" };

/**
 * `source`, a diagram of Mermaid type `diagramType` (`mermaid.detectType`),
 * with each `<` and `>` inside a double-quoted string written as an entity,
 * except in an HTML tag (`<br/>`, `<b>`...). With `htmlLabels` on (an allowed
 * vault) those in a `$$...$$` math span are `\lt` and `\gt` instead. Comments,
 * directives, front matter, accessibility text, and everything outside quotes
 * (arrows, shape brackets, relations) stay as written.
 *
 * A source with no bracket inside quotes, or of another type, comes back as
 * the same string, having been scanned once and never rebuilt.
 */
export function escapeLabelAngles(
  source: string,
  diagramType: string,
  htmlLabels = false,
): string {
  if (!ENTITY_LABEL_DIAGRAMS.has(diagramType) || !ANGLE.test(source)) {
    return source;
  }
  // The expression is shared and global: restart it, and finish the loop, so
  // no other call sees where this one stopped.
  const quotes = SKIPPED_OR_QUOTED;
  quotes.lastIndex = FRONT_MATTER.exec(source)?.[0].length ?? 0;
  let rewritten: string | undefined;
  let copied = 0;
  for (let found = quotes.exec(source); found; found = quotes.exec(source)) {
    const token = found[0];
    const escaped = token.startsWith('"')
      ? escapeQuoted(token, htmlLabels)
      : token;
    if (escaped !== token) {
      rewritten =
        (rewritten ?? "") + source.slice(copied, found.index) + escaped;
      copied = found.index + token.length;
    }
  }
  return rewritten === undefined ? source : rewritten + source.slice(copied);
}

function escapeQuoted(quoted: string, htmlLabels: boolean): string {
  if (!ANGLE.test(quoted)) {
    return quoted;
  }
  if (!htmlLabels) {
    return escapeText(quoted);
  }
  return quoted
    .split(MATH_SPAN)
    .map((part, index) =>
      index % 2 === 1 ? escapeMath(part) : escapeText(part),
    )
    .join("");
}

function escapeMath(span: string): string {
  return span.replace(
    LATEX_ANGLE,
    (_match, angle: string, space: string) =>
      `${angle === "<" ? "\\lt" : "\\gt"}${space || " "}`,
  );
}

function escapeText(text: string): string {
  return text.replace(TAG_OR_ANGLE, (match) => ENTITIES[match] ?? match);
}
