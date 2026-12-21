import { editFields } from "./support/annotation-edit";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  annotationEntries,
  applyAnnotationOps,
  sameAnnotations,
} from "../../src/shared/annotation-merge";
import {
  parseAnnotations,
  serializeAnnotations,
} from "../../src/shared/annotation-store";
import { bundle, refOn } from "./support/bundle";

type Row = Parameters<typeof bundle>[0][number];

/** A file of these annotations, as a viewer's save sends it. */
const file = (...rows: Row[]): string | undefined =>
  serializeAnnotations(bundle(rows));

/** The `/NM`s a file holds, with each one's contents. */
async function names(text: string | undefined): Promise<string[]> {
  if (text === undefined) {
    return [];
  }
  const stored = (await parseAnnotations(text))!;
  return stored.bundle.items.map(
    (item) =>
      `${String((item.data as { nm?: string }).nm)}=${String((item.data as { contents?: string }).contents ?? "")}`,
  );
}

// Each pane's engine numbers new annotations itself: both call theirs 40.
const A = { ref: refOn(40), nm: "uuid-a", contents: "A" };
const B = { ref: refOn(40), nm: "uuid-b", contents: "B" };

function edits(
  disk: string | undefined,
  text: string | undefined,
  deleted?: string,
) {
  return applyAnnotationOps(disk, editFields(text ?? null, deleted));
}

test("changing a named mark replaces it even when a peer changed its contents", async () => {
  assert.deepEqual(
    await names(edits(file(A), file({ ...A, contents: "A3" }))),
    ["uuid-a=A3"],
  );
});

test("a popup follows its annotation when that annotation's ref changes", async () => {
  const popup = {
    ref: refOn(41),
    subtype: "popup",
    nm: "uuid-b-popup",
    parent: refOn(40),
  };
  const merged = edits(file(A), file(B, popup));
  const stored = (await parseAnnotations(merged!))!;
  const byName = new Map(
    stored.bundle.items.map((item) => [
      (item.data as { nm?: string }).nm,
      item.data as unknown as { ref: unknown; parent?: unknown },
    ]),
  );
  assert.deepEqual(
    byName.get("uuid-b-popup")?.parent,
    byName.get("uuid-b")?.ref,
  );
  assert.notDeepEqual(byName.get("uuid-b")?.ref, byName.get("uuid-a")?.ref);
});

test("drawings go with the stamps that name them", async () => {
  const drawing = new Uint8Array([1, 2, 3]);
  const stamp = { ref: refOn(40), nm: "uuid-s", subtype: "stamp", drawing };
  const merged = edits(file(A), file(stamp));
  const stored = (await parseAnnotations(merged!))!;
  assert.deepEqual(Object.values(stored.bundle.resources), [drawing]);
  const dropped = edits(merged, undefined, file(stamp));
  const after = (await parseAnnotations(dropped!))!;
  assert.deepEqual(after.bundle.resources, {});
});

test("operations refuse a file they cannot read", () => {
  assert.throws(() => edits("not json", file(B)));
  assert.throws(() =>
    edits(
      JSON.stringify({ version: 2, bundle: JSON.parse(file(A)!) }),
      file(B),
    ),
  );
  assert.throws(() => edits('{"version":1,"annotations":[]}', file(B)));
  assert.throws(() =>
    applyAnnotationOps(file(A), { text: "bad", upsert: [], remove: [] }),
  );
});

test("the annotations of a file are listed by identity, not by ref", () => {
  const one = annotationEntries(file(A));
  const other = annotationEntries(file({ ...A, ref: refOn(77) }));
  assert.deepEqual([...one!.keys()], [...other!.keys()]);
  assert.equal(
    one!.get('nm {"kind":"objectNumber","objectNumber":5} uuid-a')?.content,
    other!.get('nm {"kind":"objectNumber","objectNumber":5} uuid-a')?.content,
  );
  assert.deepEqual(
    other!.get('nm {"kind":"objectNumber","objectNumber":5} uuid-a')?.ref,
    refOn(77),
  );
  assert.equal(annotationEntries("not json"), undefined);
  assert.equal(annotationEntries(undefined)?.size, 0);
});

test("a merge that keeps the file's annotations as they are holds the same ones, written anew", () => {
  const disk = edits(file(A), file(B));
  const again = edits(disk, file(A));
  assert.equal(sameAnnotations(again, disk), true);
  assert.equal(sameAnnotations(disk, file(A)), false);
  assert.equal(
    sameAnnotations(file({ ...A, contents: "changed" }), file(A)),
    false,
  );
  assert.equal(sameAnnotations(undefined, undefined), true);
  assert.equal(sameAnnotations("not a file", "not a file either"), false);
});
