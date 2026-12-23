/** Three steps of detail: pixels per point and how far the vegetation reaches. */
export const LEVELS = [{ ratio: 1.5, reach: 0.85 }, { ratio: 1.2, reach: 0.65 }, { ratio: 1, reach: 0.5 }];
const LOW = 40, PATIENCE = 3; // fps, and consecutive seconds below it before stepping down

/** Lowers the detail if the phone cannot keep up. It never goes back up in the same visit: the back and forth would show more. */
export class Quality {
  level = 0;
  private bad = 0;

  constructor(readonly fixed: number | null = null) { if (fixed !== null) this.level = Math.min(LEVELS.length - 1, Math.max(0, fixed)); }

  get now() { return LEVELS[this.level]; }

  /** Called once per second of play. Returns whether it has changed. */
  second(fps: number) {
    this.bad = fps < LOW ? this.bad + 1 : 0;
    if (this.fixed !== null || this.bad < PATIENCE || this.level >= LEVELS.length - 1) return false;
    this.level++;
    this.bad = 0;
    return true;
  }
}
