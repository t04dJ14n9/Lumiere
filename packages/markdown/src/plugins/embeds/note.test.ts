import test from "node:test";
import assert from "node:assert/strict";
import {
  embeddedNote,
  MAX_NOTE_EMBEDS,
  MissingSection,
  RefusedEmbed,
} from "./note";
test("note transclusion retains full-document line offsets and detects cycles and missing sections", () => {
  const text = "# First\n\nbody\n\n# Second\n- [ ] task\n";
  const section = embeddedNote(text, "file:///vault/A.md", "A#Second", []);
  assert.equal(section.sourceLine, 4);
  assert.equal(section.text, "# Second\n- [ ] task\n");
  assert.throws(
    () =>
      embeddedNote(text, "file:///vault/A.md", "A#Second", section.ancestry),
    (error) => error instanceof RefusedEmbed && error.reason === "circular",
  );
  assert.throws(
    () => embeddedNote(text, "file:///vault/A.md", "A#missing", []),
    MissingSection,
  );
  assert.throws(
    () =>
      embeddedNote(text, "file:///vault/A.md", "A", Array(12).fill("other")),
    (error) => error instanceof RefusedEmbed && error.reason === "too deep",
  );
});

test("one render may show only MAX_NOTE_EMBEDS note embeds, nested ones counted", () => {
  const text = "# A\n\nbody\n";
  // A note embeds two notes, each of which embeds two more, to the depth limit.
  let shown = 0;
  let refused = 0;
  const render = (level: number, ancestry: readonly string[]): void => {
    for (let child = 0; child < 2; child++) {
      try {
        const embed = embeddedNote(
          text,
          `file:///vault/n${level}.md`,
          "n",
          ancestry,
        );
        shown += 1;
        render(level + 1, embed.ancestry);
      } catch (error) {
        assert.ok(error instanceof RefusedEmbed);
        refused += 1;
      }
    }
  };
  const root: readonly string[] = [];
  render(0, root);
  assert.equal(shown, MAX_NOTE_EMBEDS);
  assert.ok(refused > 0);
  assert.throws(
    () => embeddedNote(text, "file:///vault/x.md", "x", root),
    (error) => error instanceof RefusedEmbed && error.reason === "too many",
  );
});

test("a render's embeds share one budget, a new render starts a new one, and release gives a slot back", () => {
  const text = "# A\n\nbody\n";
  const first: readonly string[] = [];
  const held = Array.from({ length: MAX_NOTE_EMBEDS }, (_, index) =>
    embeddedNote(text, `file:///vault/n${index}.md`, "n", first),
  );
  assert.throws(
    () => embeddedNote(text, "file:///vault/more.md", "n", first),
    (error) => error instanceof RefusedEmbed && error.reason === "too many",
  );
  // Another pass has its own ancestry and so its own budget.
  assert.doesNotThrow(() => embeddedNote(text, "file:///vault/a.md", "n", []));
  held[0]!.release();
  held[0]!.release();
  assert.doesNotThrow(() =>
    embeddedNote(text, "file:///vault/again.md", "n", first),
  );
  assert.throws(
    () => embeddedNote(text, "file:///vault/more.md", "n", first),
    RefusedEmbed,
  );
});

test("an embed that is refused or has no such section holds no slot", () => {
  const text = "# A\n\nbody\n";
  const ancestry: readonly string[] = [];
  for (let index = 0; index < MAX_NOTE_EMBEDS * 2; index++) {
    assert.throws(
      () => embeddedNote(text, "file:///vault/a.md", "a#missing", ancestry),
      MissingSection,
    );
  }
  assert.doesNotThrow(() =>
    embeddedNote(text, "file:///vault/a.md", "a", ancestry),
  );
});
