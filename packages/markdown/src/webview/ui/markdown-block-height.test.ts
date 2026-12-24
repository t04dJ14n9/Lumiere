import assert from "node:assert/strict";
import test from "node:test";
import {
  charsPerLineForEstimate,
  clearMarkdownBlockContentWidth,
  clearMarkdownBlockHeights,
  markdownBlockEstimatedHeight,
  rememberMarkdownBlockContentWidth,
  rememberMarkdownBlockHeight,
  unwatchMarkdownBlock,
  watchMarkdownBlock,
  wrappedVisualRows,
} from "./markdown-block-height";

test("empty source still reserves one line of chrome", () => {
  assert.ok(markdownBlockEstimatedHeight("") > 20);
});

test("line count scales the reserve for tall callouts", () => {
  const small = markdownBlockEstimatedHeight("> [!note]\n> one\n");
  const lines = Array.from(
    { length: 40 },
    (_, i) => `> Callout body line ${i}`,
  );
  const large = markdownBlockEstimatedHeight(
    `> [!note] Tall\n${lines.join("\n")}`,
  );
  assert.ok(small > 40);
  assert.ok(large > small * 5);
  assert.ok(large > 800, `got ${large}`);
});

test("callouts reserve title/padding chrome beyond bare line×24", () => {
  const lines = Array.from(
    { length: 40 },
    (_, i) => `> Callout body line ${i} with enough text.`,
  );
  const source = `> [!note] Tall callout\n${lines.join("\n")}`;
  const height = markdownBlockEstimatedHeight(source);
  const bareLines = 12 + (1 + 40) * 24; // old CHROME + lines × LINE
  assert.ok(height > bareLines, `got ${height} bare=${bareLines}`);
  // Must clear 0.7 × ~1530 measured in the remount browser probe.
  assert.ok(height > 1100, `got ${height}`);
});

test("short Mermaid fences reserve tall SVG height, not bare line count", () => {
  const source = [
    "```mermaid",
    "flowchart TB",
    "  A[Start] --> B[Step]",
    "  B --> C[End]",
    "```",
  ].join("\n");
  const plain = markdownBlockEstimatedHeight(
    "> [!note]\n> one\n> two\n> three\n",
  );
  const mermaid = markdownBlockEstimatedHeight(source);
  assert.ok(mermaid >= 320, `got ${mermaid}`);
  assert.ok(
    mermaid > plain,
    `mermaid=${mermaid} should exceed same-ish line callout=${plain}`,
  );
});

test("short display math reserves MathJax height beyond bare line count", () => {
  // One source line can typeset a tall matrix / stacked fraction.
  const source =
    "$$\\begin{pmatrix}a\\\\b\\\\c\\\\d\\\\e\\\\f\\\\g\\\\h\\end{pmatrix}$$";
  const height = markdownBlockEstimatedHeight(source);
  const plainCallout = markdownBlockEstimatedHeight("> [!note]\n> x\n");
  assert.ok(height >= 300, `got ${height}`); // 8 TeX rows × 48 + chrome
  assert.ok(
    height > plainCallout,
    `math=${height} should exceed short callout=${plainCallout}`,
  );
});

test("HTML blocks with media height attrs reserve painted height, not line count", () => {
  const img = markdownBlockEstimatedHeight(
    '<img src="x.png" height="800" width="400">',
  );
  const iframe = markdownBlockEstimatedHeight(
    '<iframe src="https://example.com" height="500" width="800"></iframe>',
  );
  const bare = markdownBlockEstimatedHeight('<img src="x.png" alt="no size">');
  const plain = markdownBlockEstimatedHeight("<div>hello</div>");
  assert.ok(img >= 800, `img got ${img}`);
  assert.ok(iframe >= 500, `iframe got ${iframe}`);
  assert.ok(bare >= 200, `bare img got ${bare}`);
  assert.ok(plain < 80, `plain div got ${plain}`);
  assert.ok(img > plain * 10, `img=${img} plain=${plain}`);
});

test("short-tall flowchart fixture clears remount 0.7× measured guard", () => {
  // Browser mermaid-remount-height: measured ~638, needs afterRebuild ≥ ~447.
  const source = [
    "```mermaid",
    "flowchart TB",
    "  A[Start] --> B[Step one with a long label]",
    "  B --> C[Step two with a long label]",
    "  C --> D[Step three]",
    "  D --> E[Step four]",
    "  E --> F[Step five]",
    "  F --> G[End]",
    "```",
  ].join("\n");
  const height = markdownBlockEstimatedHeight(source);
  assert.ok(height >= 447, `got ${height}`);
});

test("HTML CSS height vh/em/% reserves beyond bare line count", () => {
  clearMarkdownBlockHeights();
  const vh = markdownBlockEstimatedHeight(
    '<div style="height: 80vh; background: #444">tall</div>',
  );
  const em = markdownBlockEstimatedHeight(
    '<div style="height: 40em">tall em</div>',
  );
  const pct = markdownBlockEstimatedHeight(
    '<section style="height: 50%">half</section>',
  );
  const plain = markdownBlockEstimatedHeight("<div>hello</div>");
  // 80% of VIEWPORT_FALLBACK 640 = 512 + chrome
  assert.ok(vh >= 500, `vh got ${vh}`);
  assert.ok(em >= 600, `em got ${em}`); // 40 × 16
  assert.ok(pct >= 300, `pct got ${pct}`);
  assert.ok(plain < 80, `plain got ${plain}`);
  assert.ok(vh > plain * 10, `vh=${vh} plain=${plain}`);
});

test("remembered HTML-block height beats the CSS-unit floor on remount", () => {
  clearMarkdownBlockHeights();
  const source = '<div style="height: 80vh">tall</div>';
  const floor = markdownBlockEstimatedHeight(source);
  rememberMarkdownBlockHeight(source, 900);
  const cached = markdownBlockEstimatedHeight(source);
  assert.ok(cached >= 900, `got ${cached}`);
  assert.ok(cached > floor, `${cached} vs floor ${floor}`);
  clearMarkdownBlockHeights();
  assert.equal(markdownBlockEstimatedHeight(source), floor);
});

test("HTML attribute height percent is not treated as CSS pixels", () => {
  clearMarkdownBlockHeights();
  const pct = markdownBlockEstimatedHeight(
    '<iframe src="https://example.com" height="100%" width="800"></iframe>',
  );
  const px = markdownBlockEstimatedHeight(
    '<iframe src="https://example.com" height="100" width="800"></iframe>',
  );
  // 100% of VIEWPORT_FALLBACK 640, not 100px
  assert.ok(pct >= 600, `pct attr got ${pct}`);
  assert.ok(px >= 100 && px < 200, `px attr got ${px}`);
  assert.ok(pct > px * 2, `pct=${pct} px=${px}`);
});

test("remembered MarkdownBlock height beats the formula on remount", () => {
  clearMarkdownBlockHeights();
  const source = "> [!note] Wrap\n> " + "word ".repeat(80);
  const floor = markdownBlockEstimatedHeight(source);
  rememberMarkdownBlockHeight(source, floor + 400);
  const cached = markdownBlockEstimatedHeight(source);
  assert.ok(cached >= floor + 400, `got ${cached}`);
  clearMarkdownBlockHeights();
  assert.equal(markdownBlockEstimatedHeight(source), floor);
});

test("a drawn Mermaid diagram's height is its estimate, even when the formula guesses taller", () => {
  clearMarkdownBlockHeights();
  const lines = Array.from({ length: 12 }, (_, n) => `  N${n} --> N${n + 1}`);
  const source = ["```mermaid", "flowchart TB", ...lines, "```"].join("\n");
  const formula = markdownBlockEstimatedHeight(source);
  rememberMarkdownBlockHeight(source, 220);
  assert.ok(formula > 600, `formula ${formula}`);
  assert.equal(markdownBlockEstimatedHeight(source), 220);
  clearMarkdownBlockHeights();
});

test("wrapping callout lines reserve multiple visual rows per source line", () => {
  const longLine =
    "> Callout body line 0 with a very long run of words that should wrap on a narrow pane and inflate the painted height beyond line times twenty four.";
  const source = `> [!note] Tall wrapping callout\n${Array.from({ length: 30 }, () => longLine).join("\n")}`;
  const rows = wrappedVisualRows(source);
  const height = markdownBlockEstimatedHeight(source);
  const plainLines = source.split("\n").length;
  assert.ok(rows > plainLines * 2, `rows=${rows} lines=${plainLines}`);
  // Painted ~2237 on a 480px pane; first-paint reserve must clear 0.7×.
  assert.ok(height >= 1560, `got ${height}`);
});

test("short callout lines stay near one visual row each", () => {
  const source = "> [!note]\n> one\n> two\n> three\n";
  const rows = wrappedVisualRows(source);
  assert.equal(rows, source.split("\n").length);
  const height = markdownBlockEstimatedHeight(source);
  assert.ok(height < 250, `got ${height}`);
});

test("live content width tightens charsPerLine vs fixed-40 fallback", () => {
  clearMarkdownBlockContentWidth();
  assert.equal(charsPerLineForEstimate(), 40);
  const long =
    "> Callout body line 0 with a very long run of words that should wrap more on a narrow pane than on a wide one for the live-width estimate.";
  const source = `> [!note] Narrow\n${Array.from({ length: 20 }, () => long).join("\n")}`;
  const wideFloor = markdownBlockEstimatedHeight(source);
  rememberMarkdownBlockContentWidth(211); // ~280px viewport content
  const narrowCpl = charsPerLineForEstimate();
  assert.ok(narrowCpl < 40, `narrow cpl ${narrowCpl}`);
  const narrowH = markdownBlockEstimatedHeight(source);
  assert.ok(narrowH > wideFloor, `narrow ${narrowH} vs fallback ${wideFloor}`);
  rememberMarkdownBlockContentWidth(1331);
  const wideCpl = charsPerLineForEstimate();
  assert.ok(wideCpl > 40, `wide cpl ${wideCpl}`);
  const wideH = markdownBlockEstimatedHeight(source);
  assert.ok(wideH <= wideFloor, `wide ${wideH} vs fallback ${wideFloor}`);
  clearMarkdownBlockContentWidth();
});

test("a block's remembered height follows its latest measure, down as well as up", () => {
  clearMarkdownBlockHeights();
  const callout = "> [!note] Wrap\n> " + "word ".repeat(80);
  rememberMarkdownBlockHeight(callout, 900);
  // The pane got wider, so the callout wraps less.
  rememberMarkdownBlockHeight(callout, 420);
  assert.equal(markdownBlockEstimatedHeight(callout), 420);
  clearMarkdownBlockHeights();
});

test("a measured formula's height wins over the guess for a formula", () => {
  clearMarkdownBlockHeights();
  const formula = "$$a + b$$";
  assert.ok(markdownBlockEstimatedHeight(formula) > 100, "the guess is tall");
  rememberMarkdownBlockHeight(formula, 46);
  assert.equal(markdownBlockEstimatedHeight(formula), 46);
  clearMarkdownBlockHeights();
});

test("a block holding its reserved height records no height", () => {
  clearMarkdownBlockHeights();
  const previous = globalThis.ResizeObserver;
  let report: ResizeObserverCallback = () => {};
  globalThis.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) {
      report = callback;
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  try {
    const formula = "$$c + d$$";
    const guess = markdownBlockEstimatedHeight(formula);
    const shell = {
      style: { minHeight: `${guess}px` },
      querySelector: () => null,
    } as unknown as HTMLElement;
    watchMarkdownBlock(shell, formula);
    const resized = (height: number) =>
      report(
        [{ contentRect: { height } } as ResizeObserverEntry],
        {} as ResizeObserver,
      );
    // The box is the reserve, not the formula.
    resized(guess);
    assert.equal(markdownBlockEstimatedHeight(formula), guess);
    shell.style.minHeight = "";
    resized(46);
    assert.equal(markdownBlockEstimatedHeight(formula), 46);
    unwatchMarkdownBlock(shell);
  } finally {
    globalThis.ResizeObserver = previous;
    clearMarkdownBlockHeights();
  }
});
