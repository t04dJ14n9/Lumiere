import type { Context } from "@workshop/core";
import type {} from "../editor/api";
import type {} from "../livePreview/api";
import type {} from "../render/api";
import type {} from "./api";
import type {
  DatePreferences,
  DateSettings,
} from "../../markdown/properties/dates/preferences";
import { datePreferences } from "../../webview/ui/date-preferences";
import type { PropertyPresentation } from "./presentation";
import { refreshPropertySheets } from "./widget";

const same = (a: DatePreferences, b: DatePreferences) =>
  a.dateFormat === b.dateFormat &&
  a.firstDayOfWeek === b.firstDayOfWeek &&
  a.use24HourTime === b.use24HourTime;

/**
 * Answers how dates show, for the sheet's fields and for Bases, and draws both
 * again when the settings change. Returns what takes the new settings.
 */
export function registerDateSettings(
  ctx: Context,
  settings: Partial<DateSettings>,
  presentation: Pick<PropertyPresentation, "reconcileEmpty">,
): (settings: Partial<DateSettings>) => void {
  let preferences = datePreferences(settings);
  ctx.on("properties/datePreferences", () => preferences);
  // A base can be on screen before Properties has loaded.
  if (
    !same(preferences, datePreferences()) &&
    ctx.editor.view.contentDOM.querySelector(".bases-embed")
  ) {
    ctx.emit("render/changed");
  }
  return (next) => {
    const updated = datePreferences(next);
    if (same(updated, preferences)) {
      return;
    }
    preferences = updated;
    refreshPropertySheets(ctx.editor.view, ctx.livePreview);
    presentation.reconcileEmpty();
    ctx.emit("render/changed");
  };
}
