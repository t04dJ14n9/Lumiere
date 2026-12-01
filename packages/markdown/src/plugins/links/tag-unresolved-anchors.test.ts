import test from "node:test";
import assert from "node:assert/strict";
import { tagUnresolvedAnchors } from "./tag-unresolved-anchors";

function anchor(href: string, cls = ""): HTMLAnchorElement {
  const names = new Set(cls.split(/\s+/).filter(Boolean));
  const el = {
    href,
    attrs: { href } as Record<string, string>,
    classList: {
      add: (n: string) => {
        names.add(n);
      },
      remove: (n: string) => {
        names.delete(n);
      },
      toggle: (n: string, force?: boolean) => {
        if (force === undefined) {
          if (names.has(n)) {
            names.delete(n);
          } else {
            names.add(n);
          }
          return;
        }
        if (force) {
          names.add(n);
        } else {
          names.delete(n);
        }
      },
      contains: (n: string) => names.has(n),
      get value() {
        return [...names].join(" ");
      },
    },
    getAttribute(name: string) {
      return this.attrs[name] ?? null;
    },
  };
  return el as unknown as HTMLAnchorElement;
}

test("tagUnresolvedAnchors dims vault misses and clears externals", () => {
  const missing = anchor("Missing");
  const wiki = anchor("Gone", "internal-link");
  const ok = anchor("Here");
  const external = anchor("https://example.com", "is-unresolved");
  const root = {
    querySelectorAll: () => [missing, wiki, ok, external],
  } as unknown as ParentNode;

  tagUnresolvedAnchors(root, new Set(["missing", "gone"]));

  assert.ok(missing.classList.contains("is-unresolved"));
  assert.ok(wiki.classList.contains("is-unresolved"));
  assert.ok(!ok.classList.contains("is-unresolved"));
  assert.ok(!external.classList.contains("is-unresolved"));
});

test("a wikilink with a colon or a literal percent sequence uses the vault name", () => {
  const colon = anchor("Meeting: notes", "internal-link");
  const encoded = anchor("A%2B", "internal-link");
  const space = anchor("Note%20one", "internal-link");
  const markdown = anchor("Note%20one");
  const scheme = anchor("Meeting: notes");
  const root = {
    querySelectorAll: () => [colon, encoded, space, markdown, scheme],
  } as unknown as ParentNode;

  tagUnresolvedAnchors(root, new Set(["meeting: notes", "a%2b", "note%20one"]));

  assert.ok(colon.classList.contains("is-unresolved"));
  assert.ok(encoded.classList.contains("is-unresolved"));
  // The wikilink is unresolved for Note%20one.md, not Note one.md.
  assert.ok(space.classList.contains("is-unresolved"));
  // Markdown destinations still decode, so Note%20one is not in the set
  // (that set is the literal wiki key). Known-notes styling is separate.
  assert.ok(!markdown.classList.contains("is-unresolved"));
  // A Markdown / autolink destination that looks like a scheme stays external.
  assert.ok(!scheme.classList.contains("is-unresolved"));
});
