import {
  frontmatter,
  matchesPropertyKind,
  propertyDateText,
  settablePropertyValue,
} from "../../markdown/properties";
import { propertyNode } from "../../markdown/properties/edits";
import type { DatePreferences } from "../../markdown/properties/dates/preferences";
import { datePreferences } from "../../webview/ui/date-preferences";
import { dateFieldMarkup } from "./date-markup";
import {
  propertyYamlDraft,
  propertyYamlSource,
} from "../../markdown/properties/yaml-draft";
import {
  DEFAULT_LIST_PREVIEW_COUNT,
  listPreviewCount as clampPreview,
} from "../../markdown/properties/list-preview";
import {
  inferPropertyKind,
  propertyKindLabel,
  typesFor,
  valuePropertyKind,
} from "../../markdown/properties/types";
import type {
  DisplayPropertyKind,
  PropertyKind,
  PropertyTypes,
} from "../../markdown/properties/types";
import { propertyIcon, propertyFlairIcon } from "../../webview/ui/icons";
import { validTag } from "../../markdown/tags/grammar";
import { attr, escape } from "../../markdown/html/helpers";
import { propertyLink } from "./property-link";
import { codeBox } from "./code-box";
import { t } from "@workshop/l10n";

interface PropertyRowOptions {
  kind: DisplayPropertyKind;
  /** The control's kind: the value's own while it does not fit `kind`. */
  shown: DisplayPropertyKind;
  editable: boolean;
  custom: string | undefined;
  draft: string | undefined;
  raw: string | undefined;
  listPreviewCount: number;
  listExpanded: boolean;
  dates: DatePreferences;
}

export function renderProperties(
  source: string,
  types: PropertyTypes = {},
  options: {
    collapsed?: boolean;
    allowEmpty?: boolean;
    listPreviewCount?: number;
    expandedLists?: ReadonlySet<string>;
    /** How dates show; the system's way when not given. */
    dates?: DatePreferences;
    inferredTypes?: PropertyTypes;
    /** The reader asked for the type's control although the value is not of it. */
    showsAssigned?(key: string, value: unknown): boolean;
    renderValue?(
      key: string,
      value: unknown,
      values: Record<string, unknown>,
    ): string | undefined;
  } = {},
): string {
  const properties = frontmatter(source);
  if (!properties && !options.allowEmpty) {
    return "";
  }
  if (properties?.error) {
    return `<div class="render-error">${escape(properties.error)}</div><pre>${escape(properties.raw)}</pre><button type="button" class="property-show-source" data-property-show-source>${escape(t("Show source"))}</button>`;
  }
  const { preview, expandedLists, dates } = displayOptions(options);
  const {
    values = {},
    yaml,
    editableKeys = [],
    editableLists = [],
  } = properties ?? {};
  const rows = Object.entries(values)
    .map(([key, value]) => {
      const kinds = rowKinds(
        key,
        value,
        typesFor(value, types, options.inferredTypes),
        options.showsAssigned,
      );
      const custom = options.renderValue?.(key, value, values);
      const editable =
        (editableKeys.includes(key) || editableLists.includes(key)) &&
        settablePropertyValue(value);
      return propertyRow(key, value, {
        ...kinds,
        editable,
        custom,
        ...ownYaml(yaml, key, value, !editable || !!custom),
        listPreviewCount: preview,
        listExpanded: expandedLists.has(key),
        dates,
      });
    })
    .join("");
  return `<div class="properties metadata-container${options.collapsed ? " is-collapsed" : ""}"><div class="metadata-properties-heading" data-properties-heading tabindex="0" role="button" aria-expanded="${!options.collapsed}"><span class="metadata-collapse-indicator collapse-indicator collapse-icon">${propertyFlairIcon("collapse")}</span><span class="metadata-properties-title">${escape(t("Properties"))}</span></div><div class="metadata-content"${options.collapsed ? " hidden" : ""}><div class="metadata-properties">${rows}</div><button type="button" class="metadata-add-button text-icon-button" data-property-add>${propertyFlairIcon("plus")} ${escape(t("Add property"))}</button></div><p class="property-message" aria-live="polite"></p></div>`;
}

/** How values are shown, with what applies when nothing is said. */
function displayOptions(options: {
  listPreviewCount?: number;
  expandedLists?: ReadonlySet<string>;
  dates?: DatePreferences;
}) {
  return {
    preview: clampPreview(
      options.listPreviewCount ?? DEFAULT_LIST_PREVIEW_COUNT,
    ),
    expandedLists: options.expandedLists ?? new Set<string>(),
    dates: options.dates ?? datePreferences(),
  };
}

/** The property's YAML, read only for a row that may edit it as such. */
function ownYaml(
  yaml: NonNullable<ReturnType<typeof frontmatter>>["yaml"],
  key: string,
  value: unknown,
  isNeeded: boolean,
): Pick<PropertyRowOptions, "draft" | "raw"> {
  const node = yaml && isNeeded ? propertyNode(yaml.document, key) : undefined;
  const draft =
    node && yaml
      ? propertyYamlDraft(yaml.body, node, value, yaml.document)
      : undefined;
  return {
    draft,
    raw: draft ?? (yaml && propertyYamlSource(yaml.body, node, yaml.document)),
  };
}

/** The assigned type, and the kind of control that can show the value. */
function rowKinds(
  key: string,
  value: unknown,
  types: PropertyTypes,
  showsAssigned?: (key: string, value: unknown) => boolean,
): Pick<PropertyRowOptions, "kind" | "shown"> {
  const kind = inferPropertyKind(key, value, types);
  // Asked for every row: a value that changed ends its switch.
  const isSwitched = showsAssigned?.(key, value);
  const isFitting = isSwitched || fitsControl(kind, value);
  return { kind, shown: isFitting ? kind : valuePropertyKind(value) };
}

/**
 * Whether the type's control shows the value. As in Obsidian, a date stands
 * in a date and time field (at midnight) and the other way (without its time).
 */
function fitsControl(kind: DisplayPropertyKind, value: unknown): boolean {
  if (kind !== "date" && kind !== "datetime") {
    return matchesPropertyKind(kind, value);
  }
  return (
    matchesPropertyKind("date", value) || matchesPropertyKind("datetime", value)
  );
}

function propertyBody(
  key: string,
  value: unknown,
  options: PropertyRowOptions,
): string {
  if (options.custom) {
    if (options.raw !== undefined) {
      return `<div class="property-complex" data-property-display>${options.custom}<button type="button" tabindex="-1" class="metadata-property-link-flair property-complex-edit" data-property-edit${attr("aria-label", t("Edit {0}", key))}>${propertyFlairIcon("pencil")}</button></div>${editableYaml(key, options.raw).replace("<textarea ", "<textarea hidden ")}`;
    }
    return `<div class="property-complex">${options.custom}</div>`;
  }
  if (options.shown === "json" && options.draft !== undefined) {
    return `<span class="metadata-property-value-item mod-unknown" tabindex="0" data-property-display data-property-edit${attr("data-property-json", key)}>${escape(JSON.stringify(value, null, 2))}</span>`;
  }
  if (options.editable && options.shown !== "json") {
    return editableValue(key, value, options.shown, options);
  }
  if (options.raw !== undefined) {
    return editableYaml(key, options.raw);
  }
  return `<span class="property-empty">${escape(t("Edit in Source mode: tagged, recursive or unsupported YAML."))}</span>`;
}

function propertyRow(
  key: string,
  value: unknown,
  options: PropertyRowOptions,
): string {
  const { kind, shown } = options;
  const typeLabel = propertyKindLabel(kind);
  const typeName = shown === "list" ? "multitext" : shown;
  const warning = mismatchWarning(kind, !fitsControl(kind, value));
  const body = propertyBody(key, value, options);
  const icon = propertyIcon(key, value, kind);
  return `<div class="property-row metadata-property" tabindex="0"${attr("data-property-row", key)}${attr("data-property-key", key)}><div class="metadata-property-key"${attr("data-property-label", key)}><button type="button" tabindex="-1" data-property-type${attr("title", typeLabel)}${attr("aria-label", t("Type of {0}: {1}", key, typeLabel))}><span class="metadata-property-icon">${icon}</span></button><input class="property-key metadata-property-key-input" tabindex="-1"${attr("data-property-name", key)}${attr("aria-label", t("Property name: {0}", key))}${attr("title", key)}${attr("value", key)}></div><div class="metadata-property-value"${attr("data-property-type", typeName)}>${body}</div>${warning}</div>`;
}

export function pendingPropertyRow(): string {
  return `<div class="property-row metadata-property" data-property-new tabindex="0"><div class="metadata-property-key"><span class="metadata-property-icon">${propertyIcon("", null)}</span><input class="property-key metadata-property-key-input"${attr("aria-label", t("New property name"))}${attr("placeholder", t("Property name"))} autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false"></div><div class="metadata-property-value"><span class="property-empty">${escape(t("Empty"))}</span></div></div>`;
}

function mismatchWarning(
  kind: DisplayPropertyKind,
  hasMismatch: boolean,
): string {
  const label = t("Type mismatch, expected {0}", propertyKindLabel(kind));
  return `<span class="property-type-warning metadata-property-warning-icon"${hasMismatch ? "" : " hidden"} role="button" tabindex="-1" data-property-warning${attr("aria-label", label)}${attr("title", label)}>${propertyFlairIcon("warning")}</span>`;
}

function editableValue(
  key: string,
  value: unknown,
  kind: PropertyKind,
  options: PropertyRowOptions,
): string {
  if (kind === "list" || kind === "tags" || kind === "aliases") {
    return editableList(value, key, options);
  }
  if (kind === "checkbox") {
    return checkbox(key, value);
  }
  const text = propertyInputText(value);
  if (kind === "text") {
    const input = `<div class="metadata-input-longtext" contenteditable="true" role="textbox" tabindex="-1"${attr("data-placeholder", t("Empty"))}${attr("aria-label", key)}${attr("data-property-input", key)} data-property-kind="text">${escape(text)}</div>`;
    const link = typeof value === "string" ? propertyLink(value) : undefined;
    if (link) {
      return `<span class="metadata-link" data-property-display>${link}<button type="button" tabindex="-1" class="metadata-property-link-flair" data-property-edit${attr("aria-label", t("Edit {0}", key))}>${propertyFlairIcon("pencil")}</button></span>${input.replace("<div ", "<div hidden ")}`;
    }
    return input;
  }
  const shown = fitsControl(kind, value) ? text : "";
  if (kind !== "number") {
    return dateFieldMarkup({
      key,
      kind,
      value: shown,
      preferences: options.dates,
    });
  }
  return `<input type="number"${attr("data-property-input", key)} data-property-kind="number"${attr("aria-label", key)}${attr("value", shown)} class="metadata-input-number" tabindex="-1" inputmode="decimal" step="any">`;
}

/** No value is neither checked nor unchecked, as in Obsidian. */
function checkbox(key: string, value: unknown): string {
  let state = value === true ? " checked" : "";
  if (value === null || value === undefined) {
    state = ' data-indeterminate="true"';
  }
  return `<input type="checkbox" data-property="${escape(key)}" class="metadata-input-checkbox" tabindex="-1"${state}${attr("aria-label", key)}>`;
}

function editableList(
  value: unknown,
  key: string,
  {
    shown: kind,
    listPreviewCount: previewCount,
    listExpanded: expanded,
  }: Pick<PropertyRowOptions, "shown" | "listPreviewCount" | "listExpanded">,
): string {
  const values = value === null || value === undefined ? [] : asList(value);
  // 0 shows every item, as Obsidian does.
  const capped = previewCount > 0 && !expanded;
  const chips = values
    .map((item, index) => {
      const raw = propertyInputText(item);
      const text = kind === "tags" ? raw.replace(/^#/, "") : raw;
      const label = pillLabel(text, kind);
      const extra =
        capped && index >= previewCount
          ? " hidden data-property-chip-extra"
          : "";
      return `<span class="property-chip multi-select-pill"${extra} tabindex="-1" data-property-chip="${index}"><span class="multi-select-pill-content">${label}</span><button type="button" tabindex="-1" class="multi-select-pill-remove-button" data-property-remove="${index}"${attr("aria-label", t("Remove {0} from {1}", text, key))}>×</button></span>`;
    })
    .join("");
  const more =
    capped && values.length > previewCount
      ? `<button type="button" data-property-list-more>${escape(t("Showing {0} of {1}", previewCount, values.length))}</button>`
      : "";
  return `<div class="property-list multi-select-container${kind === "tags" ? " is-tags" : ""}"${attr("data-property-list", key)}>${chips}${more}<div class="multi-select-input" contenteditable="true" role="textbox" tabindex="-1" data-property-list-input${attr("aria-label", t("Add item to {0}", key))}${values.length ? "" : attr("data-placeholder", t("Empty"))}></div></div>`;
}

function pillLabel(text: string, kind: DisplayPropertyKind): string {
  if (kind === "tags" && validTag(text)) {
    return `<button type="button" tabindex="-1" class="md-tag"${attr("data-tag", text)}${attr("aria-label", t("Search tag #{0}", text))}>${escape(text)}</button>`;
  }
  const link =
    kind === "list" || text.startsWith("[[") ? propertyLink(text) : undefined;
  if (link) {
    return `<span class="metadata-link">${link}</span>`;
  }
  return `<span>${escape(text)}</span>`;
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

function propertyInputText(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (value instanceof Date) {
    return propertyDateText(value);
  }
  if (typeof value === "object") {
    return Array.isArray(value)
      ? value.map(propertyInputText).join(",")
      : (JSON.stringify(value) ?? "");
  }
  return String(value);
}

/** A YAML draft for a value the sheet has no control for. */
function editableYaml(key: string, text: string): string {
  // textarea keeps Enter as real newlines (contenteditable textContent does not).
  const lines = text.replace(/\n$/, "").split("\n").length;
  const rows = Math.min(12, Math.max(3, lines));
  const textarea = `<textarea class="metadata-input-longtext metadata-input-yaml" rows="${rows}" spellcheck="false" tabindex="-1"${attr("data-placeholder", t("Empty"))}${attr("aria-label", key)}${attr("data-property-input", key)} data-property-kind="yaml">${escape(text)}</textarea>`;
  return codeBox(textarea, text, "yaml");
}
