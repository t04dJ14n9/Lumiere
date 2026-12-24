import { t } from "@workshop/l10n";
import { linkLabel, splitLinktext } from "../../shared/vault-path";
import { fileDestination, shownName, type ResolveLink } from "./link-resolver";
import { toText } from "./text";
import type { BaseCellValue, BaseNoteEntry } from "./types";
import type { DateVal, LinkVal, RuntimeVal } from "./values";

export interface CellContext {
  resolveLink: ResolveLink;
}

const PICTURE = /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)$/i;

function linkCell(link: LinkVal, ctx: CellContext): BaseCellValue {
  const { target, display } = link;
  const shown = display === undefined ? undefined : toText(display);
  const { path } = splitLinktext(target);
  // A picture link whose alias is a size shows what it names.
  const isSize = /^\d+(?:x\d+)?$/.test(shown ?? "") && PICTURE.test(path);
  return {
    kind: "link",
    target,
    label: shown === undefined || isSize ? linkLabel(target) : shown,
    // `[[#Part]]` names the note it is in.
    ...(path && !ctx.resolveLink(path) && { unresolved: true as const }),
    ...(!isSize && drawnDisplay(display, ctx)),
  };
}

/** A display that is no text is drawn by its own type, not as its label. */
function drawnDisplay(display: RuntimeVal | undefined, ctx: CellContext) {
  return display && display.kind !== "string"
    ? { display: toCellValue(display, ctx) }
    : undefined;
}

type Drawn<Kind extends RuntimeVal["kind"]> = (
  val: Extract<RuntimeVal, { kind: Kind }>,
  ctx: CellContext,
) => BaseCellValue;

/** A value that is its own cell. */
const same = <Val extends BaseCellValue>(val: Val): Val => val;

function dateCell(val: DateVal): BaseCellValue {
  if (val.relativeTo !== undefined) {
    return { kind: "string", value: toText(val) };
  }
  if (Number.isNaN(val.ms)) {
    return { kind: "error", message: t("Invalid date") };
  }
  const { ms, dateOnly } = val;
  return { kind: "date", value: toText(val), ms, dateOnly };
}

function fileCell({ entry }: { entry: BaseNoteEntry }): BaseCellValue {
  const { target, wiki } = fileDestination(entry.path);
  return {
    kind: "link",
    target,
    label: shownName(entry),
    ...(!wiki && { wiki }),
  };
}

const CELLS: { [Kind in RuntimeVal["kind"]]: Drawn<Kind> } = {
  null: same,
  boolean: same,
  number: same,
  string: same,
  tag: same,
  icon: same,
  html: same,
  image: same,
  date: dateCell,
  duration: (val) => ({ kind: "duration", value: toText(val) }),
  link: linkCell,
  url: (val, ctx) => ({
    kind: "url",
    target: val.url,
    label: val.display ? toText(val.display) : val.url,
    ...drawnDisplay(val.display, ctx),
  }),
  file: fileCell,
  this: fileCell,
  list: (val, ctx) => ({
    kind: "list",
    items: val.items.map((item) => toCellValue(item, ctx)),
  }),
  object: (val) => ({ kind: "object", value: toText(val) }),
  regexp: (val) => ({ kind: "string", value: toText(val) }),
  error: (val) => ({ kind: "error", message: val.message }),
};

/** A value as a view draws it. */
export function toCellValue(val: RuntimeVal, ctx: CellContext): BaseCellValue {
  return (CELLS[val.kind] as Drawn<RuntimeVal["kind"]>)(val, ctx);
}
