/**
 * What Moment.js's locales write where `Intl` does not, or writes something
 * else: the first day of the week, ordinals, AM and PM, the long date formats
 * and some short names. It covers VS Code's display languages; any other
 * takes what `Intl` gives, with English weeks and ordinals. Pure: no DOM, VS
 * Code or Node APIs.
 */

/** Where a locale starts its weeks, and which day of January week 1 holds. */
export interface WeekRule {
  /** 0 (Sunday) – 6. */
  start: number;
  holds: number;
}

/** ISO 8601: weeks start on Monday, week 1 holds January 4. */
export const ISO_WEEK: WeekRule = { start: 1, holds: 4 };
export const ENGLISH_WEEK: WeekRule = { start: 0, holds: 1 };

/** Languages without rules below whose weeks are not the English ones. */
export const OTHER_WEEKS: Readonly<Record<string, WeekRule>> = {
  "en-gb": ISO_WEEK,
  hu: ISO_WEEK,
};

/** Names in calendar order, `_` between them; weekdays from Sunday. */
export interface LocaleRules {
  week?: WeekRule;
  /** `unit` is the token without its `o`: `D`, `M`, `w`, `DDD`. */
  ordinal: (value: number, unit: string) => string;
  /** Absent, AM and PM. */
  meridiem?: (hours: number, minutes: number) => string;
  /** Moment's `LT`, `LTS`, `L`, `LL`, `LLL` and `LLLL`. */
  formats: readonly [string, string, string, string, string, string];
  /** `l` to `llll` where shortening the four above would not give them. */
  shortFormats?: Readonly<Record<string, string>>;
  /** Where the language's own test for a month after a day differs. */
  dayBeforeMonth?: RegExp;
  months?: string;
  /** `MMMM` after a day of the month, where it differs. */
  monthsAfterDay?: string;
  monthsShort?: string;
  /** `MMM` after a day of the month, where it differs. */
  monthsShortAfterDay?: string;
  /** `MMM` in a pattern that holds `-MMM-`, where it differs. */
  monthsShortBetweenDashes?: string;
  weekdaysShort?: string;
  weekdaysMin?: string;
}

/** A suffix per unit; a unit with none is the bare number. */
const suffixed =
  (suffixes: Readonly<Record<string, string>>) =>
  (value: number, unit: string) =>
    `${value}${suffixes[unit] ?? ""}`;

const always = (suffix: string) => (value: number) => `${value}${suffix}`;

const halves =
  (morning: string, afternoon: string) =>
  (hours: number): string =>
    hours < 12 ? morning : afternoon;

/** Chinese names six parts of the day. */
function chineseDayPart(hours: number, minutes: number): string {
  const clock = hours * 100 + minutes;
  const parts: [number, string][] = [
    [600, "凌晨"],
    [900, "早上"],
    [1130, "上午"],
    [1230, "中午"],
    [1800, "下午"],
  ];
  return parts.find(([end]) => clock < end)?.[1] ?? "晚上";
}

function russianDayPart(hours: number): string {
  if (hours < 4) {
    return "ночи";
  }
  if (hours < 12) {
    return "утра";
  }
  return hours < 17 ? "дня" : "вечера";
}

/** French marks only the first day; weeks are feminine. */
function frenchOrdinal(value: number, unit: string): string {
  if (unit === "D") {
    return value === 1 ? "1er" : String(value);
  }
  const first = /^w$/i.test(unit) ? "re" : "er";
  return `${value}${value === 1 ? first : "e"}`;
}

/** The Turkish suffix follows the number's last vowel. */
const TURKISH_SUFFIXES: Readonly<Record<number, string>> = {
  1: "'inci",
  2: "'nci",
  3: "'üncü",
  4: "'üncü",
  5: "'inci",
  6: "'ncı",
  7: "'nci",
  8: "'inci",
  9: "'uncu",
  10: "'uncu",
  20: "'nci",
  30: "'uncu",
  40: "'ıncı",
  50: "'nci",
  60: "'ıncı",
  70: "'inci",
  80: "'inci",
  90: "'ıncı",
  100: "'üncü",
};

function turkishOrdinal(value: number, unit: string): string {
  if (/^d$/i.test(unit)) {
    return String(value);
  }
  const last = value % 10;
  const key = last || value % 100 || 100;
  return `${value}${TURKISH_SUFFIXES[key] ?? ""}`;
}

export const LOCALE_RULES: Readonly<Record<string, LocaleRules>> = {
  "zh-cn": {
    week: ISO_WEEK,
    ordinal: suffixed({
      d: "日",
      D: "日",
      DDD: "日",
      M: "月",
      w: "周",
      W: "周",
    }),
    meridiem: chineseDayPart,
    formats: [
      "HH:mm",
      "HH:mm:ss",
      "YYYY/MM/DD",
      "YYYY年M月D日",
      "YYYY年M月D日Ah点mm分",
      "YYYY年M月D日ddddAh点mm分",
    ],
    shortFormats: {
      lll: "YYYY年M月D日 HH:mm",
      llll: "YYYY年M月D日dddd HH:mm",
    },
  },
  "zh-tw": {
    ordinal: suffixed({
      d: "日",
      D: "日",
      DDD: "日",
      M: "月",
      w: "週",
      W: "週",
    }),
    meridiem: chineseDayPart,
    formats: [
      "HH:mm",
      "HH:mm:ss",
      "YYYY/MM/DD",
      "YYYY年M月D日",
      "YYYY年M月D日 HH:mm",
      "YYYY年M月D日dddd HH:mm",
    ],
    shortFormats: { llll: "YYYY年M月D日dddd HH:mm" },
    months: "一月_二月_三月_四月_五月_六月_七月_八月_九月_十月_十一月_十二月",
  },
  ja: {
    ordinal: suffixed({ d: "日", D: "日", DDD: "日" }),
    meridiem: halves("午前", "午後"),
    formats: [
      "HH:mm",
      "HH:mm:ss",
      "YYYY/MM/DD",
      "YYYY年M月D日",
      "YYYY年M月D日 HH:mm",
      "YYYY年M月D日 dddd HH:mm",
    ],
    shortFormats: { l: "YYYY/MM/DD", llll: "YYYY年M月D日(ddd) HH:mm" },
  },
  ko: {
    ordinal: suffixed({
      d: "일",
      D: "일",
      DDD: "일",
      M: "월",
      w: "주",
      W: "주",
    }),
    meridiem: halves("오전", "오후"),
    formats: [
      "A h:mm",
      "A h:mm:ss",
      "YYYY.MM.DD.",
      "YYYY년 MMMM D일",
      "YYYY년 MMMM D일 A h:mm",
      "YYYY년 MMMM D일 dddd A h:mm",
    ],
    shortFormats: {
      l: "YYYY.MM.DD.",
      llll: "YYYY년 MMMM D일 dddd A h:mm",
    },
  },
  de: {
    week: ISO_WEEK,
    ordinal: always("."),
    formats: [
      "HH:mm",
      "HH:mm:ss",
      "DD.MM.YYYY",
      "D. MMMM YYYY",
      "D. MMMM YYYY HH:mm",
      "dddd, D. MMMM YYYY HH:mm",
    ],
    monthsShort: "Jan._Feb._März_Apr._Mai_Juni_Juli_Aug._Sep._Okt._Nov._Dez.",
    weekdaysShort: "So._Mo._Di._Mi._Do._Fr._Sa.",
  },
  fr: {
    week: ISO_WEEK,
    ordinal: frenchOrdinal,
    formats: [
      "HH:mm",
      "HH:mm:ss",
      "DD/MM/YYYY",
      "D MMMM YYYY",
      "D MMMM YYYY HH:mm",
      "dddd D MMMM YYYY HH:mm",
    ],
  },
  es: {
    week: ISO_WEEK,
    ordinal: always("º"),
    formats: [
      "H:mm",
      "H:mm:ss",
      "DD/MM/YYYY",
      "D [de] MMMM [de] YYYY",
      "D [de] MMMM [de] YYYY H:mm",
      "dddd, D [de] MMMM [de] YYYY H:mm",
    ],
    monthsShort: "ene._feb._mar._abr._may._jun._jul._ago._sep._oct._nov._dic.",
    monthsShortBetweenDashes: "ene_feb_mar_abr_may_jun_jul_ago_sep_oct_nov_dic",
    weekdaysShort: "dom._lun._mar._mié._jue._vie._sáb.",
  },
  it: {
    week: ISO_WEEK,
    ordinal: always("º"),
    formats: [
      "HH:mm",
      "HH:mm:ss",
      "DD/MM/YYYY",
      "D MMMM YYYY",
      "D MMMM YYYY HH:mm",
      "dddd D MMMM YYYY HH:mm",
    ],
  },
  "pt-br": {
    ordinal: always("º"),
    formats: [
      "HH:mm",
      "HH:mm:ss",
      "DD/MM/YYYY",
      "D [de] MMMM [de] YYYY",
      "D [de] MMMM [de] YYYY [às] HH:mm",
      "dddd, D [de] MMMM [de] YYYY [às] HH:mm",
    ],
    monthsShort: "jan_fev_mar_abr_mai_jun_jul_ago_set_out_nov_dez",
    weekdaysShort: "dom_seg_ter_qua_qui_sex_sáb",
    weekdaysMin: "do_2ª_3ª_4ª_5ª_6ª_sá",
  },
  ru: {
    week: ISO_WEEK,
    ordinal: suffixed({
      d: "-й",
      D: "-го",
      DDD: "-й",
      M: "-й",
      w: "-я",
      W: "-я",
    }),
    meridiem: russianDayPart,
    formats: [
      "H:mm",
      "H:mm:ss",
      "DD.MM.YYYY",
      "D MMMM YYYY г.",
      "D MMMM YYYY г., H:mm",
      "dddd, D MMMM YYYY г., H:mm",
    ],
    monthsShortAfterDay:
      "янв._февр._мар._апр._мая_июня_июля_авг._сент._окт._нояб._дек.",
  },
  pl: {
    week: ISO_WEEK,
    ordinal: always("."),
    formats: [
      "HH:mm",
      "HH:mm:ss",
      "DD.MM.YYYY",
      "D MMMM YYYY",
      "D MMMM YYYY HH:mm",
      "dddd, D MMMM YYYY HH:mm",
    ],
    dayBeforeMonth: /D MMMM/,
    weekdaysShort: "ndz_pon_wt_śr_czw_pt_sob",
    weekdaysMin: "Nd_Pn_Wt_Śr_Cz_Pt_So",
  },
  cs: {
    week: ISO_WEEK,
    ordinal: always("."),
    formats: [
      "H:mm",
      "H:mm:ss",
      "DD.MM.YYYY",
      "D. MMMM YYYY",
      "D. MMMM YYYY H:mm",
      "dddd D. MMMM YYYY H:mm",
    ],
    shortFormats: { l: "D. M. YYYY" },
    // Moment has these two the other way round from the grammar.
    months:
      "ledna_února_března_dubna_května_června_července_srpna_září_října_listopadu_prosince",
    monthsAfterDay:
      "leden_únor_březen_duben_květen_červen_červenec_srpen_září_říjen_listopad_prosinec",
  },
  tr: {
    week: { start: 1, holds: 1 },
    ordinal: turkishOrdinal,
    meridiem: halves("ÖÖ", "ÖS"),
    formats: [
      "HH:mm",
      "HH:mm:ss",
      "DD.MM.YYYY",
      "D MMMM YYYY",
      "D MMMM YYYY HH:mm",
      "dddd, D MMMM YYYY HH:mm",
    ],
    weekdaysMin: "Pz_Pt_Sa_Ça_Pe_Cu_Ct",
  },
};
