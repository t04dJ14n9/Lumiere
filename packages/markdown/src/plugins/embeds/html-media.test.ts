import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import type { RenderPass } from "../render/api";
import type { Resources } from "../resources/api";
import { resolveHtmlMediaPaths } from "./html-media";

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
  const disposers: (() => void)[] = [];
  const pass = {
    container,
    documentUri: "file:///vault/notes/a.md",
    onDispose: (dispose: () => void) => disposers.push(dispose),
  } as unknown as RenderPass;
  const resources: Resources = {
    load: async (target) => {
      const url = files[target];
      if (url === undefined) {
        throw new Error(`missing ${target}`);
      }
      return { kind: "video", source: target, url };
    },
  };
  resolveHtmlMediaPaths(pass, resources);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { container, loads, dispose: () => disposers.forEach((d) => d()) };
}

test("a raw video's src and poster resolve on the author's element", async () => {
  const { container, loads } = await resolved(
    '<video controls data-resource-src="clips/a.mp4" data-resource-poster="clips/a.jpg"></video>',
    {
      "clips/a.mp4": "vscode-resource:/a.mp4",
      "clips/a.jpg": "vscode-resource:/a.jpg",
    },
  );
  const video = container.querySelector("video")!;
  assert.equal(video.getAttribute("src"), "vscode-resource:/a.mp4");
  assert.equal(video.getAttribute("poster"), "vscode-resource:/a.jpg");
  assert.equal(video.hasAttribute("controls"), true);
  assert.deepEqual(loads, []);
});

test("a source given its file makes its media element load again", async () => {
  const { container, loads } = await resolved(
    '<audio controls><source data-resource-src="b.ogg"></audio>',
    { "b.ogg": "vscode-resource:/b.ogg" },
  );
  assert.equal(
    container.querySelector("source")!.getAttribute("src"),
    "vscode-resource:/b.ogg",
  );
  assert.deepEqual(loads, ["audio"]);
});

test("a path that does not resolve leaves the element empty, saying why", async () => {
  const { container } = await resolved(
    '<video data-resource-src="gone.mp4"></video>',
    {},
  );
  const video = container.querySelector("video")!;
  assert.equal(video.hasAttribute("src"), false);
  assert.match(video.title, /gone\.mp4/);
});
