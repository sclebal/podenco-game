import type { Hunt } from './sim/hunt';
import { searching } from './sim/search';

const LOST = 5; // s without stepping on a new track until the music cools down: getting past a break usually takes less
const COOL = 0.35;

/**
 * On trial (`?music=adaptive`): how warm the trail has become, from 0 to 1, for the music. It counts what has been covered,
 * never how close the rabbit is: that way it accompanies without telling you where to go. Neither a break nor the old trail raises it.
 */
export class Warmth {
  private best = 0;
  reset() { this.best = 0; }

  update(h: Hunt) {
    if (!searching(h)) return this.best;
    const s = h.search!, at = s.at[0], here = s.stretches[at.stretch];
    let total = 0, done = at.i;
    for (const t of s.stretches) if (t.trail === here.trail) { total += t.prints.length; if (t.order < here.order) done += t.prints.length; }
    this.best = Math.max(this.best, Math.min(1, done / Math.max(1, total - 1)));
    // At the bramble there are no new tracks to step on, and that does not mean it has been lost.
    const arrived = here.last && at.i > here.prints.length - 8;
    return !arrived && !s.inside[0] && h.time - at.t > LOST ? Math.max(0, this.best - COOL) : this.best;
  }
}
