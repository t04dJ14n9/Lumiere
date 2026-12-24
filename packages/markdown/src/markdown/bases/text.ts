import { splitLinktext } from "../../shared/vault-path";
import { isoText } from "./dates";
import { durationWords, relativeWords } from "./duration";
import type { LinkVal, RuntimeVal } from "./values";

type Written = {
  [Kind in RuntimeVal["kind"]]: (
    val: Extract<RuntimeVal, { kind: Kind }>,
  ) => string;
};

const file = ({ entry }: { entry: { path: string } }) => entry.path;

const TEXTS: Written = {
  null: () => "null",
  boolean: (val) => String(val.value),
  number: (val) => String(val.value),
  string: (val) => val.value,
  tag: (val) => val.value,
  url: (val) => val.url,
  icon: (val) => val.name,
  html: (val) => val.html,
  date: (val) => {
    // A date that cannot be, `2025-13-01`, shows nothing.
    if (Number.isNaN(val.ms)) {
      return "";
    }
    return val.relativeTo === undefined
      ? isoText(val)
      : relativeWords(val.ms - val.relativeTo);
  },
  duration: durationWords,
  link: linkText,
  list: (val) => val.items.map(toText).join(", "),
  object: objectText,
  file,
  this: file,
  regexp: (val) => val.regex.toString(),
  image: ({ src, inVault }) =>
    !inVault && src.includes(":") ? `![](${src})` : `![[${src}]]`,
  error: (val) => `Error: ${val.message}`,
};

/** JSON of the object's fields, each as one text: a list or object too. */
function objectText({
  fields,
}: Extract<RuntimeVal, { kind: "object" }>): string {
  return JSON.stringify(
    Object.fromEntries([...fields].map(([key, field]) => [key, toText(field)])),
  );
}

/** A value as text, as `toString()`, joins and summaries write it. */
export function toText(val: RuntimeVal): string {
  return (TEXTS[val.kind] as (val: RuntimeVal) => string)(val);
}

/**
 * The text a string function reads: a link's target and a URL's address,
 * not what they are shown as.
 */
export function contentText(val: RuntimeVal): string {
  if (val.kind === "link") {
    return val.target;
  }
  // An image is read as its path, not as the embed it is written as.
  return val.kind === "image" ? val.src : toText(val);
}

function linkText(link: LinkVal): string {
  return link.display === undefined
    ? `[[${link.target}]]`
    : `[[${link.target}|${toText(link.display)}]]`;
}

/** What a link shows without a display of its own: `Alien > Ch 1`. */
export function linkLabel(target: string): string {
  const { path, subpath } = splitLinktext(target);
  return [path, ...subpath.split("#")].filter(Boolean).join(" > ");
}
