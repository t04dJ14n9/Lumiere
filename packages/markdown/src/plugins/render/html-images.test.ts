import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { insertRenderedHtml } from "./security";

/** The images of `html` as the page receives them. */
function inserted(html: string, trusted = true) {
  const dom = new JSDOM("");
  try {
    const container = dom.window.document.createElement("div");
    insertRenderedHtml(container as unknown as HTMLElement, html, trusted);
    return [...container.querySelectorAll("img")].map((image) => ({
      src: image.getAttribute("src"),
      resource: image.getAttribute("data-resource"),
      width: image.getAttribute("width"),
    }));
  } finally {
    dom.window.close();
  }
}

test("a raw HTML image's path reaches the page as a resource, never as a request", () => {
  // The figure of deepseek-ai/Engram's README, centred as GitHub shows it.
  assert.deepEqual(
    inserted(
      '<p align="center">\n  <img width="90%" src="figures/scaling_law.png" alt="Scaling Law">\n</p>',
    ),
    [{ src: null, resource: "figures/scaling_law.png", width: "90%" }],
  );
});

test("vault-root and dot paths are resources too, in any workspace", () => {
  assert.deepEqual(
    inserted('<img src="/wiki/a.png"><img src=" ./b c.png ">', false),
    [
      { src: null, resource: "/wiki/a.png", width: null },
      { src: null, resource: "./b c.png", width: null },
    ],
  );
});

test("addresses and in-note anchors keep their src", () => {
  assert.deepEqual(
    inserted(
      '<img src="https://example.com/a.png"><img src="data:image/png;base64,AA=="><img src="//cdn.example.com/a.png"><img src="#top"><img src="">',
    ),
    [
      { src: "https://example.com/a.png", resource: null, width: null },
      { src: "data:image/png;base64,AA==", resource: null, width: null },
      { src: "//cdn.example.com/a.png", resource: null, width: null },
      { src: "#top", resource: null, width: null },
      { src: "", resource: null, width: null },
    ],
  );
});

test("a Markdown image's placeholder is left as it is", () => {
  assert.deepEqual(
    inserted('<img class="note-image" data-resource="a.png" alt="a">'),
    [{ src: null, resource: "a.png", width: null }],
  );
});

/** The attributes of `selector`'s elements in `html` as the page receives them. */
function attributes(html: string, selector: string, names: string[]) {
  const dom = new JSDOM("");
  try {
    const container = dom.window.document.createElement("div");
    insertRenderedHtml(container as unknown as HTMLElement, html, true);
    return [...container.querySelectorAll(selector)].map((element) =>
      Object.fromEntries(
        names.map((name) => [name, element.getAttribute(name)]),
      ),
    );
  } finally {
    dom.window.close();
  }
}

test("a srcset that names a file gives way to the resolved src", () => {
  assert.deepEqual(
    attributes(
      '<img src="a.png" srcset="a@2x.png 2x, a@3x.png 3x" sizes="50vw"><img srcset="b.png 1x,b@2x.png 2x">',
      "img",
      ["src", "srcset", "sizes", "data-resource"],
    ),
    [
      { src: null, srcset: null, sizes: null, "data-resource": "a.png" },
      { src: null, srcset: null, sizes: null, "data-resource": "b.png" },
    ],
  );
});

test("a srcset of addresses is kept, a data: URL's comma included", () => {
  assert.deepEqual(
    attributes(
      '<img src="https://example.com/a.png" srcset="data:image/png;base64,AA== 1x, https://example.com/a2.png 2x">',
      "img",
      ["src", "srcset"],
    ),
    [
      {
        src: "https://example.com/a.png",
        srcset: "data:image/png;base64,AA== 1x, https://example.com/a2.png 2x",
      },
    ],
  );
});

test("a picture's source that names a file is dropped, so its image shows", () => {
  assert.deepEqual(
    attributes(
      '<picture><source srcset="a.webp" type="image/webp"><source srcset="https://example.com/a.avif"><img src="https://example.com/a.png"></picture>',
      "picture > *",
      ["srcset", "src"],
    ),
    [
      { srcset: "https://example.com/a.avif", src: null },
      { srcset: null, src: "https://example.com/a.png" },
    ],
  );
});

test("a picture whose image names a file shows that image, as written", () => {
  assert.deepEqual(
    attributes(
      '<picture><source media="(prefers-color-scheme: dark)" srcset="https://example.com/dark.png"><img src="light.png"></picture>',
      "picture > *",
      ["srcset", "data-resource"],
    ),
    [{ srcset: null, "data-resource": "light.png" }],
  );
});

test("the note's own data-resource-src is dropped, so only Render sets it", () => {
  assert.deepEqual(
    attributes(
      '<iframe src="https://example.com/" data-resource-src="page.html"></iframe><video data-resource-poster="x.png"></video>',
      "iframe, video",
      ["src", "data-resource-src", "data-resource-poster"],
    ),
    [
      {
        src: "https://example.com/",
        "data-resource-src": null,
        "data-resource-poster": null,
      },
      { src: null, "data-resource-src": null, "data-resource-poster": null },
    ],
  );
});

test("raw media keeps its element; its paths wait for Embeds", () => {
  assert.deepEqual(
    attributes(
      '<video controls width="320" src="clips/a.mp4" poster="clips/a.jpg"><track src="a.vtt" kind="captions"></video><audio controls><source src="b.ogg" type="audio/ogg"><source src="https://example.com/b.mp3"></audio>',
      "video, track, audio, source",
      [
        "src",
        "poster",
        "controls",
        "data-resource-src",
        "data-resource-poster",
      ],
    ),
    [
      {
        src: null,
        poster: null,
        controls: "",
        "data-resource-src": "clips/a.mp4",
        "data-resource-poster": "clips/a.jpg",
      },
      // A caption track is not resolved (see the README).
      {
        src: "a.vtt",
        poster: null,
        controls: null,
        "data-resource-src": null,
        "data-resource-poster": null,
      },
      {
        src: null,
        poster: null,
        controls: "",
        "data-resource-src": null,
        "data-resource-poster": null,
      },
      {
        src: null,
        poster: null,
        controls: null,
        "data-resource-src": "b.ogg",
        "data-resource-poster": null,
      },
      {
        src: "https://example.com/b.mp3",
        poster: null,
        controls: null,
        "data-resource-src": null,
        "data-resource-poster": null,
      },
    ],
  );
});
