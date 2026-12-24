import { MAX_RENAMED } from "./protocol";

/**
 * The notes renamed in the drawn vault, so their dots keep their places. Every
 * drawing lists them, as a hidden page hears none, and they are numbered for
 * the whole session so that a page applies each one once.
 */
export class RenameLog {
  /** Old path and new path, in turn. */
  private pairs: string[] = [];
  private count = 0;

  add(from: string, to: string): void {
    if (from.length <= 1024 && to.length <= 1024) {
      this.pairs = [...this.pairs, from, to].slice(-MAX_RENAMED);
      this.count += 1;
    }
  }

  /** For another vault or a new page. The numbering goes on. */
  forget(): void {
    this.pairs = [];
  }

  /** What a drawing made from the notes as they are now sends. */
  listed(): { renamed: string[]; renamedThrough: number } {
    return { renamed: [...this.pairs], renamedThrough: this.count };
  }
}
