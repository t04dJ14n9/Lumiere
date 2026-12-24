import {
  DateFieldModel,
  type SegmentView,
} from "../../markdown/properties/dates/field";
import type { SegmentName } from "../../markdown/properties/dates/layout";
import type {
  DateKind,
  DatePreferences,
} from "../../markdown/properties/dates/preferences";
import { attr, escape } from "../../markdown/html/helpers";
import { t } from "@workshop/l10n";

function segmentLabel(name: SegmentName): string {
  switch (name) {
    case "year":
      return t("Year");
    case "month":
      return t("Month");
    case "day":
      return t("Day");
    case "hour":
      return t("Hour");
    case "minute":
      return t("Minute");
    case "second":
      return t("Second");
    case "dayPeriod":
      return t("AM or PM");
  }
}

/** A segment's attributes that follow its value: drawn and repainted alike. */
export function segmentState(view: SegmentView): {
  classes: string;
  attributes: Readonly<Record<string, string | undefined>>;
} {
  const number = view.isPlaceholder ? undefined : view.value?.toString();
  return {
    classes: `date-segment${view.isPlaceholder ? " is-placeholder" : ""}`,
    attributes: {
      "aria-valuenow": number,
      "aria-valuetext": view.isPlaceholder
        ? t("Empty")
        : view.text.slice(view.unfilled.length),
    },
  };
}

function segmentMarkup(view: SegmentView): string {
  const { name, min, max, isHidden, text } = view;
  const { classes, attributes } = segmentState(view);
  const range =
    name === "dayPeriod"
      ? ""
      : `${attr("aria-valuemin", String(min))}${attr("aria-valuemax", String(max))}`;
  const state = Object.entries(attributes)
    .map(([key, value]) => (value === undefined ? "" : attr(key, value)))
    .join("");
  return `<span class="${classes}" contenteditable="true" tabindex="-1" spellcheck="false" inputmode="${name === "dayPeriod" ? "text" : "numeric"}" role="spinbutton"${attr("data-segment", name)}${attr("aria-label", segmentLabel(name))}${range}${state}${isHidden ? " hidden" : ""}>${escape(text)}</span>`;
}

/** The field's segments and separators, showing what `model` holds. */
function fieldContent(model: DateFieldModel): string {
  const views = model.view();
  const hasNoSeconds = views.some((view) => view.isHidden);
  let index = 0;
  const { parts, dateLength } = model.layout;
  const pieces = parts.map((part) => {
    if (!("literal" in part)) {
      return segmentMarkup(views[index++]!);
    }
    const second = part.isBeforeSecond
      ? ` data-before-second${hasNoSeconds ? " hidden" : ""}`
      : "";
    return `<span class="date-separator" aria-hidden="true"${second}>${escape(part.literal)}</span>`;
  });
  // After the date and what joins it, the time: it reads left to right as one,
  // in a mirrored field too.
  const date = pieces.slice(0, dateLength + 1).join("");
  const time = pieces.slice(dateLength + 1).join("");
  return time ? `${date}<span dir="ltr">${time}</span>` : date;
}

/**
 * A date or date and time property's control, as text: the sheet shows it
 * before its behaviour is bound (date-field.ts).
 */
export function dateFieldMarkup(options: {
  key: string;
  kind: DateKind;
  /** The stored text; empty when the property holds no date. */
  value: string;
  preferences: DatePreferences;
}): string {
  const { key, kind, value, preferences } = options;
  const model = new DateFieldModel({ kind, preferences });
  model.load(value);
  const direction = model.layout.isRightToLeft ? "rtl" : "ltr";
  return `<span class="metadata-input-${kind} date-field" role="group" dir="${direction}" data-date-field${attr("data-property-input", key)}${attr("data-property-kind", kind)}${attr("aria-label", key)}${attr("data-value", value)}>${fieldContent(model)}</span>`;
}
