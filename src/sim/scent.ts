import type { Config } from '../config';
import type { DogState } from './dog';
import { createRng } from './rng';
import { OLD, reachOf, type Print, type Search, type Stretch } from './search';
import { headingTo } from './steer';

/**
 * What the nose perceives: which way (heading in the world), how strongly and how clearly the
 * side is known, both from 0 to 1.
 */
export interface Scent { heading: number; strength: number; aim: number }

const AHEAD = 4; // how many tracks ahead it points to: about 5 m
const HINT = 0.35, HINT_GROW = 0.05; // minimum clue when it has been lost for a while, and how much it grows per second

function nearest(prints: Print[], d: DogState, from = 0) {
  let best = from, dist = Infinity;
  for (let i = from; i < prints.length; i++) {
    const far = Math.hypot(prints[i].x - d.x, prints[i].z - d.z);
    if (far < dist) { dist = far; best = i; }
  }
  return best;
}

/**
 * The scent that reaches a dog while searching. It decides nothing in the game: it only reads. It writes
 * to `out` so as not to create objects every frame.
 */
export function smell(s: Search, dog: number, d: DogState, time: number, cfg: Config, out: Scent): Scent {
  out.strength = 0; out.aim = 1;
  if (s.found >= 0 || s.inside[dog]) return out;
  const c = cfg.search, at = s.at[dog], lost = Math.max(0, time - at.t - c.helpAfter);
  const den = s.sites[s.rabbitSite], under = s.under[dog], here = s.stretches[at.stretch];
  // With the fringe you only notice how strong it smells; the side appears gradually if you have been lost for a while.
  if (c.guide === 'fringe' && !s.mark) out.aim = Math.min(1, lost / 4);
  let to: { x: number; z: number }, dist: number, level = 1, hint = Math.min(HINT, lost * HINT_GROW);

  if (s.mark) {
    // The packmate has already announced the bramble and its signal is in sight: no need to pull another way.
    to = den; dist = Math.hypot(den.x - d.x, den.z - d.z) - den.r; hint = HINT;
  } else {
    const found = !here.last && s.known[dog][at.stretch + 1], path = found ? s.stretches[at.stretch + 1] : here;
    const end = path.prints.length - 1, i = nearest(path.prints, d, found ? 0 : at.i);
    let next = path.prints[Math.min(end, i + AHEAD)], close = path.prints[i], stale = false;
    // At the end of the stretch the scent comes from the next one, from its nearest track.
    if (!path.last && !found && (at.i >= end || (i >= end - 1 && under !== at.stretch))) {
      const { prints } = s.stretches[at.stretch + 1];
      next = close = prints[nearest(prints, d)];
      if (under >= 0 && s.stretches[under].trail === OLD && !lost) {
        // On the old trail it smells of old trail, and it fades. If you insist, the help takes you back to the good one.
        const old = s.stretches[under].prints, k = nearest(old, d);
        close = old[k]; next = old[Math.min(old.length - 1, k + AHEAD)]; stale = true;
      }
    }
    // Where the trail ends, the signal over the bramble is already visible.
    to = path.last && i + AHEAD > end ? den : next;
    dist = Math.hypot(close.x - d.x, close.z - d.z);
    level = stale ? close.fresh : 0.75 + 0.25 * close.fresh;
  }
  out.heading = headingTo(d.x, d.z, to.x, to.z);
  // Facing the scent it is noticed a little more than facing away.
  const facing = 0.8 + 0.2 * Math.cos(out.heading - d.heading);
  const near = Math.max(0, Math.min(1, 1 - (dist - reachOf(s, dog, time, cfg)) / c.scent));
  out.strength = Math.max(hint, near * level * facing);
  return out;
}

export interface Mote { x: number; z: number; near: number } // near: 1 on the trail, 0 at the edge

const FRINGE_PRINTS = 14, PER_PRINT = 28; // only the beginning of the stretch: that is what is being looked for

/** The fringe: loose scent around a stretch, sparse at the edge and thick next to the tracks. */
export function fringeOf(p: Stretch, seed: number, radius: number): Mote[] {
  const rng = createRng(seed * 31 + p.trail * 7 + p.order + 1), start = p.prints.slice(0, FRINGE_PRINTS);
  return start.flatMap((q) => Array.from({ length: PER_PRINT }, () => {
    const a = rng() * Math.PI * 2, r = rng() ** 0.75 * radius, x = q.x + Math.cos(a) * r, z = q.z + Math.sin(a) * r;
    return { x, z, near: 1 - Math.min(...start.map((o) => Math.hypot(o.x - x, o.z - z))) / radius };
  }));
}

/** Stretches whose fringe is noticeable: where the tracks run out, the continuation and the old trail that starts there. */
export function fringed(s: Search, dog: number, k: number) {
  const at = s.at[dog], here = s.stretches[at.stretch], p = s.stretches[k];
  if (s.known[dog][k] || here.last || at.i < here.prints.length - 4) return false;
  return p.trail === OLD ? p.order === 0 : k === at.stretch + 1;
}
