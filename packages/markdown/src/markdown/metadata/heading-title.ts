import { embedsImage } from "../images";
import { decodeMarkdownText } from "../html/helpers";
import { headingLabel, headingText } from "./heading-extract";

/**
 * Spans whose characters mark nothing: code, escapes, math and addresses. An
 * autolink is held without its brackets. A bare address ends before trailing
 * punctuation and delimiters, which may close the markup around it, and at a
 * `|`, which starts a wikilink's alias.
 */
const LITERAL =
  /(?<![`\\])(?<ticks>`+)(?!`)(?<code>[\s\S]*?[^`])\k<ticks>(?!`)|\\(?<escaped>\p{P}|\p{S})|<(?<autolink>https?:\/\/[^\s<>]+)>|(?<kept>\$(?!\s)(?:\\.|[^$\\])+(?<!\s)\$(?!\d)|https?:\/\/[^\s<>()|]*[^\s<>()|*_~=\]%.,:;!?'"])/gu;
/**
 * An inline footnote, with brackets nested two deep as a wikilink in it has,
 * or a footnote reference.
 */
const FOOTNOTE = /\^\[(?:[^[\]]|\[(?:[^[\]]|\[[^\]]*\])*\])*\]|\[\^[^\]\s]+\]/g;
const HELD = /\uE000(\d+)\uE001/g;

/**
 * The named entities likely in a heading. The full list comes with
 * markdown-it, which the extension host does not load.
 */
const ENTITIES: Record<string, string> = {
  apos: "'",
  nbsp: "\u00a0",
  copy: "©",
  reg: "®",
  trade: "™",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  larr: "←",
  rarr: "→",
  harr: "↔",
  times: "×",
  divide: "÷",
  plusmn: "±",
  deg: "°",
  middot: "·",
  bull: "•",
  sect: "§",
  para: "¶",
  laquo: "«",
  raquo: "»",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
};

function decodeEntities(text: string): string {
  const named = text.replace(
    /&([a-z]+);/g,
    (written, name: string) => ENTITIES[name] ?? written,
  );
  return decodeMarkdownText(named);
}

/**
 * A heading as an outline shows it, the way Obsidian renders it to plain
 * text: without comments, highlight and footnote marks or image embeds, and
 * with entities read. Links match `headingLabel`, not this.
 */
export function headingTitle(block: string): string {
  const held: string[] = [];
  const masked = headingText(block).replace(LITERAL, (...match) => {
    const groups = match.at(-1) as Record<string, string | undefined>;
    const code = groups.code?.replace(/^ (.*) $/, "$1");
    held.push(code ?? groups.escaped ?? groups.autolink ?? groups.kept!);
    return `\uE000${held.length - 1}\uE001`;
  });
  const bare = masked
    .replace(/%%[\s\S]*?%%/g, "")
    .replace(/!\[\[[^\]]*\]\]/g, (embed) =>
      embedsImage(embed) ? "" : embed.slice(1),
    )
    .replace(FOOTNOTE, "")
    .replace(/==(?!\s)([\s\S]*?[^\s])==/g, "$1");
  return decodeEntities(headingLabel(bare))
    .replace(HELD, (_all, at: string) => held[Number(at)]!)
    .replace(/[ \t]+/g, " ")
    .trim();
}
