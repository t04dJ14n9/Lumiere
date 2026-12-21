import test from "node:test";
import assert from "node:assert/strict";
import {
  creationLocation,
  fileAtLinkLocation,
  followsNewNoteFolder,
  linkCandidatePaths,
  linkLocation,
  linkPlaces,
} from "../../../src/shared/link-location";

test("./ and ../ are only ever the source note's folder", () => {
  for (const link of ["./Sib.md", "../b/O.md", "./", "..", "."]) {
    assert.deepEqual(linkLocation(link), {
      relative: link,
      folders: ["source"],
    });
    assert.deepEqual(creationLocation(link), {
      relative: link,
      folder: "source",
    });
  }
});

test("a leading slash is the vault root, without the slash", () => {
  assert.deepEqual(linkLocation("/wiki/Note.md"), {
    relative: "wiki/Note.md",
    folders: ["vault"],
  });
  assert.deepEqual(creationLocation("/wiki/Note.md"), {
    relative: "wiki/Note.md",
    folder: "vault",
  });
});

test("a foldered path tries the vault root, then the source folder, on a lookup", () => {
  assert.deepEqual(linkLocation("sub/N.md"), {
    relative: "sub/N.md",
    folders: ["vault", "source"],
  });
});

test("a foldered path is only made at the vault root", () => {
  assert.deepEqual(creationLocation("wiki/area/Note"), {
    relative: "wiki/area/Note",
    folder: "vault",
  });
});

test("a bare name is the source note's neighbour, then the vault root's file", () => {
  assert.deepEqual(linkLocation("Note.md").folders, ["source", "vault"]);
  assert.deepEqual(linkLocation(".hidden.md").folders, ["source", "vault"]);
});

test("a bare name is made at the vault root", () => {
  assert.deepEqual(creationLocation("Note.md"), {
    relative: "Note.md",
    folder: "vault",
  });
});

test("a dot in a name does not make a path relative", () => {
  assert.deepEqual(linkLocation(".hidden/Note.md").folders, [
    "vault",
    "source",
  ]);
  assert.deepEqual(linkLocation("..notes").folders, ["source", "vault"]);
  assert.equal(creationLocation("..notes").folder, "vault");
  assert.equal(creationLocation(".hidden/Note.md").folder, "vault");
});

test("only a bare file name follows the new-note folder", () => {
  assert.equal(followsNewNoteFolder("Note"), true);
  assert.equal(followsNewNoteFolder("a/Note"), false);
  assert.equal(followsNewNoteFolder("./Note"), false);
  assert.equal(followsNewNoteFolder("/Note"), false);
});

test("the places a link may name come in the order a click tries them, each once", () => {
  assert.deepEqual(linkPlaces("p.pdf", "notes/A.md"), ["notes/p.pdf", "p.pdf"]);
  assert.deepEqual(linkPlaces("sub/p.pdf", "notes/A.md"), [
    "sub/p.pdf",
    "notes/sub/p.pdf",
  ]);
  assert.deepEqual(linkPlaces("/p.pdf", "notes/A.md"), ["p.pdf"]);
  assert.deepEqual(linkPlaces("../p.pdf", "notes/deep/A.md"), ["notes/p.pdf"]);
  // A note at the vault root: its folder is the vault, one place.
  assert.deepEqual(linkPlaces("p.pdf", "A.md"), ["p.pdf"]);
  // A folder as the source, as the Quick Switcher names the vault.
  assert.deepEqual(linkPlaces("p.pdf", "notes/"), ["notes/p.pdf", "p.pdf"]);
  assert.deepEqual(linkPlaces("", "notes/A.md"), []);
});

test("a place outside the vault stays in its position, and the candidates leave it out", () => {
  // From `wiki/areas` the source-relative join stays inside; the vault join does not.
  assert.deepEqual(linkPlaces("sub/../../x.md", "wiki/areas/A.md"), [
    undefined,
    "wiki/x.md",
  ]);
  assert.deepEqual(linkCandidatePaths("sub/../../x.md", "wiki/areas/A.md"), [
    "wiki/x.md",
  ]);
  // A source above the vault names nothing beside it.
  assert.deepEqual(linkPlaces("x.md", "../A.md"), [undefined, "x.md"]);
  assert.deepEqual(linkPlaces("./x.md", "../A.md"), [undefined]);
  assert.deepEqual(linkPlaces("/../x.md", "A.md"), [undefined]);
});

test("a ./ or ../ link drops a .. above the vault root, as in Obsidian 1.15.1", () => {
  // Measured: from a root note, getFirstLinkpathDest("../x.md") is `x.md` and
  // openLinkText("../x.md") opens it, so a click must not refuse it.
  assert.deepEqual(linkPlaces("../x.md", "A.md"), ["x.md"]);
  assert.deepEqual(linkPlaces("../../x.md", "A.md"), ["x.md"]);
  assert.deepEqual(linkPlaces("../../x.md", "notes/A.md"), ["x.md"]);
  assert.deepEqual(linkPlaces("../../../x.md", "a/b/A.md"), ["x.md"]);
  assert.deepEqual(linkPlaces("../x.md", "notes/A.md"), ["x.md"]);
  assert.deepEqual(linkCandidatePaths("../x.md", "A.md"), ["x.md"]);
  // A link below the root, or a path that only passes through `..`, is as before.
  assert.deepEqual(linkPlaces("../x.md", "a/b/A.md"), ["a/x.md"]);
  assert.deepEqual(linkPlaces("sub/../../x.md", "A.md"), [undefined]);
});

test("the file a click opens is the first place in order that holds it", () => {
  const paths = new Set([
    "a.pdf",
    "notes/a.pdf",
    "papers/b.pdf",
    "notes/c.pdf",
  ]);
  const files = {
    file: (path: string) => (paths.has(path) ? path : undefined),
  };
  const open = (link: string, source = "notes/n.md") =>
    fileAtLinkLocation(files, link, source);
  // A bare name is the note's neighbour before the vault root's file.
  assert.equal(open("a.pdf"), "notes/a.pdf");
  assert.equal(open("a.pdf", "other/n.md"), "a.pdf");
  assert.equal(open("a.pdf", "n.md"), "a.pdf");
  assert.equal(open("./a.pdf"), "notes/a.pdf");
  assert.equal(open("../a.pdf"), "a.pdf");
  assert.equal(open("/a.pdf"), "a.pdf");
  assert.equal(open("/notes/a.pdf", "other/n.md"), "notes/a.pdf");
  // A foldered path is tried from the vault root, then from the note's folder.
  assert.equal(open("papers/b.pdf"), "papers/b.pdf");
  assert.equal(open("notes/a.pdf", "n.md"), "notes/a.pdf");
  assert.equal(open("notes/a.pdf"), "notes/a.pdf");
  // Nothing else is searched.
  assert.equal(open("b.pdf"), undefined);
  assert.equal(open("./c.pdf", "other/n.md"), undefined);
  // A `./` or `../` link drops a `..` above the vault root, as Obsidian does.
  assert.equal(open("../../a.pdf"), "a.pdf");
  assert.equal(open("../../../a.pdf"), "a.pdf");
  // Any other path that leaves the vault names nothing.
  assert.equal(open("sub/../../../a.pdf"), undefined);
  assert.equal(open("/../a.pdf"), undefined);
  assert.equal(open(""), undefined);
});

test("clicks try the indexed suffix after direct paths and preserve escape refusals", () => {
  assert.deepEqual(
    linkPlaces("assets/image.png", "new/A.md", "old/assets/image.png"),
    ["assets/image.png", "new/assets/image.png", "old/assets/image.png"],
  );
  assert.deepEqual(linkPlaces("sub/../../x.md", "new/A.md", "x.md"), [
    undefined,
    "x.md",
  ]);
});
