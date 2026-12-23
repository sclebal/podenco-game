import { STEP } from './dog';
import type { Hunt } from './hunt';
import { headingTo, wrapAngle } from './steer';

/**
 * `lead`: radians the player aims ahead of (+) or behind (-) the rabbit.
 * It is only a guide: with automatic dogs it tells following from cutting the corner in just 2 out of 3
 * swerves. That is why the intention is asked in test mode.
 */
export interface DodgeRecord { t: number; mine: boolean; lead: number | null; distance: number; good: boolean | null }

interface Open { record: DodgeRecord; lead: number; samples: number}

/**
 * Watches the game without touching it: what the player did after each swerve,
 * whether it worked, their jumps and everyone's trajectories.
 */
export class Tracker {
  readonly dodges: DodgeRecord[] = [];
  readonly jumps: { t: number; caughtInAir: boolean }[] = [];
  readonly path: number[][] = []; // [t, rabbit x, z, player x, z, rival x, z]
  private open: Open[] = [];
  private seenDodges = 0;
  private seenScore = 0;
  private seenJumps = 0;
  private tick = 0;

  step(h: Hunt) {
    const me = h.dogs[0], r = h.rabbit;
    if (this.tick++ % 6 === 0) this.path.push([h.time, r.x, r.z, ...h.dogs.flatMap((d) => [d.x, d.z])].map((v) => Math.round(v * 10) / 10));

    if (me.jumps > this.seenJumps) { this.seenJumps = me.jumps; this.jumps.push({ t: round(h.time), caughtInAir: false }); }
    if (r.dodges > this.seenDodges) {
      this.seenDodges = r.dodges;
      if (me.airborne && this.jumps.length) this.jumps[this.jumps.length - 1].caughtInAir = true;
      const record: DodgeRecord = { t: round(h.time), mine: h.score.dodges > this.seenScore, lead: null, distance: round(h.distance), good: null };
      this.dodges.push(record);
      this.open.push({ record, lead: 0, samples: 0 });
    }
    this.seenScore = h.score.dodges;

    for (const o of this.open) {
      const age = h.time - o.record.t;
      if (age > 0.5) sample(o, h);
      if (o.samples >= 12) o.record.lead = round(o.lead / o.samples);
      if (age >= 3) o.record.good = h.distance < o.record.distance;
    }
    this.open = this.open.filter((o) => h.time - o.record.t < 3 + STEP);
    if (h.outcome) {
      const mine = h.outcome.kind === 'catch' && h.outcome.dog === 0;
      for (const o of this.open) if (mine) o.record.good = true;
      this.open = [];
    }
  }
}

/**
 * Measures how far ahead of the rabbit the player aims, in the direction it is running.
 * Going straight at it or falling short is following; aiming ahead is cutting the corner.
 */
function sample(o: Open, h: Hunt) {
  const me = h.dogs[0], r = h.rabbit;
  if (me.speed < 3) return;
  const line = headingTo(me.x, me.z, r.x, r.z);
  const crossing = Math.sin(r.heading - line);
  if (Math.abs(crossing) < 0.35) return; // it flees in a straight line: both are the same path
  o.lead += wrapAngle(me.heading - line) * Math.sign(crossing);
  o.samples++;
}

const round = (v: number) => Math.round(v * 100) / 100;
