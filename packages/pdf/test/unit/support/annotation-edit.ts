import { annotationEntries } from "../../../src/shared/annotation-merge";
import { serializeAnnotations } from "../../../src/shared/annotation-store";
import { bundle, refOn } from "./bundle";

export function markText(name: string): string {
  return serializeAnnotations(
    bundle([{ ref: refOn(40), nm: name, contents: name }]),
  )!;
}
export function editFields(text: string | null, deleted?: string) {
  return {
    save: 1,
    text,
    upsert: [...annotationEntries(text ?? undefined)!.keys()],
    remove: [...annotationEntries(deleted)!.keys()],
  };
}
