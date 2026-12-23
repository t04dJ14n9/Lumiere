import {
  codeValueHeight,
  PROPERTY_VALUE_MAX_HEIGHT,
} from "../../markdown/properties/frontmatter-placeholder";
import { renderProperties } from "./sheet-html";
import type { PropertyTypes } from "../../markdown/properties/types";

/**
 * CodeMirror sizes a block widget from `estimatedHeight` until it measures
 * the widget, and again when a rebuilt decoration sits outside the viewport.
 * The default, -1, is one line. A properties sheet replaces the whole
 * frontmatter, so that one-line reserve shifts every coordinate below the
 * sheet by about the sheet's real height.
 *
 * Wrapping longtext values count visual rows (pre-wrap), capped at
 * Obsidian's unfocused 3-line clamp — same class of bug as wrapping
 * tag chips when the reserve is too short.
 *
 * The numbers match the Obsidian-parity sheet in `properties.css`:
 * 0.875em metadata text (~14px at 16px root) in 22px lines, 8px top padding,
 * 2rem bottom margin, 2px row gap, heading and add button.
 * Once the sheet is drawn, measurement replaces this guess.
 */
const TEXT = 14;
const LINE = 22;
const ROW_GAP = 2;
/** One line and the 4px above and below it: every single-line row. */
const ROW = LINE + 8;
const HEADING = LINE + 8;
const ADD_BUTTON = 8 + 8 + LINE;
const SHEET_PADDING = 8 + 32;
const SHEET_CHROME = SHEET_PADDING + HEADING + ADD_BUTTON;
const COLLAPSED = SHEET_PADDING + HEADING;
/** Flex-wrap chips in the value column (default ~14px sheet width). */
const LIST_WIDTH = 340;
/** Around an item's text: border, gap and ×; a tag also has padding. */
const ITEM_CHROME = 16;
const ITEM_GAP = 10;
const TAG_CHROME = 33;
const TAG_GAP = 6;
const CHAR_WIDTH = TEXT * 0.55;
/** A 22px pill and the gap under it; the list adds 8px of padding. */
const CHIP_ROW = 27.5;

export function propertiesEstimatedHeight(input: {
  source: string;
  hidden: boolean;
  collapsed: boolean;
  allowEmpty: boolean;
  types?: PropertyTypes;
  listPreviewCount?: number;
  expandedLists?: ReadonlySet<string>;
  renderValue?(
    key: string,
    value: unknown,
    values: Record<string, unknown>,
  ): string | undefined;
}): number {
  if (input.hidden) {
    return 0;
  }
  const markup = renderProperties(input.source, input.types ?? {}, {
    collapsed: input.collapsed,
    allowEmpty: input.allowEmpty,
    ...(input.listPreviewCount !== undefined
      ? { listPreviewCount: input.listPreviewCount }
      : {}),
    ...(input.expandedLists ? { expandedLists: input.expandedLists } : {}),
    ...(input.renderValue ? { renderValue: input.renderValue } : {}),
  });
  return propertiesHeightFromMarkup(markup);
}

/** Height from already-built sheet markup (avoids a second renderProperties). */
export function propertiesHeightFromMarkup(markup: string): number {
  if (markup.length === 0) {
    return 0;
  }
  if (markup.includes('class="render-error"')) {
    return errorSheetHeight(markup);
  }
  if (markup.includes(" is-collapsed")) {
    return COLLAPSED;
  }
  const rows = markup.split('<div class="property-row').slice(1);
  let height = SHEET_CHROME;
  for (const row of rows) {
    height += propertyRowHeight(row);
  }
  if (rows.length > 1) {
    height += (rows.length - 1) * ROW_GAP;
  }
  return height;
}

function propertyRowHeight(row: string): number {
  return Math.max(ROW, valueColumnHeight(row));
}

function valueColumnHeight(row: string): number {
  const json = /<span [^>]*\bmod-unknown"[^>]*>([^<]*)<\/span>/.exec(row)?.[1];
  const code =
    json ??
    /<textarea class="metadata-input-longtext metadata-input-yaml"[^>]*>([^<]*)<\/textarea>/.exec(
      row,
    )?.[1];
  if (code !== undefined) {
    return codeValueHeight(code.split("\n").length);
  }
  const list = listHeight(row);
  if (list !== undefined) {
    return list;
  }
  return longTextHeight(row);
}

/** Tag/alias/list chips wrap; a one-row reserve blanks the body under them. */
function listHeight(row: string): number | undefined {
  if (!row.includes("multi-select-container")) {
    return undefined;
  }
  // Visible chips only — extras stay in markup with `hidden`.
  const labels: string[] = [];
  for (const chip of row.split('<span class="property-chip').slice(1)) {
    if (/^[^>]*\bhidden\b/.test(chip)) {
      continue;
    }
    const content = /multi-select-pill-content">([\s\S]*?)<\/span>/.exec(chip);
    if (content) {
      labels.push(content[1]!.replace(/<[^>]+>/g, "").trim());
    }
  }
  if (labels.length === 0) {
    return ROW;
  }
  const isTags = row.includes(" is-tags");
  const chrome = isTags ? TAG_CHROME : ITEM_CHROME;
  const gap = isTags ? TAG_GAP : ITEM_GAP;
  let x = 0;
  let rows = 1;
  for (const label of labels) {
    const width = chrome + Math.max(label.length, 1) * CHAR_WIDTH;
    if (x > 0 && x + width > LIST_WIDTH) {
      rows += 1;
      x = 0;
    }
    x += width + gap;
  }
  return Math.min(
    PROPERTY_VALUE_MAX_HEIGHT,
    Math.max(ROW, rows * CHIP_ROW + 2.5),
  );
}

/**
 * Longtext uses pre-wrap + overflow-wrap:anywhere. Obsidian clamps unfocused
 * text to 3 lines (`--metadata-input-longtext-lines`); the estimate matches
 * that unfocused paint so remounts do not reserve a full unclamped essay.
 */
const LONGTEXT_CLAMP_LINES = 3;

function longTextHeight(row: string): number {
  const field =
    /<div ([^>]*metadata-input-longtext[^>]*)>([\s\S]*?)<\/div>/.exec(row);
  const tag = field?.[1];
  const text = field?.[2];
  if (!tag || text === undefined || tag.includes("hidden")) {
    return ROW;
  }
  const plain = text.replace(/<[^>]+>/g, "");
  let rows = 0;
  for (const line of plain.split("\n")) {
    const width = Math.max(line.length, 1) * CHAR_WIDTH;
    rows += Math.max(1, Math.ceil(width / LIST_WIDTH));
  }
  return Math.min(rows, LONGTEXT_CLAMP_LINES) * LINE + 8;
}

function errorSheetHeight(markup: string): number {
  const pre = /<pre>([\s\S]*?)<\/pre>/.exec(markup)?.[1];
  const lines = pre === undefined ? 1 : pre.split("\n").length;
  // The message, the YAML and the Show source button.
  return LINE + lines * LINE + ROW;
}
