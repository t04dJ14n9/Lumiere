import type { Context } from "@workshop/core";
import type {} from "../properties/api";
import { formatDateValue } from "../../markdown/properties/dates/value";
import { datePreferences } from "../../webview/ui/date-preferences";

/**
 * How a base writes a date: as the reader's Properties settings show it, the
 * system's way while Properties is off or not loaded yet.
 */
export function dateDisplay(ctx: Context): (stored: string) => string {
  return (stored) =>
    formatDateValue(
      stored,
      ctx.bail("properties/datePreferences") ?? datePreferences(),
    );
}
