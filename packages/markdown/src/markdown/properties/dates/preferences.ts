/** The date formats Obsidian offers; `default` is the system locale's numeric date. */
export const DATE_FORMATS = [
  "default",
  "YYYY-MM-DD",
  "YYYY.MM.DD",
  "YYYY/M/D",
  "M/D/YYYY",
  "D/M/YYYY",
  "DD/MM/YYYY",
  "DD.MM.YYYY",
  "DD-MM-YYYY",
] as const;
/** The calendar's first column; `default` is the system locale's habit. */
export const WEEK_STARTS = [
  "default",
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;
export const CLOCKS = ["default", "on", "off"] as const;

/** The reader's settings. They stay on the machine, never in the vault. */
export interface DateSettings {
  dateFormat: (typeof DATE_FORMATS)[number];
  firstDayOfWeek: (typeof WEEK_STARTS)[number];
  use24HourTime: (typeof CLOCKS)[number];
}

/** The settings, and what `default` and the words come from. */
export interface DatePreferences extends DateSettings {
  /** The system's locale: the order of a date and the clock. */
  locale: string;
  /** VS Code's display language: words. */
  language: string;
}

export type DateKind = "date" | "datetime";
