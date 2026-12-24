import { l10nLanguage } from "@workshop/l10n";
import type {
  DatePreferences,
  DateSettings,
} from "../../markdown/properties/dates/preferences";

/**
 * The reader's date settings on this machine: what is `default` follows the
 * system's locale as the page sees it, and words VS Code's display language.
 */
export function datePreferences(
  settings: Partial<DateSettings> = {},
): DatePreferences {
  const {
    dateFormat = "default",
    firstDayOfWeek = "default",
    use24HourTime = "default",
  } = settings;
  return {
    dateFormat,
    firstDayOfWeek,
    use24HourTime,
    locale: globalThis.navigator?.language || "en-US",
    language: l10nLanguage(),
  };
}
