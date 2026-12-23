/** Learning by playing: each control is taught when it is needed and goes away as soon as it is used. */
export type Lesson = 'run' | 'turn' | 'sprint' | 'jump';
export interface Doing { running: boolean; turning: boolean; sprinting: boolean; jumped: boolean; canJump: boolean; searching: boolean; turns: boolean }

const ENOUGH: Record<Lesson, number> = { run: 0.8, turn: 0.35, sprint: 0.6, jump: 0 }; // s of doing it before it counts as learnt
const PATIENCE = 14; // s of showing it without it being used; it comes back in the next game
const CALM = 4; // s of running before sprinting is mentioned

export class Lessons {
  current: Lesson | null = null;
  private practice: Record<Lesson, number> = { run: 0, turn: 0, sprint: 0, jump: 0 };
  private skipped = new Set<Lesson>();
  private shown = 0;
  private missed = 0; // times jumping was taught and ignored
  private since = 0; // s since the last lesson

  constructor(readonly learned: Set<Lesson>) {}

  /** New game: whatever was not learnt is taught again. */
  restart() { this.skipped.clear(); this.current = null; this.shown = this.since = this.missed = 0; }

  /** Returns what has just been learnt at this moment. */
  update(d: Doing, dt: number): Lesson[] {
    const doing: Record<Lesson, boolean> = { run: d.running, turn: d.turning, sprint: d.sprinting, jump: d.jumped };
    const news = (Object.keys(doing) as Lesson[]).filter((l) => !this.learned.has(l) && doing[l] && (this.practice[l] += dt) >= ENOUGH[l]);
    for (const l of news) this.learned.add(l);
    this.since += dt;
    if (this.current) {
      this.shown += dt;
      const late = this.current === 'jump' && !d.canJump && this.shown > 3;
      const missed = (this.shown > PATIENCE && this.current !== 'run') || (late && ++this.missed >= 2); // no nagging at every log
      if (missed) this.skipped.add(this.current);
      if (missed || late || this.learned.has(this.current)) { this.current = null; this.since = 0; }
    }
    const open = (l: Lesson) => !this.learned.has(l) && !this.skipped.has(l);
    // With the rabbit in sight there are no lessons: only a reminder of how to run.
    const next: Lesson | null = open('run') ? 'run' : !d.searching ? null : open('jump') && d.canJump ? 'jump' : d.turns && open('turn') ? 'turn' : open('sprint') && this.since > CALM ? 'sprint' : null;
    if (next !== this.current && (!this.current || next === 'jump' || !next) && (next === null || next === 'run' || next === 'jump' || this.since > 0.6)) { this.current = next; this.shown = 0; }
    return news;
  }
}
