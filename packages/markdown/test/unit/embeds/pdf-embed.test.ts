import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import {
  boxArea,
  formatPdfOpenTarget,
  parsePdfEmbedSubpath,
  pdfFilename,
} from "../../../src/plugins/embeds/pdf-subpath";
import { openPdfInEngine } from "../../../src/plugins/embeds/pdf-engine";
import { OutsidePageError } from "../../../src/plugins/embeds/pdf-documents";
import { embedEstimatedHeight } from "../../../src/plugins/embeds/estimated-height";

const require = createRequire(import.meta.url);

test("parsePdfEmbedSubpath parses #page=N, #height=H, and #page=N&height=H", () => {
  assert.deepEqual(parsePdfEmbedSubpath("document.pdf"), { page: 1 });
  assert.deepEqual(parsePdfEmbedSubpath("document.pdf#page=3"), { page: 3 });
  assert.deepEqual(parsePdfEmbedSubpath("document.pdf#height=400"), {
    page: 1,
    height: 400,
  });
  assert.deepEqual(parsePdfEmbedSubpath("document.pdf#page=3&height=400"), {
    page: 3,
    height: 400,
  });
  assert.deepEqual(
    parsePdfEmbedSubpath("folder/doc.pdf#height=320&page=4|Alias"),
    {
      page: 4,
      height: 320,
    },
  );
  assert.deepEqual(parsePdfEmbedSubpath("document.pdf", 360), {
    page: 1,
    height: 360,
  });
  assert.deepEqual(parsePdfEmbedSubpath("document.pdf#page=0&height=-10"), {
    page: 1,
  });
});

test("formatPdfOpenTarget and pdfFilename format viewer open targets and display names", () => {
  assert.equal(
    formatPdfOpenTarget("attachments/paper.pdf", 1),
    "attachments/paper.pdf#page=1",
  );
  assert.equal(
    formatPdfOpenTarget("attachments/paper.pdf#page=3&height=400", 3),
    "attachments/paper.pdf#page=3",
  );
  assert.equal(
    formatPdfOpenTarget("attachments/paper.pdf#height=400|Paper", 5),
    "attachments/paper.pdf#page=5",
  );
  assert.equal(
    pdfFilename("attachments/my%20paper.pdf#page=2&height=400"),
    "my paper.pdf",
  );
});

const wasmBuffer = readFileSync(
  require.resolve("@embedpdf/engine-runtime-wasm32/embedpdf.wasm"),
);
const wasmArrayBuffer = wasmBuffer.buffer.slice(
  wasmBuffer.byteOffset,
  wasmBuffer.byteOffset + wasmBuffer.byteLength,
);

/** Open `bytes`, render one page about `width` wide, and close the document. */
async function renderPdfPageFromBytes(
  bytes: Uint8Array,
  page: number,
  width: number,
  wasm: ArrayBuffer,
) {
  const document = await openPdfInEngine(bytes, wasm);
  try {
    return await document.render(page, width);
  } finally {
    await document.close();
  }
}

test("an open PDF renders page after page without opening it again", async () => {
  const document = await openPdfInEngine(
    turnedPdf(300, 400, 0),
    wasmArrayBuffer,
  );
  try {
    const first = await document.render(1, 300);
    const again = await document.render(1, 600);
    assert.equal(document.pageCount, 1);
    assert.equal(first.width, 300);
    assert.equal(again.width, 600);
  } finally {
    await document.close();
  }
});

test("a HiDPI screen gets more pixels for the same width on the page", async () => {
  const document = await openPdfInEngine(
    turnedPdf(300, 400, 0),
    wasmArrayBuffer,
  );
  try {
    const plain = await document.render(1, 300);
    const dense = await document.render(1, 300, 2);
    assert.deepEqual([plain.width, plain.cssWidth], [300, 300]);
    assert.deepEqual([dense.width, dense.cssWidth], [600, 300]);
    // A small page is enlarged at most 2.5 times before the screen's ratio.
    const small = await document.render(1, 3000, 2);
    assert.deepEqual([small.width, small.cssWidth], [1500, 750]);
  } finally {
    await document.close();
  }
});

test("a large page's bitmap is capped, and keeps its width on the page", async () => {
  const document = await openPdfInEngine(
    turnedPdf(2000, 100, 0),
    wasmArrayBuffer,
  );
  try {
    const rendered = await document.render(1, 300, 3);
    assert.deepEqual([rendered.width, rendered.cssWidth], [900, 2000]);
  } finally {
    await document.close();
  }
});

test("renderPdfPageFromBytes renders PDF pages via EmbedPDF's engine", async () => {
  const samplePdf = new Uint8Array(
    readFileSync(path.resolve("test/fixtures/vault/attachments/sample.pdf")),
  );

  const rendered = await renderPdfPageFromBytes(
    samplePdf,
    1,
    600,
    wasmArrayBuffer,
  );
  assert.equal(rendered.pageCount, 1);
  assert.equal(rendered.page, 1);
  assert.ok(rendered.width >= 600);
  assert.ok(rendered.height > 0);
  assert.equal(rendered.rgba.length, rendered.width * rendered.height * 4);

  const clamped = await renderPdfPageFromBytes(
    samplePdf,
    5,
    600,
    wasmArrayBuffer,
  );
  assert.equal(clamped.page, 1);
});

/** A one-page PDF of `width` x `height` points that the file turns by `rotate` degrees. */
function turnedPdf(width: number, height: number, rotate: number): Uint8Array {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Rotate ${rotate} >>`,
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((body, index) => {
    const offset = out.length;
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = out.length;
  const entries = offsets.map(
    (offset) => `${String(offset).padStart(10, "0")} 00000 n \n`,
  );
  out += `xref\n0 4\n0000000000 65535 f \n${entries.join("")}`;
  out += `trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

test("renderPdfPageFromBytes draws a turned page the way a viewer shows it", async () => {
  // 300 x 400 points, turned a quarter: it shows 400 wide and 300 tall.
  const turned = await renderPdfPageFromBytes(
    turnedPdf(300, 400, 90),
    1,
    400,
    wasmArrayBuffer,
  );
  assert.equal(turned.width, 400);
  assert.equal(turned.height, 300);
  const upright = await renderPdfPageFromBytes(
    turnedPdf(300, 400, 0),
    1,
    600,
    wasmArrayBuffer,
  );
  assert.equal(upright.width, 600);
  assert.equal(upright.height, 800);
});

test("renderPdfPageFromBytes rejects bytes that are not a PDF, and keeps working", async () => {
  await assert.rejects(
    renderPdfPageFromBytes(new Uint8Array([1, 2, 3]), 1, 600, wasmArrayBuffer),
  );
  const rendered = await renderPdfPageFromBytes(
    turnedPdf(300, 400, 0),
    1,
    300,
    wasmArrayBuffer,
  );
  assert.equal(rendered.width, 300);
});

test("the embed's toolbar keeps one line per control and truncates a long name", () => {
  const css = readFileSync(
    new URL("../../../src/plugins/embeds/embeds.css", import.meta.url),
    "utf8",
  );
  const rule = (selector: string) => {
    const start = css.indexOf(`\n${selector} {`);
    assert.ok(start >= 0, `${selector} is styled`);
    return css.slice(start, css.indexOf("}", start));
  };
  const title = rule(".pdf-embed .pdf-embed-title");
  assert.match(title, /white-space:\s*nowrap/);
  assert.match(title, /text-overflow:\s*ellipsis/);
  for (const selector of [
    ".pdf-embed .pdf-page-numbers",
    ".pdf-embed .pdf-open-button",
  ]) {
    assert.match(rule(selector), /white-space:\s*nowrap/);
  }
});

test("a box's Open PDF keeps out of the block's Edit corner", () => {
  const css = readFileSync(
    new URL("../../../src/plugins/embeds/embeds.css", import.meta.url),
    "utf8",
  );
  const start = css.indexOf("\n.pdf-crop .pdf-open-button {");
  const rule = css.slice(start, css.indexOf("}", start));
  // .open-embed sets `top: 0`; both ends set would stretch the button.
  assert.match(rule, /top:\s*auto;\s*bottom:\s*6px/);
});

test("a rect or viewrect in the subpath makes the embed a box of the page", () => {
  assert.deepEqual(parsePdfEmbedSubpath("a.pdf#page=3&rect=10,20,110,80"), {
    page: 3,
    box: { kind: "rect", numbers: [10, 20, 110, 80] },
  });
  assert.deepEqual(
    parsePdfEmbedSubpath("a.pdf#page=2&viewrect=1.5,2,30,40&width=300|Fig"),
    {
      page: 2,
      width: 300,
      box: { kind: "viewRect", numbers: [1.5, 2, 30, 40] },
    },
  );
  // rect wins over viewrect; a box needs a page, four numbers and an area.
  assert.equal(
    parsePdfEmbedSubpath("a.pdf#page=1&viewrect=1,2,3,4&rect=1,2,3,4").box
      ?.kind,
    "rect",
  );
  for (const none of [
    "a.pdf#rect=1,2,3,4",
    "a.pdf#page=1&rect=1,2,3",
    "a.pdf#page=1&rect=1,2,x,4",
    "a.pdf#page=1&rect=1,2,1,4",
    "a.pdf#page=1&viewrect=1,2,-3,4",
  ]) {
    assert.equal(parsePdfEmbedSubpath(none).box, undefined, none);
  }
});

test("Open PDF on an embed keeps the whole place while it shows that page", () => {
  const place =
    "a.pdf#page=3&selection=4,0,5,20&color=red&%3A~%3Atext=Scaled%20dot%2Dproduct";
  assert.equal(formatPdfOpenTarget(`${place}|Alias`, 3), place);
  assert.equal(formatPdfOpenTarget(place, 4), "a.pdf#page=4");
  assert.equal(
    formatPdfOpenTarget("a.pdf#page=3&rect=1,2,3,4&width=300&height=9", 3),
    "a.pdf#page=3&rect=1,2,3,4",
  );
  assert.equal(
    formatPdfOpenTarget("a.pdf#:~:text=a%20b", 1),
    "a.pdf#page=1&:~:text=a%20b",
  );
});

test("a rect is placed from the crop box, y up; a viewrect as it is", () => {
  const layout = {
    pdfCropBox: { left: 40, bottom: 60, right: 440, top: 660 },
    size: { width: 400, height: 600 },
  };
  assert.deepEqual(
    boxArea({ kind: "rect", numbers: [140, 560, 90, 510] }, layout),
    { x: 50, y: 100, width: 50, height: 50 },
  );
  assert.deepEqual(
    boxArea({ kind: "viewRect", numbers: [10, 20, 30, 40] }, layout),
    { x: 10, y: 20, width: 30, height: 40 },
  );
  // Clipped to the page; nothing left is no box.
  assert.deepEqual(
    boxArea({ kind: "viewRect", numbers: [-10, 580, 30, 40] }, layout),
    { x: 0, y: 580, width: 20, height: 20 },
  );
  assert.equal(
    boxArea({ kind: "viewRect", numbers: [500, 0, 30, 40] }, layout),
    undefined,
  );
});

test("a box of a page is drawn at the width asked, turned as the page is", async () => {
  for (const [rotate, height] of [
    [0, 100],
    [90, 400],
  ] as const) {
    const document = await openPdfInEngine(
      turnedPdf(300, 400, rotate),
      wasmArrayBuffer,
    );
    try {
      const picture = await document.render(1, 200, 2, {
        kind: "rect",
        numbers: [0, 0, 100, 50],
      });
      // 100 x 50 points: turned a quarter it shows 50 wide and 100 tall.
      assert.equal(picture.width, 400);
      assert.equal(picture.height, height * 2);
      assert.equal(picture.rgba.length, picture.width * picture.height * 4);
    } finally {
      await document.close();
    }
  }
});

test("a box embed reserves a height from its box and width", () => {
  const chrome = 16;
  assert.equal(
    embedEstimatedHeight("![[a.pdf#page=1&rect=0,0,200,100|300]]"),
    150 + chrome,
  );
  assert.equal(
    embedEstimatedHeight("![f](a.pdf#page=1&viewrect=0,0,100,50&width=400)"),
    200 + chrome,
  );
  assert.equal(embedEstimatedHeight("![[a.pdf#page=1]]"), 48 + chrome);
});

test("an angle-bracket path with spaces reserves the box's own height", () => {
  assert.equal(
    embedEstimatedHeight("![a](<my paper.pdf#page=1&rect=0,0,200,100>)"),
    embedEstimatedHeight("![[my paper.pdf#page=1&rect=0,0,200,100]]"),
  );
});

test("a box off its page is told apart from a file that cannot be drawn", async () => {
  const document = await openPdfInEngine(
    turnedPdf(300, 400, 0),
    wasmArrayBuffer,
  );
  try {
    const box = { kind: "rect", numbers: [5000, 5000, 6000, 6000] } as const;
    await assert.rejects(document.render(1, 300, 1, box), OutsidePageError);
    await assert.rejects(document.render(99, 300, 1, box), OutsidePageError);
  } finally {
    await document.close();
  }
});
