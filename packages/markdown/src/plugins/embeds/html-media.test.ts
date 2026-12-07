import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import type { Resources } from "../resources/api";
import { HtmlMediaPaths } from "./html-media";
import { forgetEmbedResources } from "./resource-cache";

/** Resolve `html`'s media paths against a vault holding `files`. */
async function resolved(html: string, files: Record<string, string>) {
  const dom = new JSDOM("");
  const container = dom.window.document.createElement("div");
  container.innerHTML = html;
  const loads: string[] = [];
  for (const media of container.querySelectorAll("video, audio")) {
    (media as unknown as { load(): void }).load = () => {
      loads.push(media.localName);
    };
  }
  const requested: string[] = [];
  const resources: Resources = {
    load: async (target) => {
      requested.push(target);
      const url = files[target];
      if (url === undefined) {
        throw new Error(`missing ${target}`);
      }
      return { kind: "video", source: `file:///vault/${target}`, url };
    },
  };
  const media = new HtmlMediaPaths({
    container,
    resources,
    documentUri: "file:///vault/notes/a.md",
  });
  media.start();
  await settle();
  return { container, loads, requested, media, resources };
}

function settle() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

test("a raw video's src and poster resolve on the author's element", async () => {
  const { container, loads } = await resolved(
    '<video controls data-resource-src="clips/a.mp4" data-resource-poster="clips/a.jpg"></video>',
    { "clips/a.mp4": "res:/a.mp4", "clips/a.jpg": "res:/a.jpg" },
  );
  const video = container.querySelector("video")!;
  assert.equal(video.getAttribute("src"), "res:/a.mp4");
  assert.equal(video.getAttribute("poster"), "res:/a.jpg");
  assert.equal(video.hasAttribute("controls"), true);
  assert.deepEqual(loads, []);
});

test("a source given its file makes its media element load again", async () => {
  const { container, loads } = await resolved(
    '<audio controls><source data-resource-src="b.ogg"></audio>',
    { "b.ogg": "res:/b.ogg" },
  );
  assert.equal(
    container.querySelector("source")!.getAttribute("src"),
    "res:/b.ogg",
  );
  assert.deepEqual(loads, ["audio"]);
});

test("a fragment is kept for the media, a query is not looked up", async () => {
  const { container, requested } = await resolved(
    '<video data-resource-src="clip.mp4?v=2#t=30"></video>',
    { "clip.mp4": "res:/clip.mp4?mtime=1" },
  );
  assert.deepEqual(requested, ["clip.mp4"]);
  assert.equal(
    container.querySelector("video")!.getAttribute("src"),
    "res:/clip.mp4?mtime=1#t=30",
  );
});

test("the attribute on anything but media is never followed", async () => {
  const { container, requested } = await resolved(
    '<iframe src="https://example.com/" data-resource-src="page.html"></iframe><img data-resource-poster="a.png">',
    { "page.html": "res:/page.html", "a.png": "res:/a.png" },
  );
  assert.deepEqual(requested, []);
  assert.equal(
    container.querySelector("iframe")!.getAttribute("src"),
    "https://example.com/",
  );
});

test("a missing file says why, then shows once the host finds it", async () => {
  const files: Record<string, string> = {};
  const { container, media } = await resolved(
    '<video title="Demo" data-resource-src="gone.mp4"></video>',
    files,
  );
  const video = container.querySelector("video")!;
  assert.equal(video.hasAttribute("src"), false);
  assert.match(video.title, /gone\.mp4/);
  files["gone.mp4"] = "res:/gone.mp4";
  media.retryMissing();
  await settle();
  assert.equal(video.getAttribute("src"), "res:/gone.mp4");
  assert.equal(video.title, "Demo");
});

test("a file that changes is loaded again; a disposed pass writes nothing", async () => {
  const files = { "a.mp4": "res:/a.mp4?1" };
  const { container, media, resources } = await resolved(
    '<video data-resource-src="a.mp4"></video>',
    files,
  );
  const video = container.querySelector("video")!;
  files["a.mp4"] = "res:/a.mp4?2";
  // What Embeds does before it reloads a changed file (webview.ts).
  forgetEmbedResources(resources);
  media.reload(new Set(["file:///vault/a.mp4"]));
  await settle();
  assert.equal(video.getAttribute("src"), "res:/a.mp4?2");
  files["a.mp4"] = "res:/a.mp4?3";
  forgetEmbedResources(resources);
  media.reload(new Set(["file:///vault/a.mp4"]));
  media.dispose();
  await settle();
  assert.equal(video.getAttribute("src"), "res:/a.mp4?2");
});
