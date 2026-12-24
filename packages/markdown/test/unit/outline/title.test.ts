import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../../src/markdown/metadata";
import { outlineOf } from "../../../src/plugins/outline/headings";

const title = (written: string) =>
  outlineOf(metadata(`## ${written}\r\n`).headings)[0]!.title;

test("an outline row reads a heading as Obsidian renders it", () => {
  assert.equal(title("==Marked== item"), "Marked item");
  assert.equal(title("Cost %%draft%% x"), "Cost x");
  assert.equal(title("Battery at 100%% capacity"), "Battery at 100%% capacity");
  assert.equal(title("pass rate 100%%"), "pass rate 100%%");
  assert.equal(title("&amp; &copy; &#20013; &#x6587;"), "& © 中 文");
  assert.equal(title("Claim[^1] and^[aside] 中文"), "Claim and 中文");
  assert.equal(title("![[img.png]] pic ![[photo.JPG|200]]"), "pic");
  assert.equal(title("![[Other note]] here"), "Other note here");
  assert.equal(title("**==bold mark==** [[A|B]]"), "bold mark B");
});

test("code, math, addresses and escapes keep those characters", () => {
  assert.equal(title("`==a== %%b%% &amp; [^1]`"), "==a== %%b%% &amp; [^1]");
  assert.equal(title("``a ` b`` and `x`"), "a ` b and x");
  assert.equal(title("$a == b$ holds"), "$a == b$ holds");
  assert.equal(
    title("see http://x.io/?q==&amp;=1"),
    "see http://x.io/?q==&amp;=1",
  );
  assert.equal(title("\\==not== marked"), "==not== marked");
  assert.equal(title("a == b"), "a == b");
  assert.equal(title("&lt;b&gt; tag"), "<b> tag");
  assert.equal(title("&unknown; stays"), "&unknown; stays");
});

test("links still match the label, and a heading of markers alone keeps it", () => {
  const [heading] = metadata("# ==Marked== item\n").headings;
  assert.equal(heading!.heading, "==Marked== item");
  assert.equal(title("%%note%%"), "%%note%%");
});

test("an address does not take the markup around it", () => {
  const address = "https://example.com";
  for (const written of [
    `<${address}>`,
    `**${address}**`,
    `==${address}==`,
    `~~${address}~~`,
  ]) {
    assert.equal(title(written), address, written);
  }
  for (const written of [
    `*see ${address}*`,
    `_see ${address}_`,
    `__see ${address}__`,
    `[[Page|see ${address}]]`,
    `[see ${address}](u)`,
  ]) {
    assert.equal(title(written), `see ${address}`, written);
  }
  assert.equal(title(`[[${address}|alias]]`), "alias");
  assert.equal(title(`**see ${address}**.`), `see ${address}.`);
  assert.equal(title("<https://a.io/==x==>"), "https://a.io/==x==");
  assert.equal(title("https://a.io/x_y_"), "https://a.io/x_y_");
});

test("an inline footnote goes whole, with the brackets and links in it", () => {
  assert.equal(title("x ^[see [1]] y"), "x y");
  assert.equal(title("see [[Note]]^[from [[Other]]] end"), "see Note end");
  assert.equal(
    title("Ref[1][^note] and ^[inline [link](u)] end"),
    "Ref[1] and end",
  );
});
