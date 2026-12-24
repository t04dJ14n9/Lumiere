import { l10nLanguage } from "@workshop/l10n";
import { formatDate, startOfDay } from "./dates";
import { functionTable } from "./functions";
import { contentText } from "./text";
import { bool, str, type DateVal } from "./values";

export const DATE_FUNCTIONS = functionTable<DateVal>({
  date: { run: (date) => startOfDay(date.ms) },
  time: { run: (date) => str(formatDate(date.ms, "HH:mm:ss")) },
  format: {
    params: [["format", "string"]],
    // In the app's language, as Obsidian writes names and counts weeks.
    run: (date, [format]) =>
      str(
        formatDate(
          date.ms,
          contentText(format!) || "YYYY-MM-DD[T]HH:mm:ssZ",
          l10nLanguage(),
        ),
      ),
  },
  // Still the date to compare and read; only its text is the words.
  relative: { run: (date, _args, ctx) => ({ ...date, relativeTo: ctx.nowMs }) },
  isEmpty: { run: () => bool(false) },
});
