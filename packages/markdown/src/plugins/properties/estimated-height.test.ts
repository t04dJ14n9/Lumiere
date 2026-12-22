import test from "node:test";
import assert from "node:assert/strict";
import { propertiesEstimatedHeight } from "./estimated-height";
import {
  frontmatterPlaceholderHeight,
  PROPERTY_VALUE_MAX_HEIGHT,
} from "../../markdown/properties/frontmatter-placeholder";

const estimate = (
  source: string,
  options: {
    hidden?: boolean;
    collapsed?: boolean;
    allowEmpty?: boolean;
    listPreviewCount?: number;
    expandedLists?: ReadonlySet<string>;
    renderValue?: (
      key: string,
      value: unknown,
      values: Record<string, unknown>,
    ) => string | undefined;
  } = {},
) =>
  propertiesEstimatedHeight({
    source,
    hidden: options.hidden ?? false,
    collapsed: options.collapsed ?? false,
    allowEmpty: options.allowEmpty ?? false,
    ...(options.listPreviewCount !== undefined
      ? { listPreviewCount: options.listPreviewCount }
      : {}),
    ...(options.expandedLists ? { expandedLists: options.expandedLists } : {}),
    ...(options.renderValue ? { renderValue: options.renderValue } : {}),
  });

test("a hidden sheet reserves nothing", () => {
  assert.equal(estimate("---\na: 1\n---\n", { hidden: true }), 0);
});

test("a sheet without frontmatter reserves nothing unless an empty draft is open", () => {
  assert.equal(estimate("Just a note.\n"), 0);
  assert.equal(estimate("Just a note.\n", { allowEmpty: true }), 106);
});

test("each simple property row is one control, plus the heading and add button", () => {
  // VALUE_MIN includes +4px: pad grows past 1.75em border-box min-height.
  assert.equal(estimate("---\nfield: value\n---\n"), 134.5);
  const rows = Array.from(
    { length: 28 },
    (_, index) => `field${index}: value ${index}`,
  ).join("\n");
  assert.equal(estimate(`---\n${rows}\n---\n`), 985);
});

test("a collapsed sheet reserves the heading, not the rows", () => {
  const rows = Array.from(
    { length: 28 },
    (_, index) => `f${index}: ${index}`,
  ).join("\n");
  assert.equal(estimate(`---\n${rows}\n---\n`, { collapsed: true }), 69);
});

test("a multiline text value uses YAML-draft estimate (not one row per source line)", () => {
  // Block scalars are not editableKeys; sheet shows YAML draft (#141), not Unknown.
  assert.equal(estimate("---\nnote: |\n  one\n  two\n  three\n---\n"), 203);
});

test("a nested value reserves its JSON lines, up to the height limit", () => {
  assert.equal(estimate("---\nx: {a: 1, b: 2}\n---\n"), 106 + 4 * 21 + 8);
  const entries = Array.from(
    { length: 108 },
    (_, index) =>
      `  - title: Source ${index}\n    resource: https://example.com/${index}\n    id: id-${index}`,
  ).join("\n");
  const source = `---\nsources:\n${entries}\n---\n`;
  assert.equal(estimate(source), 106 + PROPERTY_VALUE_MAX_HEIGHT);
  assert.equal(
    frontmatterPlaceholderHeight(source),
    106 + PROPERTY_VALUE_MAX_HEIGHT,
  );
});

test("an unreadable frontmatter reserves the source it shows", () => {
  const height = estimate("---\na: 1\na: 2\n---\n");
  assert.ok(height > 121, String(height));
});

test("a wrapping tags list reserves its rows, up to the height limit", () => {
  const tags = (count: number) =>
    Array.from(
      { length: count },
      (_, index) => `  - project-area-${index}-long-label`,
    ).join("\n");
  assert.equal(estimate(`---\ntags:\n${tags(4)}\n---\n`), 106 + 4 * 21);
  assert.equal(
    estimate(`---\ntags:\n${tags(36)}\n---\n`),
    106 + PROPERTY_VALUE_MAX_HEIGHT,
  );
});

test("longtext estimate caps at three unfocused lines, as in Obsidian", () => {
  // Obsidian clamps unfocused .metadata-input-longtext to 3 lines; more text
  // must not grow the remount reserve past that paint.
  const summary = Array.from({ length: 80 }, () => "wrapping").join(" ");
  const longer = Array.from({ length: 200 }, () => "wrapping").join(" ");
  const height = estimate(`---\nsummary: ${summary}\n---\n`);
  const taller = estimate(`---\nsummary: ${longer}\n---\n`);
  const short = estimate("---\nsummary: hi\n---\n");
  assert.equal(height, taller);
  assert.ok(height > short, `${height} vs short ${short}`);
  // Unclamped 80×"wrapping" used to reserve >200px; the 3-line cap stays under.
  assert.ok(height < 200, String(height));
});

test("a sources list of strings estimates like any other list", () => {
  const sources = (count: number) =>
    Array.from(
      { length: count },
      (_, index) => `  - https://example.com/${index}`,
    ).join("\n");
  const three = estimate(`---\nsources:\n${sources(3)}\n---\n`);
  const six = estimate(`---\nsources:\n${sources(6)}\n---\n`);
  assert.equal(six, three + 3 * 21);
  assert.equal(six, estimate(`---\nrefs:\n${sources(6)}\n---\n`));
});

test("the opening reserve matches JSON and tagged YAML rows", () => {
  for (const row of [
    "x: !!binary aGk=",
    "x: &r {self: *r}",
    "x: [.inf]",
    "x:\n  - {id: a}\n  - {id: b}",
    "x: {id: a}",
    "x: [{id: a}, {id: b}]",
    "x:\n  - id: a\n  - id: b",
  ]) {
    const source = `---\n${row}\n---\nBody`;
    assert.equal(frontmatterPlaceholderHeight(source), estimate(source), row);
  }
});
