import { withDom } from "../../../test/support/jsdom-globals";
import test from "node:test";
import assert from "node:assert/strict";
import { insertRenderedHtml } from "./security";

/** Just enough DOM: elements with attributes, found by tag or `[src]`. */
class FakeElement {
  readonly attributes = new Map<string, string>();
  loading = "";
  removed = false;
  constructor(readonly tag: string) {}
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  remove(): void {
    this.removed = true;
  }
}

class FakeFragment {
  constructor(readonly children: FakeElement[]) {}
  querySelectorAll(selector: string): FakeElement[] {
    const live = this.children.filter((child) => !child.removed);
    return selector === "[src]"
      ? live.filter((child) => child.attributes.has("src"))
      : live.filter((child) => child.tag === selector);
  }
}

function page(parse: (html: string) => FakeElement[]) {
  const inserted: { tag: string; sandbox: string | null }[][] = [];
  const container = {
    ownerDocument: {
      createElement: (tag: string) => {
        assert.equal(tag, "template");
        const template = {
          content: new FakeFragment([]),
          set innerHTML(html: string) {
            template.content = new FakeFragment(parse(html));
          },
        };
        return template;
      },
    },
    // What the page holds the moment the rendered nodes go in.
    replaceChildren(content: FakeFragment) {
      inserted.push(
        content.querySelectorAll("iframe").map((frame) => ({
          tag: frame.tag,
          sandbox: frame.getAttribute("sandbox"),
        })),
      );
    },
  };
  return { container: container as unknown as HTMLElement, inserted };
}

function frame(src: string): FakeElement {
  const element = new FakeElement("iframe");
  element.setAttribute("src", src);
  return element;
}

test("a rendered iframe is sandboxed before it is in the page", () => {
  const f = page(() => [frame("https://example.com/embed")]);
  insertRenderedHtml(f.container, "<iframe></iframe>", true);
  assert.deepEqual(f.inserted, [
    [
      {
        tag: "iframe",
        sandbox: "allow-scripts allow-same-origin allow-presentation",
      },
    ],
  ]);
});

test("an untrusted note's iframes and remote sources never reach the page", () => {
  const image = new FakeElement("img");
  image.setAttribute("src", "https://example.com/a.png");
  const f = page(() => [frame("https://example.com/embed"), image]);
  insertRenderedHtml(f.container, "<iframe></iframe><img>", false);
  assert.deepEqual(f.inserted, [[]]);
  assert.equal(image.getAttribute("src"), null);
});

test("Restricted Mode filters remote media before insertion and keeps local resources", () => {
  withDom("<main></main>", (win) => {
    const box = win.document.querySelector("main")!;
    const html = `<img src=" local.png" srcset="local.png 1x, //example.test/img 2x">
      <video poster=" https://example.test/poster"></video>
      <svg><image href="https://example.test/a" xlink:href="//example.test/a"></image></svg>
      <span style="background-image:url(https://example.test/b)"></span>
      <i style="color: red"></i><a href="https://example.test/">link</a>`;
    insertRenderedHtml(box, html, false);
    assert.equal(box.querySelector("[poster], image[href], span[style]"), null);
    assert.equal(box.querySelector("image")!.hasAttribute("xlink:href"), false);
    assert.ok(box.querySelector("i[style]"));
    // The local path is left for Embeds to resolve from the note.
    assert.equal(box.querySelector("img[srcset], img[src]"), null);
    assert.ok(box.querySelector('img[data-resource="local.png"]'));
    assert.ok(box.querySelector("a[href]"));
    insertRenderedHtml(box, html, true);
    assert.ok(box.querySelector("video[poster]"));
    assert.ok(box.querySelector('img[data-resource="local.png"]'));
  });
});

test("Restricted Mode removes the remote background and preserves the status box style", () => {
  withDom("<main></main>", (win) => {
    const box = win.document.querySelector("main")!;
    insertRenderedHtml(
      box,
      `<span style="color:red; background-image:url(fallback.png); background-image:url('//example.test/a;b'); border:1px solid; --icon:url(local.png); --caption:'url(https://text.test)'; --remote:u\\72l(https://img.test)"></span>`,
      false,
    );
    const style = box.querySelector("span")!.style;
    assert.equal(style.color, "red");
    assert.match(style.backgroundImage, /fallback.png/);
    assert.equal(style.borderWidth, "1px");
    assert.equal(style.getPropertyValue("--icon"), "url(local.png)");
    assert.ok(
      style.getPropertyValue("--caption").includes("https://text.test"),
    );
    assert.equal(style.getPropertyValue("--remote"), "");
  });
});

test("a responsive image without src keeps its local image in Restricted Mode", () => {
  withDom("<main></main>", () => {
    const box = document.querySelector("main")!;
    insertRenderedHtml(
      box,
      '<picture><source srcset="//example.test/only.png 1x"><img srcset="local.png 1x, https://example.test/img 2x, local,large.png 3x, data:image/png;base64,AAAA 4x"></picture>',
      false,
    );
    assert.equal(box.querySelector("source, img[srcset]"), null);
    assert.equal(
      box.querySelector("img")!.getAttribute("data-resource"),
      "local.png",
    );
  });
});

test("an author's aria-label shows on hover", () => {
  withDom("<main></main>", () => {
    const box = document.querySelector("main")!;
    insertRenderedHtml(
      box,
      '<span aria-label="Last checked in May">ok</span><abbr title="Own" aria-label="Other">a</abbr><button aria-label="Toggle callout">›</button><input aria-label="Task">',
      true,
    );
    assert.deepEqual(
      [...box.children].map((element) => element.getAttribute("title")),
      ["Last checked in May", "Own", null, null],
    );
  });
});
