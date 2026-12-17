/**
 * Seeded positions with a grid index, so a crowding check looks at the nearby
 * cells only and seeding stays linear in the number of notes.
 */
export interface GridPoint {
  x: number;
  y: number;
}

export class SeedGrid extends Map<string, GridPoint> {
  readonly #cells = new Map<string, GridPoint[]>();

  constructor(private readonly cellSize: number) {
    super();
  }

  override set(id: string, point: GridPoint): this {
    const old = this.get(id);
    if (old) {
      const bucket = this.#cells.get(this.#key(old));
      bucket?.splice(bucket.indexOf(old), 1);
    }
    super.set(id, point);
    const key = this.#key(point);
    const bucket = this.#cells.get(key);
    if (bucket) {
      bucket.push(point);
    } else {
      this.#cells.set(key, [point]);
    }
    return this;
  }

  /** Whether some position lies closer than `gap` (at most the cell size). */
  crowded(point: GridPoint, gap: number): boolean {
    const cx = Math.floor(point.x / this.cellSize);
    const cy = Math.floor(point.y / this.cellSize);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        if (this.#near(`${cx + dx},${cy + dy}`, point, gap)) {
          return true;
        }
      }
    }
    return false;
  }

  #near(key: string, point: GridPoint, gap: number): boolean {
    for (const other of this.#cells.get(key) ?? []) {
      if (Math.hypot(other.x - point.x, other.y - point.y) < gap) {
        return true;
      }
    }
    return false;
  }

  #key(point: GridPoint): string {
    return `${Math.floor(point.x / this.cellSize)},${Math.floor(point.y / this.cellSize)}`;
  }
}
