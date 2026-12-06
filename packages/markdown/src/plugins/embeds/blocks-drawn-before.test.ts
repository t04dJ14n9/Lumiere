import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { holdsUnresolvedPlaceholder } from "./blocks-drawn-before";
import { embedsWebview } from "./webview";

function content(html: string): ParentNode {
  return JSDOM.fragment(`<div class="cm-content">${html}</div>`);
}

test("an HTML block drawn before Embeds started holds an image to resolve", () => {
  assert.equal(
    holdsUnresolvedPlaceholder(
      content(
        '<div class="hybrid-block hybrid-HTMLBlock"><div class="markdown-rendered"><p align="center"><img width="90%" data-resource="figures/scaling_law.png" alt="Scaling Law"></p></div></div>',
      ),
    ),
    true,
  );
});

test("rendered blocks without placeholders are not drawn again", () => {
  assert.equal(
    holdsUnresolvedPlaceholder(
      content(
        '<div class="cm-line">Text</div><div class="markdown-rendered"><p align="center"><img src="https://example.com/a.png"></p></div>',
      ),
    ),
    false,
  );
});

test("only rendered blocks count, not the note's own lines", () => {
  assert.equal(
    holdsUnresolvedPlaceholder(
      content('<div class="cm-line"><span data-resource="a.png"></span></div>'),
    ),
    false,
  );
});

/** The events Embeds emits when it starts over a page holding `html`. */
function emittedOnStart(html: string): string[] {
  const emitted: string[] = [];
  const ctx = {
    render: { trusted: true },
    resources: {},
    rpc: { call: async () => true },
    logger: { warn() {} },
    commands: { register: () => () => {} },
    editor: {
      extend: () => () => {},
      view: { dom: new EventTarget(), contentDOM: content(html) },
    },
    livePreview: { block: () => () => {}, inline: () => () => {} },
    effect(register: () => unknown) {
      register();
    },
    on() {},
    emit(event: string) {
      emitted.push(event);
    },
  };
  void embedsWebview.apply(ctx as never, undefined as never);
  return emitted;
}

test("Embeds draws the blocks drawn before it again, once, only when one holds a placeholder", () => {
  assert.deepEqual(
    emittedOnStart(
      '<div class="markdown-rendered"><img data-resource="figures/a.png"></div>',
    ),
    ["render/changed"],
  );
  assert.deepEqual(
    emittedOnStart('<div class="markdown-rendered"><p>Text</p></div>'),
    [],
  );
});

test("an HTML block's raw media path counts as a placeholder too", () => {
  assert.equal(
    holdsUnresolvedPlaceholder(
      content(
        '<div class="markdown-rendered"><video controls data-resource-src="clips/a.mp4"></video></div>',
      ),
    ),
    true,
  );
});
