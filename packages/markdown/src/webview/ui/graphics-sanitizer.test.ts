import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { sanitizeGraphics } from "./graphics";

const svgNamespace = "http://www.w3.org/2000/svg";
const htmlNamespace = "http://www.w3.org/1999/xhtml";
const label = `<svg xmlns="${svgNamespace}"><foreignObject width="100" height="50"><div xmlns="${htmlNamespace}"><span>Visible 中文</span><br/>second line</div></foreignObject></svg>`;

// jsdom defaults deliberately disable scripts and subresource loading.
function withDocument(run: (document: Document) => void): void {
  const dom = new JSDOM("");
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: dom.window,
  });
  try {
    run(dom.window.document as unknown as Document);
  } finally {
    if (previous) {
      Object.defineProperty(globalThis, "window", previous);
    } else {
      Reflect.deleteProperty(globalThis, "window");
    }
    dom.window.close();
  }
}

function reparse(document: Document, html: string): HTMLDivElement {
  const container = document.createElement("div");
  container.innerHTML = html;
  return container;
}

test("trusted graphics preserve foreignObject XHTML label text and namespaces", () => {
  withDocument((document) => {
    const clean = reparse(
      document,
      sanitizeGraphics(label, { allowForeignObject: true }),
    );
    assert.equal(clean.querySelector("svg")?.namespaceURI, svgNamespace);
    assert.equal(
      clean.querySelector("foreignObject")?.namespaceURI,
      svgNamespace,
    );
    assert.equal(
      clean.querySelector("foreignObject div")?.namespaceURI,
      htmlNamespace,
    );
    assert.equal(clean.querySelector("span")?.textContent, "Visible 中文");
    assert.equal(clean.querySelector("br")?.namespaceURI, htmlNamespace);
    assert.match(clean.textContent ?? "", /second line/);
  });
});

function assertNoActiveContent(container: HTMLElement): void {
  assert.equal(
    container.querySelector("script,iframe,object,embed,form"),
    null,
  );
  for (const element of container.querySelectorAll("*")) {
    for (const attribute of element.attributes) {
      assert.doesNotMatch(attribute.name, /^on/i);
      if (["href", "xlink:href", "src"].includes(attribute.name)) {
        const protocol = Array.from(attribute.value)
          .filter(
            (character) =>
              character.charCodeAt(0) > 0x20 &&
              character.charCodeAt(0) !== 0x7f,
          )
          .join("");
        assert.doesNotMatch(
          protocol,
          /^(javascript:|vbscript:|data:text\/html)/i,
        );
      }
    }
  }
}

function foreignObject(contents: string): string {
  return `<svg xmlns="${svgNamespace}"><foreignObject><div xmlns="${htmlNamespace}">${contents}</div></foreignObject></svg>`;
}

test("trusted labels strip forbidden tags, event handlers and unsafe URLs after reparsing", () => {
  withDocument((document) => {
    const dirty = foreignObject(
      `<span onclick="alert(1)">Safe label</span><script>alert(1)</script><iframe src="https://example.invalid/"></iframe><object></object><embed/><form><input/></form><img src="x" onerror="alert(1)"><a href="javascript:alert(1)">bad</a>`,
    );
    const clean = reparse(
      document,
      sanitizeGraphics(dirty, { allowForeignObject: true }),
    );
    assert.match(clean.textContent ?? "", /Safe label/);
    assertNoActiveContent(clean);
    assert.equal(clean.querySelector("a")?.hasAttribute("href"), false);
  });
});

test("trusted graphics reject entity and control-obfuscated unsafe protocols", () => {
  withDocument((document) => {
    for (const url of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "java&#x09;script:alert(1)",
      "java&#10;script:alert(1)",
      "&#106;avascript:alert(1)",
      "vbscript:msgbox(1)",
      "data:text/html,<script>alert(1)</script>",
    ]) {
      const dirty = foreignObject(
        `<a href="${url}">Label</a><svg xmlns="${svgNamespace}"><a xlink:href="${url}" xmlns:xlink="http://www.w3.org/1999/xlink"><text>SVG</text></a></svg>`,
      );
      const clean = reparse(
        document,
        sanitizeGraphics(dirty, { allowForeignObject: true }),
      );
      assertNoActiveContent(clean);
      for (const link of clean.querySelectorAll("a")) {
        assert.equal(link.hasAttribute("href"), false);
        assert.equal(link.hasAttribute("xlink:href"), false);
      }
    }
  });
});

test("nested SVG HTML MathML namespace transitions remain inert after sink reparsing", () => {
  withDocument((document) => {
    const payloads = [
      foreignObject(
        `<svg xmlns="${svgNamespace}"><foreignObject><div xmlns="${htmlNamespace}"><img src="x" onerror="alert(1)"><script>alert(1)</script></div></foreignObject></svg>`,
      ),
      foreignObject(
        `<math xmlns="http://www.w3.org/1998/Math/MathML"><mtext><img src="x" onerror="alert(1)"></mtext></math>`,
      ),
      `<math><mtext><table><mglyph><style><!--</style><img title="--><img src=x onerror=alert(1)>">`,
      `<svg><p><style><g title="</style><img src=x onerror=alert(1)>">`,
    ];
    for (const dirty of payloads) {
      const once = reparse(
        document,
        sanitizeGraphics(dirty, { allowForeignObject: true }),
      );
      assertNoActiveContent(once);
      assertNoActiveContent(reparse(document, once.innerHTML));
    }
  });
});

test("one cached purifier does not leak trusted foreignObject settings to default calls", () => {
  withDocument((document) => {
    const trusted = () =>
      reparse(document, sanitizeGraphics(label, { allowForeignObject: true }));
    assert.equal(trusted().querySelectorAll("foreignObject").length, 1);
    const untrusted = reparse(document, sanitizeGraphics(label));
    assert.equal(untrusted.querySelector("foreignObject"), null);
    assert.doesNotMatch(untrusted.textContent ?? "", /Visible/);
    assert.equal(trusted().querySelector("span")?.textContent, "Visible 中文");
  });
});

test("default graphics retain MathJax SVG symbols and use references", () => {
  withDocument((document) => {
    const math = `<mjx-container><svg xmlns="${svgNamespace}"><defs><path id="glyph" d="M0 0L1 1"/></defs><use xlink:href="#glyph" xmlns:xlink="http://www.w3.org/1999/xlink"/></svg></mjx-container>`;
    const clean = reparse(document, sanitizeGraphics(math));
    assert.ok(clean.querySelector("mjx-container svg defs path"));
    assert.equal(
      clean.querySelector("use")?.getAttribute("xlink:href"),
      "#glyph",
    );
    assert.equal(clean.querySelector("use")?.namespaceURI, svgNamespace);
  });
});

test("trusted graphics retain compatible inline CSS and ordinary image URLs, not a CSS resource sandbox", () => {
  withDocument((document) => {
    // DOMPurify does not police CSS or fetches. Host CSP controls resource use;
    // jsdom here enables neither script execution nor resource loading.
    const dirty = foreignObject(
      `<style>.label { color: red }</style><span style="color:red">Styled label</span><img src="https://example.invalid/label.png"><img src="data:image/png;base64,AA=="><a href="https://example.invalid/note">Link</a>`,
    );
    const clean = reparse(
      document,
      sanitizeGraphics(dirty, { allowForeignObject: true }),
    );
    assert.match(clean.querySelector("style")?.textContent ?? "", /color: red/);
    assert.equal(
      clean.querySelector("span")?.getAttribute("style"),
      "color:red",
    );
    assert.deepEqual(
      [...clean.querySelectorAll("img")].map((image) =>
        image.getAttribute("src"),
      ),
      ["https://example.invalid/label.png", "data:image/png;base64,AA=="],
    );
    assert.equal(
      clean.querySelector("a")?.getAttribute("href"),
      "https://example.invalid/note",
    );
    assertNoActiveContent(clean);
  });
});

// What Mermaid puts in a label for `$$...$$` once HTML labels are on: KaTeX's
// MathML (its annotation removed), in a div inside the node's foreignObject.
const KATEX_LABEL = `<span class="katex"><math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><semantics><mrow><msub><mi>α</mi><mi>t</mi></msub><mo>=</mo><mo stretchy="false">(</mo><mo separator="true">,</mo><mi mathvariant="normal">/</mi><msqrt><mi>d</mi></msqrt></mrow></semantics></math></span>`;
const KATEX_TABLE = `<math><mtable rowspacing="0.16em" columnalign="center center"><mtr><mtd><mstyle scriptlevel="0" displaystyle="false"><mi>a</mi></mstyle></mtd></mtr></mtable></math>`;
const MATH = { allowForeignObject: true, allowMathMl: true };

test("MathML in a label is dropped unless the caller asks for it", () => {
  withDocument((document) => {
    for (const options of [
      {},
      { allowForeignObject: true },
      { allowForeignObject: true, allowMathMl: false },
    ]) {
      const clean = reparse(
        document,
        sanitizeGraphics(foreignObject(KATEX_LABEL + KATEX_TABLE), options),
      );
      assert.equal(clean.querySelector("math"), null);
      assert.equal(clean.querySelector("mi, mo, mtable"), null);
    }
  });
});

test("MathML in a label is kept, with its attributes, when the caller asks for it", () => {
  withDocument((document) => {
    const clean = reparse(
      document,
      sanitizeGraphics(foreignObject(KATEX_LABEL + KATEX_TABLE), MATH),
    );
    const math = clean.querySelector("math");
    assert.equal(math?.namespaceURI, "http://www.w3.org/1998/Math/MathML");
    assert.equal(math?.getAttribute("display"), "block");
    assert.equal(clean.querySelector("msqrt mi")?.textContent, "d");
    assert.equal(
      clean.querySelector("mo[separator]")?.getAttribute("separator"),
      "true",
    );
    assert.equal(
      clean.querySelector("mtable")?.getAttribute("columnalign"),
      "center center",
    );
    assert.equal(
      clean.querySelector("mstyle")?.getAttribute("displaystyle"),
      "false",
    );
    // The label still sits in its foreignObject, in the HTML namespace.
    assert.equal(
      clean.querySelector("foreignObject div span.katex math")?.namespaceURI,
      "http://www.w3.org/1998/Math/MathML",
    );
  });
});

/** The MathML payloads, each aimed at a different way past a sanitizer. */
const HOSTILE_MATHML: Record<string, string> = {
  "event handlers on MathML elements": `<math onclick="alert(1)" onload="alert(1)"><mi onmouseover="alert(1)" onfocus="alert(1)" onerror="alert(1)">x</mi><mrow onpointerdown="alert(1)" ontoggle="alert(1)"><mn onanimationstart="alert(1)">1</mn></mrow></math>`,
  "href with javascript:": `<math><mrow href="javascript:alert(1)"><mi>x</mi></mrow><mi href=" JaVa&#x09;Script:alert(1)">y</mi><mo href="&#106;avascript:alert(1)">z</mo></math>`,
  "xlink:href with javascript:": `<math xmlns:xlink="http://www.w3.org/1999/xlink"><mi xlink:href="javascript:alert(1)">x</mi><mrow xlink:href="vbscript:msgbox(1)"><mn>1</mn></mrow></math>`,
  maction: `<math xmlns:xlink="http://www.w3.org/1999/xlink"><maction actiontype="statusline#evil" xlink:href="javascript:alert(1)" href="javascript:alert(1)" onclick="alert(1)"><mtext>click</mtext><mtext>x</mtext></maction></math>`,
  "annotation-xml carrying HTML": `<math><semantics><mrow><mi>x</mi></mrow><annotation-xml encoding="text/html"><img src="x" onerror="alert(1)"><script>alert(1)</script><a href="javascript:alert(1)">l</a></annotation-xml></semantics></math>`,
  "annotation with an encoding": `<math><semantics><mrow><mi>x</mi></mrow><annotation encoding="application/x-tex" onclick="alert(1)">\\alpha</annotation></semantics></math>`,
  "mglyph and style in a table": `<math><mtext><table><mglyph><style><!--</style><img title="--><img src=x onerror=alert(1)>"></mglyph></table></mtext></math>`,
  mglyph: `<math><mtext><mglyph src="x" onerror="alert(1)" alt="a"></mglyph></mtext></math>`,
  malignmark: `<math><mtext><malignmark><img src="x" onerror="alert(1)"></malignmark></mtext><mtext><malignmark onclick="alert(1)"></malignmark></mtext></math>`,
  "style in MathML": `<math><style>mi { background: url(javascript:alert(1)) }</style><mi>x</mi><mtext><style>*{x:y}</style></mtext></math>`,
  "HTML broken out of MathML": `<math><mtext><div onclick="alert(1)"><img src=x onerror=alert(1)></div></mtext><mi><script>alert(1)</script></mi></math>`,
  "MathML inside SVG inside MathML": `<math><mi><svg><foreignObject><math><mtext><img src="x" onerror="alert(1)"></mtext></math></foreignObject></svg></mi></math>`,
};

test("hostile MathML keeps no active content when the caller asks for MathML", () => {
  withDocument((document) => {
    for (const [name, payload] of Object.entries(HOSTILE_MATHML)) {
      for (const dirty of [payload, foreignObject(payload)]) {
        const once = reparse(document, sanitizeGraphics(dirty, MATH));
        // MathML was kept (the option is on), and still holds nothing live.
        assert.ok(once.querySelector("math"), name);
        assertNoActiveContent(once);
        assert.equal(
          once.querySelector("maction, annotation-xml, annotation, malignmark"),
          null,
          name,
        );
        assert.equal(once.querySelector("math style"), null, name);
        // Serialised and parsed again, as a sink would, nothing has woken up.
        const twice = reparse(document, once.innerHTML);
        assertNoActiveContent(twice);
        assert.equal(twice.querySelector("math style"), null, name);
        for (const link of twice.querySelectorAll("math [href]")) {
          assert.doesNotMatch(link.getAttribute("href") ?? "", /script/i, name);
        }
      }
    }
  });
});

test("hostile MathML is dropped whole when the caller does not ask for MathML", () => {
  withDocument((document) => {
    for (const [name, payload] of Object.entries(HOSTILE_MATHML)) {
      const clean = reparse(
        document,
        sanitizeGraphics(foreignObject(payload), { allowForeignObject: true }),
      );
      assertNoActiveContent(clean);
      assert.equal(clean.querySelector("math"), null, name);
    }
  });
});

test("inline styles are stripped from math and its descendants", () => {
  withDocument((document) => {
    const input = foreignObject(
      '<math style="color:red"><mtext><span style="color:red">x</span></mtext></math>',
    );
    const clean = reparse(document, sanitizeGraphics(input, MATH));
    assert.equal(clean.querySelector("math")?.textContent, "x");
    assert.equal(clean.querySelector("math[style], math [style]"), null);
  });
});

test("a style outside math is kept as before when the caller asks for MathML", () => {
  withDocument((document) => {
    const label = foreignObject(`<style>.x{color:red}</style><span>a</span>`);
    for (const options of [{ allowForeignObject: true }, MATH]) {
      const clean = reparse(document, sanitizeGraphics(label, options));
      assert.equal(clean.querySelector("style")?.textContent, ".x{color:red}");
    }
  });
});

test("asking for MathML in one call does not leak into the next", () => {
  withDocument((document) => {
    const withMath = () =>
      reparse(document, sanitizeGraphics(foreignObject(KATEX_TABLE), MATH));
    assert.ok(withMath().querySelector("math mtable"));
    const without = reparse(
      document,
      sanitizeGraphics(foreignObject(KATEX_TABLE), {
        allowForeignObject: true,
      }),
    );
    assert.equal(without.querySelector("math"), null);
    assert.ok(withMath().querySelector("math mtable"));
  });
});
