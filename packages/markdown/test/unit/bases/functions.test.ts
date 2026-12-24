import test from "node:test";
import assert from "node:assert/strict";
import { configureL10n } from "@workshop/l10n";
import { results, show, value } from "./vault";

const check = (
  rows: readonly (readonly [string, string])[],
  run?: Parameters<typeof results>[1],
) => assert.deepEqual(results(rows, run), rows);

const typeError = (name: string, parameter: string, types: string) =>
  `Error: Type error in "${name}", parameter "${parameter}". Expected ${types}.`;
const notEnough = (name: string) =>
  `Error: Cannot call function "${name}", not enough arguments.`;
const tooMany = (name: string) =>
  `Error: Cannot call function "${name}", too many arguments.`;
const noFunction = (name: string, type?: string) =>
  `Error: Cannot find function "${name}"${type ? ` on type ${type}` : ""}`;

test("arguments", () => {
  check([
    ["foo.lower()", "empty"],
    ["foo.round()", "empty"],
    ["foo.map(value)", "empty"],
    ["foo.isEmpty()", "true"],
    ['foo.isType("null")', "true"],
    ["foo.isTruthy()", "false"],
    ["foo.toString()", "null"],
    ['"a".contains(foo)', "empty"],
    ["max(1, foo)", "empty"],
    ["file.inFolder(foo)", "empty"],
    ["[1].join(foo)", "empty"],
    ["number(foo)", "empty"],
    ["list(foo)", "empty"],
    ["[1].contains(foo)", "false"],
    ["(2.55).round(foo)", "3"],
    ['"a".contains(1)', typeError("contains", "value", "String, given Number")],
    ['"a".contains()', notEnough("contains")],
    ['"a".contains("a", "b")', tooMany("contains")],
    ['"a".upper()', noFunction("upper", "String")],
    ["file.name.matches(/a/)", noFunction("matches", "String")],
    ["foo2()", noFunction("foo2")],
    ['taggedWith(file, "book")', noFunction("taggedWith")],
    ["now(1)", tooMany("now")],
    ["today(1)", tooMany("today")],
    ["random(1)", tooMany("random")],
    ['"A".LOWER()', "a"],
    ["MAX(1, 2)", "2"],
    ["[1].MAP(value + 1)", "[1]"],
    ["[1].map(Value)", "[empty]"],
    ['rel.contains("Ali")', "true"],
    ['"Alien".contains(rel)', "true"],
  ]);
});

test("global functions", () => {
  check([
    ['if(true,"a")', "a"],
    ['if(false,"a")', "empty"],
    ['if(foo,"a","b")', "b"],
    ['if(0,"a","b")', "b"],
    ['if("","a","b")', "b"],
    ['if([],"a","b")', "b"],
    ['if(true,"a",nope())', "a"],
    ['done.if("a","b")', "b"],
    ['IF(true,"a")', "a"],
    ['IF(1,"a")', typeError("IF", "condition", "Boolean, given Number")],
    ["now()", "2026-12-24T14:05:09"],
    ["today()", "2026-12-24"],
    ['date("2025-01-31")', "2025-01-31"],
    ['date("2025-01-31 10:20")', "2025-01-31T10:20:00"],
    ['date("2025-01-31T10:20:30")', "2025-01-31T10:20:30"],
    ['date("202501311020")', "2025-01-31T10:20:00"],
    ['date("20250131")', "2025-01-31"],
    ['date("2025/01/31")', "empty"],
    ['date("2025-1-5")', "empty"],
    ['date("abc")', "empty"],
    ['date("")', "empty"],
    ['date("2025-02-30")', "2025-03-02"],
    ['date("2025-13-01").year', "NaN"],
    ["date(due)", "2025-01-31"],
    ["date(5)", typeError("date", "input", "String, given Number")],
    ['date(link("2025-03-01"))', "2025-03-01"],
    // A URL and a tag are texts too, though these are no dates.
    ["date(url)", "empty"],
    ["date(file.tags[0])", "empty"],
    ["date(true)", typeError("date", "input", "String, given Boolean")],
    ['duration("1d")', "a day"],
    ['duration("1.5d")', "empty"],
    ['duration("1D")', "empty"],
    ['duration("P1D")', "empty"],
    ['number("3.4")', "3.4"],
    ['number("3.4abc")', "3.4"],
    ['number(" 12 ")', "12"],
    ['number("abc")', 'Error: Unable to parse "abc" as a number.'],
    ['number("")', 'Error: Unable to parse "" as a number.'],
    ["number(true)", "1"],
    ["number(false)", "0"],
    ['number(date("1970-01-02")) > 0', "true"],
    [
      'number(duration("1d"))',
      'Error: Unable to convert "Duration" to a number.',
    ],
    ["number([1])", 'Error: Unable to convert "List" to a number.'],
    ["min(1,2,3)", "1"],
    ["max(1,2,3)", "3"],
    ['max("3",1)', typeError("max", "values", "Number, given String")],
    ["max([1,2])", typeError("max", "values", "Number, given List")],
    ["max()", "empty"],
    ["random() >= 0 && random() < 1", "true"],
    ['list("a")', '["a"]'],
    ["list([1])", "[1]"],
    ['link("Alien")', "[[Alien]]"],
    ['link("Alien","A")', "[[Alien|A]]"],
    ['link("[[Alien|x]]","A")', "[[Alien|x]]"],
    ['link("https://obsidian.md","O").isType("url")', "true"],
    ["link(file)", "[[Books/Dune.md]]"],
    ["link(foo)", "empty"],
    ["link(5)", typeError("link", "path", "String, given Number")],
    ['file("Alien")', "Alien.md"],
    ['file(link("Alien"))', "Alien.md"],
    ['file(file("Alien"))', "Alien.md"],
    ['file("Nope")', "empty"],
    ['file("[[Alien]]")', "empty"],
    ['image("img/cover.png")', "![[img/cover.png]]"],
    ['image("https://a.b/c.png")', "![](https://a.b/c.png)"],
    ['image(link("cover.png"))', "![[img/cover.png]]"],
    ['image(link("Nope"))', "empty"],
    ['icon("arrow-right")', "arrow-right"],
    ['html("<b>x</b>")', "<b>x</b>"],
    ['escapeHTML("<a b=\\"c\\">&\'")', "&lt;a b=&quot;c&quot;&gt;&amp;'"],
  ]);
});

test("strings", () => {
  check([
    ['"Hello".length', "5"],
    ['"a😀".length', "3"],
    ['"Hello".contains("ell")', "true"],
    ['"Hello".contains("")', "false"],
    ['"Hello".containsAny("x","H")', "true"],
    ['"Hello".containsAny()', "false"],
    ['"Hello".containsAny("")', "true"],
    ['"Hello".containsAll("h","e")', "true"],
    ['"Hello".containsAll()', "true"],
    ['"Hello".containsAll("h","")', "true"],
    ['"Hello".startsWith("He")', "true"],
    ['"Hello".endsWith("lo")', "true"],
    ['"Hello".startsWith("")', "true"],
    ['"".isEmpty()', "true"],
    ['"HeLLo".lower()', "hello"],
    ['"hELLO wORLD-x  y".title()', "Hello World-x  Y"],
    ['"  hi  ".trim()', "hi"],
    ['"abc".reverse()', "cba"],
    ['"hello".slice(1,4)', "ell"],
    ['"hello".slice(-3)', "llo"],
    ['"hello".slice(3,1)', ""],
    ['"hello".slice()', notEnough("slice")],
    ['"ab".repeat(2)', "abab"],
    ['"ab".repeat(0)', ""],
    ['"ab".repeat(1.9)', "ab"],
    ['"ab".repeat(-1)', "Error: Invalid count value: -1"],
    ['"a:b:c".replace(":","-")', "a-b-c"],
    ['"a".replace("a","$&")', "$&"],
    ['"a:b:c".replace(/:/,"-")', "a-b:c"],
    ['"a:b:c".replace(/:/g,"-")', "a-b-c"],
    ['"John Smith".replace(/(\\w+) (\\w+)/,"$2, $1")', "Smith, John"],
    ['"abc".replace("","-")', "abc"],
    ['"a,b,c,d".split(",",3)', '["a","b","c"]'],
    ['"a,b,c,d".split(",",0)', "[]"],
    ['"abc".split("")', '["a","b","c"]'],
    ['"".split(",")', '[""]'],
    ['"a1b2c".split(/\\d/)', '["a","b","c"]'],
    ['"abc"[0]', "a"],
    ['"abc"[-1]', ""],
    ['"abc"[9]', ""],
    ['/abc/.matches("xabcde")', "true"],
    ['/ABC/.matches("abc")', "false"],
    ['/ABC/i.matches("abc")', "true"],
    ["/a/.matches(1)", typeError("matches", "value", "String, given Number")],
    ["/a/.matches(foo)", "empty"],
    ["/a/.toString()", "/a/"],
    ['["a","a","a"].map(/a/g.matches(value))', "[true,true,true]"],
  ]);
});

test("numbers", () => {
  check([
    ["(-5).abs()", "5"],
    ["(2.1).ceil()", "3"],
    ["(2.9).floor()", "2"],
    ["(2.5).round()", "3"],
    ["(-2.5).round()", "-2"],
    ["(2.345).round(2)", "2.35"],
    ["(1.005).round(2)", "1"],
    ["(123.456).round(-1)", "123"],
    ["(123.456).round(0)", "123"],
    ["(3.14159).toFixed(2)", "3.14"],
    ["(3).toFixed(2)", "3.00"],
    ["(3).toFixed()", notEnough("toFixed")],
    [
      "(3).toFixed(101)",
      "Error: toFixed() digits argument must be between 0 and 100",
    ],
    ["(5).isEmpty()", "false"],
    ["(5).length", 'Error: Cannot find "length" on type Number'],
    ['"3".round()', noFunction("round", "String")],
    ["5.abs()", "Syntax: Unable to parse formula. (position 2)"],
    ["-5.abs()", "Syntax: Unable to parse formula. (position 3)"],
    ["-(5).abs()", "-5"],
  ]);
});

test("links and URLs", () => {
  check([
    ['link("Alien").asFile()', "Alien.md"],
    ['link("Nope").asFile()', "empty"],
    ['link("Alien").linksTo(file("Alien"))', "true"],
    ['link("Alien").linksTo(file)', "false"],
    ["file.asLink().linksTo(file)", "true"],
    ['link("Alien#h").linksTo(file("Alien"))', "false"],
    ['alias.contains("Ali")', "true"],
    ["alias.length", "5"],
    ['url.contains("example")', "true"],
    ['url.startsWith("https")', "true"],
  ]);
});

test("files", () => {
  check([
    ["file.asLink()", "[[Books/Dune.md]]"],
    ['file.asLink("x")', "[[Books/Dune.md|x]]"],
    ["file.asLink(3)", "[[Books/Dune.md|3]]"],
    ['file.hasLink("Alien")', "true"],
    ['file.hasLink("Alien.md")', "true"],
    ['file.hasLink(file("Alien"))', "true"],
    ['file.hasLink(link("Alien"))', "true"],
    ['file.hasLink("cover.png")', "true"],
    ['file.hasLink("Nowhere")', "true"],
    ['file.hasLink("nowhere")', "false"],
    ['file.hasLink("alien")', "true"],
    ['file.hasLink("Alien#zzz")', "true"],
    ['file.hasTag("sci")', "true"],
    ['file.hasTag("#INLINE")', "true"],
    ['file.hasTag("x","sci/fi")', "true"],
    ['file.hasTag("sc")', "false"],
    ["file.hasTag()", "false"],
    ['file.hasTag("sci", foo)', "empty"],
    ['file.inFolder("Books")', "true"],
    ['file.inFolder("/Books/")', "true"],
    ['file.inFolder("books")', "false"],
    ['file.inFolder("Book")', "false"],
    ['file.inFolder("Books/Dune.md")', "false"],
    ['file.inFolder("")', "true"],
    ['file.inFolder("/")', "true"],
    ['file.hasProperty("price")', "true"],
    ['file.hasProperty("Price")', "false"],
    ['file.tags[0].matches("inline")', "true"],
  ]);
});

test("date fields and functions", () => {
  const at = 'date("2025-03-04 14:05:09")';
  check([
    [`${at}.year`, "2025"],
    [`${at}.month`, "3"],
    [`${at}.day`, "4"],
    [`${at}.hour`, "14"],
    [`${at}.minute`, "5"],
    [`${at}.second`, "9"],
    [`${at}.millisecond`, "0"],
    ['date("2025-03-04").hour', "0"],
    [`${at}.weekday`, 'Error: Cannot find "weekday" on type Date'],
    [`${at}.date()`, "2025-03-04"],
    [`${at}.time()`, "14:05:09"],
    ['date("2025-03-04").time()', "00:00:00"],
    [`${at}.format()`, notEnough("format")],
    ['date("2026-12-21").relative()', "4 days ago"],
    ['date("2026-12-27 14:05:09").relative()', "in 3 days"],
    ["now().relative()", "a few seconds ago"],
    ['date("2024-12-01").relative()', "2 years ago"],
    ["today().relative()", "14 hours ago"],
    ['date("2025-03-04").relative().year', "2025"],
    ['date("2025-03-04").relative() == date("2025-03-04")', "true"],
    ["foo.year", "empty"],
    ['foo.format("YYYY")', "empty"],
    ['"2025-01-01".format("YYYY")', noFunction("format", "String")],
  ]);
  assert.equal(
    value(`${at}.timestamp`).kind === "number" && show(`${at}.timestamp`),
    String(new Date(2025, 2, 4, 14, 5, 9).getTime()),
  );
});

test("format tokens", () => {
  const before = process.env.TZ;
  process.env.TZ = "UTC";
  try {
    const rows: [string, string][] = Object.entries({
      YYYY: "2025",
      YY: "25",
      M: "3",
      MM: "03",
      MMM: "Mar",
      MMMM: "March",
      D: "4",
      DD: "04",
      Do: "4th",
      d: "2",
      dd: "Tu",
      ddd: "Tue",
      dddd: "Tuesday",
      DDD: "63",
      Q: "1",
      W: "10",
      WW: "10",
      w: "10",
      ww: "10",
      wo: "10th",
      GGGG: "2025",
      gggg: "2025",
      gg: "25",
      H: "14",
      HH: "14",
      h: "2",
      hh: "02",
      m: "5",
      mm: "05",
      s: "9",
      ss: "09",
      SSS: "000",
      a: "pm",
      A: "PM",
      X: "1741097109",
      x: "1741097109000",
      Z: "+00:00",
      ZZ: "+0000",
      LL: "March 4, 2025",
      "[YYYY] YY": "YYYY 25",
      "": "2025-03-04T14:05:09+00:00",
    }).map(([format, text]) => [
      `date("2025-03-04 14:05:09").format("${format}")`,
      text,
    ]);
    check(rows);
  } finally {
    if (before === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = before;
    }
  }
});

test("lists", () => {
  check([
    ["[1,2,3][-1]", "3"],
    ["[1,2,3][3]", "empty"],
    ["[1,2,3][0.5]", "empty"],
    ['[1]["0"]', "Error: Array index must be an integer. Got String"],
    ["[1,2,3].length", "3"],
    ["[1,2,3].contains(2)", "true"],
    ['[1,2,3].contains("2")', "true"],
    ['["A"].contains("a")', "false"],
    ["[1,[2]].contains([2])", "true"],
    ["[1].contains()", notEnough("contains")],
    ["[1,2,3].containsAll(2,3)", "true"],
    ["[1,2,3].containsAll([2,3])", "true"],
    ["[1,2,3].containsAll()", "true"],
    ["[1,2,3].containsAll([])", "true"],
    ["[1,2,3].containsAny(3,4)", "true"],
    ["[1,2,3].containsAny([4,5])", "false"],
    ["[1,2,3].containsAny()", "false"],
    ["[1,2,3].containsAny([])", "false"],
    ["[1,2,3,4].filter(value > 2)", "[3,4]"],
    ["[1,2,3,4].filter(index > 0)", "[2,3,4]"],
    ["[1,2,3,4].map(value + index)", "[1,3,5,7]"],
    ["[[1,2],[3]].map(value.map(value * 10))", "[[10,20],[30]]"],
    ["[1,2,3].reduce(acc + value, 0)", "6"],
    ["[].reduce(acc + value, 5)", "5"],
    ['[1,2,3].reduce(acc + value, "")', "123"],
    ["[1,2,3].reduce(acc + value, foo)", "empty"],
    ["[1,3,2].reduce(if(acc == foo || value > acc, value, acc), foo)", "3"],
    ["[1].filter()", notEnough("filter")],
    ["[1].map(value, 2)", tooMany("map")],
    ["[1].reduce(acc)", notEnough("reduce")],
    ["[1,[2,[3,[4]]]].flat()", "[1,2,3,4]"],
    ["[].isEmpty()", "true"],
    ["[foo].isEmpty()", "false"],
    ['[1,foo,true].join("-")', "1-null-true"],
    ["[1].join()", notEnough("join")],
    ["[1,2,3].reverse()", "[3,2,1]"],
    ["[1,2,3,4].slice(1,3)", "[2,3]"],
    ["[1,2,3,4].slice(-2)", "[3,4]"],
    ["[1].slice()", notEnough("slice")],
    ["[10,9,1].sort()", "[1,9,10]"],
    ['["b","A","a","B"].sort()', '["A","a","b","B"]'],
    ['["item10","item2"].sort()', '["item2","item10"]'],
    ['[3,"a",1,"B",foo,true].sort()', '[1,3,"a","B",empty,true]'],
    ["[1,2,3].first()", noFunction("first", "List")],
    ["[3,1,2,1].unique()", "[1,2,3]"],
    ['["b",2,"a",1].unique()', '[1,2,"b","a"]'],
    ['[1,"1","A","a",foo,foo].unique()', '[1,"1","A","a",empty]'],
    ['[link("Alien"), link("alien")].unique().length', "1"],
  ]);
});

test("tag lists match as hasTag does, until they are reworked", () => {
  check([
    ['file.tags.contains("sci")', "true"],
    ['file.tags.contains("Sci/Fi")', "true"],
    ['file.tags.contains("#book")', "true"],
    ['tags.contains("sci")', "true"],
    ['file.tags.containsAny("x","inline")', "true"],
    ['file.tags.containsAll("sci","book")', "true"],
    ['file.tags.sort().contains("sci")', "false"],
    ['file.tags.slice(0).contains("sci")', "false"],
    ['file.tags.filter(true).contains("sci")', "false"],
    ['list(file.tags).contains("sci")', "true"],
    ['file.tags[1] == "#book"', "true"],
    ['file.tags[1] == "book"', "false"],
  ]);
});

test("statistics on lists", () => {
  check([
    ['[1,2,"3",foo].sum()', "3"],
    ['[1,2,"3",foo].mean()', "0.75"],
    ["[10,foo].mean()", "5"],
    ['[1,"a"].mean()', "0.5"],
    ['["a"].sum()', "empty"],
    ['["a"].mean()', "empty"],
    ["[1,3,10].median()", "3"],
    ["[1,3].median()", "2"],
    ["[1,3].min()", "1"],
    ["[1,3].max()", "3"],
    ["[2,4,4,4,5,5,7,9].stddev()", "2"],
    ['["2025-03-01","x"].earliest()', "2025-03-01T00:00:00"],
    ['["2025-03-01","2025-04-01"].latest()', "2025-04-01T00:00:00"],
  ]);
});

test("function arguments are of the parameter's type", () => {
  const text = (name: string, parameter: string, given: string) =>
    typeError(name, parameter, `String, given ${given}`);
  check([
    ['"abc".containsAny(["a","b"])', text("containsAny", "values", "List")],
    ['"abc".containsAll(1)', text("containsAll", "values", "Number")],
    ['"abc".containsAny(foo, "a")', "empty"],
    ['link("Alien").containsAny(foo)', "empty"],
    [
      'link("Alien").linksTo("Alien")',
      typeError("linksTo", "file", "File, given String"),
    ],
    ['link("Alien").linksTo(foo)', "empty"],
    ["file.hasLink(5)", text("hasLink", "otherFile", "Number")],
    ["file.hasLink(foo)", "empty"],
    ['link(date("2025-01-01"))', text("link", "path", "Date")],
    ["link([1])", text("link", "path", "List")],
    ["link(foo)", "empty"],
  ]);
});

test("format() writes names and weeks in the app's language", () => {
  const rows = (
    language: string,
    expected: Record<string, string>,
    date = "2025-03-09",
  ) => {
    configureL10n(undefined, language);
    try {
      check(
        Object.entries(expected).map(
          ([format, text]) =>
            [`date("${date}").format("${format}")`, text] as const,
        ),
      );
    } finally {
      configureL10n(undefined);
    }
  };
  // 9 March 2025 is a Sunday: the last day of a Chinese week.
  rows("zh-cn", {
    "MMMM MMM": "三月 3月",
    "dddd ddd dd": "星期日 周日 日",
    "gggg w ww e E": "2025 10 10 6 7",
    "W d": "10 0",
    LL: "2025年3月9日",
  });
  rows("en", { "MMMM dd w e": "March Su 11 0" });
  rows("de", { "MMMM dddd w": "März Sonntag 10" });
  // Week 1 holds January 4 in China, January 1 in the United States.
  rows("zh-cn", { "gggg w": "2020 53" }, "2021-01-01");
  rows("en", { "gggg w": "2021 1" }, "2021-01-01");
});
