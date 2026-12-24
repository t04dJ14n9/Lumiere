import { digitValue } from "./digits";
import { dateLayout, type Segment } from "./layout";
import { parsePasted } from "./paste";
import type { DateKind, DatePreferences } from "./preferences";
import {
  draftFromStored,
  hour24,
  isComplete,
  isEmptyDraft,
  isPossibleDate,
  placeholder,
  segmentText,
  storedFromDraft,
  withHour24,
  type DateDraft,
  type NumberName,
} from "./value";
import { isPmFor, periodWords, plainWord } from "./words";

export interface SegmentView extends Segment {
  text: string;
  /** The placeholder letters that lead `text` while it is half typed. */
  unfilled: string;
  isPlaceholder: boolean;
  /** The second shows only for a value that has seconds. */
  isHidden: boolean;
  value: number | undefined;
  min: number;
  max: number;
}

export interface FieldOptions {
  kind: DateKind;
  preferences: DatePreferences;
  now?: () => Date;
}

/**
 * A date or date and time field while it is used: which segment has focus,
 * what was typed there, and what leaving the field would write. No DOM.
 */
export class DateFieldModel {
  draft: DateDraft = {};
  /** The focused segment, an index into `segments`. */
  active = 0;
  isAllSelected = false;
  /** What was typed in the active segment since focus reached it. */
  private typed = "";
  /** The last complete, possible value this visit held, "" once emptied. */
  private lastGood = "";
  private hasSeconds = false;
  /** The hours a typed part of the day names, until the hour is in. */
  private period: ReadonlySet<number> | undefined;
  readonly kind: DateKind;
  readonly preferences: DatePreferences;
  private readonly now: () => Date;

  constructor({ kind, preferences, now = () => new Date() }: FieldOptions) {
    this.kind = kind;
    this.preferences = preferences;
    this.now = now;
  }

  get layout() {
    return dateLayout(this.preferences, this.kind === "datetime");
  }

  get segments(): Segment[] {
    return this.layout.parts.filter((part): part is Segment => "name" in part);
  }

  /** Show a stored value; text that is no date leaves the field empty. */
  load(stored: string): void {
    this.draft = draftFromStored(stored, this.kind, this.layout.isTwelveHour);
    this.hasSeconds = !!this.draft.second;
    this.lastGood = this.complete() ?? "";
    this.typed = "";
    this.active = 0;
    this.isAllSelected = false;
    this.period = undefined;
  }

  /** Whether the active segment is still being typed. */
  get isTyping(): boolean {
    return !!this.typed;
  }

  focus(index: number): void {
    // A typed part of the day is for the hour after it, reached straight from
    // it; a press focuses that segment twice.
    const isNextFromPeriod =
      index === this.active + 1 &&
      this.segments[this.active]!.name === "dayPeriod";
    if (index !== this.active && !isNextFromPeriod) {
      this.period = undefined;
    }
    this.active = index;
    this.typed = "";
    this.isAllSelected = false;
  }

  selectAll(): void {
    this.isAllSelected = true;
    this.typed = "";
  }

  view(): SegmentView[] {
    return this.segments.map((segment, index) => {
      const { name } = segment;
      const text = segmentText(segment, this.draft, this.preferences);
      const isTyping =
        index === this.active && !!this.typed && name !== "dayPeriod";
      const empty = placeholder(segment, this.preferences);
      const [min, max] = this.range(name === "dayPeriod" ? "hour" : name);
      const unfilled = isTyping
        ? empty.slice(0, Math.max(0, empty.length - this.typed.length))
        : "";
      return {
        ...segment,
        text: isTyping ? unfilled + this.typed : (text ?? empty),
        unfilled,
        isPlaceholder: text === undefined,
        isHidden: name === "second" && !this.hasSeconds,
        value:
          name === "dayPeriod"
            ? undefined
            : (this.draft[name] as number | undefined),
        min,
        max,
      };
    });
  }

  /** A typed character goes into the active segment, or moves on from it. */
  type(char: string): void {
    if (this.isAllSelected) {
      this.clear();
    }
    const { name } = this.segments[this.active]!;
    const digit = digitValue(char);
    if (name !== "dayPeriod" && digit !== undefined) {
      this.typeDigit(name, digit);
    } else if (/^[\p{L}\p{M}]$/u.test(char)) {
      // Only AM and PM are words; a number takes no letters.
      if (name === "dayPeriod") {
        this.typeLetter(char);
      }
    } else if (this.typed && !/^[\p{N}\p{C}]$/u.test(char)) {
      // Whatever else is printed separates, once something is typed.
      this.advance();
    }
    this.keep();
  }

  /** Up and Down: this segment only, and nothing carries. */
  step(delta: 1 | -1): void {
    this.isAllSelected = false;
    this.typed = "";
    this.period = undefined;
    const { name } = this.segments[this.active]!;
    const now = this.nowDraft();
    if (name === "dayPeriod") {
      this.draft.isPm =
        this.draft.isPm === undefined ? now.isPm! : !this.draft.isPm;
    } else if (this.draft[name] === undefined) {
      this.set(name, now[name]!);
      if (name === "hour" && this.layout.isTwelveHour) {
        this.draft.isPm ??= now.isPm!;
      }
    } else {
      const [min, max] = this.range(name);
      const value = this.draft[name]!;
      const span = max - min + 1;
      // A typed 0 is below a range from 1: it steps to either end.
      const end = delta > 0 ? min : max;
      this.set(
        name,
        value < min ? end : ((value - min + delta + span) % span) + min,
      );
    }
    this.keep();
  }

  /** Backspace and Delete empty the segment; on an empty one they move. */
  erase(isForward: boolean): void {
    this.typed = "";
    this.period = undefined;
    if (this.isAllSelected) {
      this.clear();
      return;
    }
    const { name } = this.segments[this.active]!;
    const key = name === "dayPeriod" ? "isPm" : name;
    if (this.draft[key] === undefined) {
      this.active = this.neighbour(isForward ? 1 : -1) ?? this.active;
    } else {
      delete this.draft[key];
    }
    this.keep();
  }

  /** The segment `delta` away, hidden seconds skipped; none past an end. */
  neighbour(delta: 1 | -1): number | undefined {
    const segments = this.view();
    let index = this.active + delta;
    while (segments[index]?.isHidden) {
      index += delta;
    }
    return segments[index] ? index : undefined;
  }

  /** Empty everything; typing starts again at the first segment. */
  clear(): void {
    this.draft = {};
    this.active = 0;
    this.typed = "";
    this.isAllSelected = false;
    this.period = undefined;
    this.lastGood = "";
  }

  /** Replace the whole value with pasted text; false leaves it as it was. */
  paste(text: string): boolean {
    const stored = parsePasted(text, this.preferences, this.kind);
    if (stored === undefined) {
      return false;
    }
    const { active, hasSeconds } = this;
    this.load(stored);
    this.hasSeconds ||= hasSeconds;
    this.active = active;
    return true;
  }

  /** A day from the calendar. A new date and time gets midnight. */
  pickDay(year: number, month: number, day: number): void {
    this.draft = { ...this.draft, year, month, day };
    this.typed = "";
    this.period = undefined;
    this.isAllSelected = false;
    if (this.kind === "datetime") {
      const { hour, minute } = this.draft;
      if (hour === undefined && minute === undefined) {
        this.draft = withHour24(this.draft, 0, this.layout.isTwelveHour);
        this.draft.minute = 0;
        if (this.hasSeconds) {
          this.draft.second = 0;
        }
      }
      this.active = this.segments.findIndex(({ name }) => name === "hour");
    }
    this.keep();
  }

  /** Today, or now: unlike a day picked, it leaves focus where it was. */
  pickToday(): void {
    const { active } = this;
    const now = this.now();
    this.pickDay(now.getFullYear(), now.getMonth() + 1, now.getDate());
    if (this.kind === "datetime") {
      this.draft = withHour24(
        this.draft,
        now.getHours(),
        this.layout.isTwelveHour,
      );
      this.draft.minute = now.getMinutes();
      if (this.hasSeconds) {
        this.draft.second = 0;
      }
      this.keep();
    }
    this.active = active;
  }

  pickHour(hour: number): void {
    this.fillToday();
    this.draft = withHour24(this.draft, hour, this.layout.isTwelveHour);
    this.typed = "";
    this.period = undefined;
    this.keep();
  }

  pickMinute(minute: number): void {
    this.fillToday();
    this.draft.minute = minute;
    if (this.hasSeconds) {
      this.draft.second = 0;
    }
    this.typed = "";
    this.period = undefined;
    this.keep();
  }

  /**
   * What a save may write now: nothing while a segment is half typed or the
   * value is partial or impossible.
   */
  settledValue(): string | undefined {
    if (this.typed) {
      return undefined;
    }
    if (isEmptyDraft(this.draft)) {
      return "";
    }
    return isPossibleDate(this.draft) ? this.complete() : undefined;
  }

  /** What leaving the field writes. */
  leave(): string {
    if (isEmptyDraft(this.draft)) {
      return "";
    }
    return this.complete() ?? this.lastGood;
  }

  /** The stored form of the last complete value, for Copy. */
  get copyText(): string {
    return this.lastGood;
  }

  private complete(): string | undefined {
    return isComplete(this.draft, this.kind, this.hasSeconds)
      ? storedFromDraft(this.draft, this.kind, this.layout.isTwelveHour)
      : undefined;
  }

  private keep(): void {
    if (isEmptyDraft(this.draft)) {
      this.lastGood = "";
    } else if (isPossibleDate(this.draft)) {
      this.lastGood = this.complete() ?? this.lastGood;
    }
  }

  private advance(): void {
    this.typed = "";
    this.active = this.neighbour(1) ?? this.active;
  }

  private range(name: NumberName): readonly [number, number] {
    const hours = this.layout.isTwelveHour ? [1, 12] : [0, 23];
    const ranges: Record<NumberName, readonly [number, number]> = {
      year: [0, 9999],
      month: [1, 12],
      day: [1, 31],
      hour: hours as [number, number],
      minute: [0, 59],
      second: [0, 59],
    };
    return ranges[name];
  }

  private typeDigit(name: NumberName, digit: number): void {
    const [, max] = this.range(name);
    const width = String(max).length;
    const typed = (this.typed.length < width ? this.typed : "") + digit;
    const value = Number(typed);
    if (value > max) {
      return;
    }
    this.set(name, value);
    this.typed = typed;
    if (typed.length === width || (name !== "year" && value * 10 >= max)) {
      this.advance();
    }
  }

  private typeLetter(char: string): void {
    const words = periodWords(this.preferences);
    const starting = (start: string) =>
      start ? words.filter((word) => word.text.startsWith(start)) : [];
    let typed = plainWord(this.typed + char);
    let matches = starting(typed);
    if (!matches.length) {
      typed = plainWord(char);
      matches = starting(typed);
    }
    if (!matches.length) {
      return;
    }
    this.typed = typed;
    if (matches.length === 1) {
      const { hours } = matches[0]!;
      this.period = hours;
      this.draft.isPm = isPmFor(hours, this.draft.hour);
      this.advance();
    }
  }

  private set(name: NumberName, value: number): void {
    this.draft[name] = value;
    // The hour decides AM or PM for a part of the day typed before it.
    if (name === "hour" && this.period) {
      this.draft.isPm = isPmFor(this.period, value);
    }
  }

  private nowDraft(): DateDraft {
    const now = this.now();
    return withHour24(
      {
        year: now.getFullYear(),
        month: now.getMonth() + 1,
        day: now.getDate(),
        minute: now.getMinutes(),
        second: now.getSeconds(),
      },
      now.getHours(),
      this.layout.isTwelveHour,
    );
  }

  private fillToday(): void {
    const { year, month, day } = this.draft;
    if (year === undefined && month === undefined && day === undefined) {
      const now = this.now();
      this.draft = {
        ...this.draft,
        year: now.getFullYear(),
        month: now.getMonth() + 1,
        day: now.getDate(),
      };
    }
  }

  /** The hour 0-23 the draft holds, for the time list. */
  get hourOfDay(): number | undefined {
    return this.draft.hour === undefined
      ? undefined
      : hour24(this.draft, this.layout.isTwelveHour);
  }
}
