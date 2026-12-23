import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { createHunt, type Hunt } from '../src/sim/hunt';
import { fringed, fringeOf, smell } from '../src/sim/scent';
import { OLD, type Print } from '../src/sim/search';
import { headingTo, wrapAngle } from '../src/sim/steer';
import { World } from '../src/sim/world';
import { playSearch } from './searchSim';

const world = new World(1), c = config.search;
const start = (seed = 3) => createHunt(world, seed, config, 0, true);
const nose = (h: Hunt) => smell(h.search!, 0, h.dogs[0], h.time, config, { heading: 0, strength: 0, aim: 1 });
/** Puts the player at a point, always facing the scent so as to compare distances only. */
const sniff = (h: Hunt, x: number, z: number) => { const d = h.dogs[0]; d.x = x; d.z = z; d.heading = nose(h).heading; return nose(h); };
const off = (h: Hunt, heading: number, p: { x: number; z: number }) => Math.abs(wrapAngle(heading - headingTo(h.dogs[0].x, h.dogs[0].z, p.x, p.z)));
const nearestTo = (prints: Print[], p: { x: number; z: number }) => Math.min(...prints.map((q) => Math.hypot(q.x - p.x, q.z - p.z)));
/** The player has the first break ahead. */
function atCut(seed = 3) {
  const h = start(seed), s = h.search!, end = s.stretches[0].prints[s.stretches[0].prints.length - 1];
  s.at[0].i = s.stretches[0].prints.length - 1;
  return { h, s, end, next: s.stretches[1].prints };
}

describe('scent', () => {
  it('is strong on the trail and points to the tracks ahead, also when running alongside', () => {
    const h = start(), s = h.search!, prints = s.stretches[0].prints;
    s.at[0].i = 2; s.under[0] = 0;
    expect(sniff(h, prints[2].x, prints[2].z).strength).toBeGreaterThan(0.7);
    expect(off(h, nose(h).heading, prints[6])).toBeLessThan(0.01);
    const p = prints[5], side = sniff(h, p.x - Math.cos(p.heading) * 3.5, p.z + Math.sin(p.heading) * 3.5);
    expect(Math.abs(wrapAngle(side.heading - p.heading))).toBeLessThan(Math.PI / 2);
  });
  it('at a break it points to the next stretch and grows as you approach', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { h, end, next } = atCut(seed);
      // Towards the nearest track, which is not always the first: the stretch may come back and pass closer.
      const to = next.reduce((a, b) => (Math.hypot(b.x - end.x, b.z - end.z) < Math.hypot(a.x - end.x, a.z - end.z) ? b : a));
      const first = sniff(h, end.x, end.z).strength;
      let before = 0;
      for (const k of [0, 0.2, 0.4, 0.6]) {
        const { heading, strength } = sniff(h, end.x + (to.x - end.x) * k, end.z + (to.z - end.z) * k);
        expect(strength).toBeGreaterThan(before - 0.05); // almost: very close it saturates, and each track has its own freshness
        before = strength;
        const x = h.dogs[0].x - Math.sin(heading) * 0.1, z = h.dogs[0].z - Math.cos(heading) * 0.1;
        expect(nearestTo(next, { x, z })).toBeLessThan(nearestTo(next, h.dogs[0]));
      }
      expect(before).toBeGreaterThan(first);
    }
  });
  it('is noticed less when facing away', () => {
    const { h, end } = atCut(), front = sniff(h, end.x, end.z).strength;
    h.dogs[0].heading += Math.PI;
    expect(nose(h).strength).toBeLessThan(front);
  });
  it('far away nothing can be smelt, but a clue returns to whoever has been lost for a while', () => {
    const { h } = atCut();
    expect(sniff(h, 85, 0).strength).toBe(0);
    h.time = c.helpAfter + 10;
    expect(nose(h).strength).toBeGreaterThan(0.3);
  });
  it('the old trail smells faint until the help leads back to the good one', () => {
    let tried = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { h, s, next } = atCut(seed), k = s.stretches.findIndex((t) => t.trail === OLD);
      if (k < 0 || s.stretches[k].prints.length < 8) continue;
      tried++;
      const old = s.stretches[k].prints;
      s.under[0] = k;
      const first = sniff(h, old[0].x, old[0].z).strength;
      expect(off(h, nose(h).heading, old[4])).toBeLessThan(0.01);
      expect(sniff(h, old[6].x, old[6].z).strength).toBeLessThan(first);
      h.time = c.helpAfter + 1;
      const { heading } = nose(h);
      expect(Math.min(...next.map((p) => off(h, heading, p)))).toBeLessThan(0.01);
    }
    expect(tried).toBeGreaterThan(5);
  });
  it('at the end of the trail, or if the packmate barks standing still, it points to the bramble', () => {
    const h = start(), s = h.search!, den = s.sites[s.rabbitSite], last = s.stretches.findIndex((t) => t.last), prints = s.stretches[last].prints;
    s.mark = { dog: 1, t: 0 };
    expect(nose(h).strength).toBeGreaterThan(0.3);
    expect(off(h, nose(h).heading, den)).toBeLessThan(0.01);
    s.mark = null;
    s.at[0] = { stretch: last, i: prints.length - 1, t: 0 };
    sniff(h, prints[prints.length - 1].x, prints[prints.length - 1].z);
    expect(off(h, nose(h).heading, den)).toBeLessThan(0.01);
  });
  it('there is no scent inside a bramble or once the search is over', () => {
    const h = start(), s = h.search!;
    s.inside[0] = { site: 0, t: 0, x: 0, z: 0, y: 0, speed: 0 };
    expect(nose(h).strength).toBe(0);
    s.inside[0] = null; s.found = 1;
    expect(nose(h).strength).toBe(0);
  });
  it('looking at the scent does not change the game', () => {
    const a = playSearch('nose', 7, config), b = playSearch('nose', 7, config, 240, nose);
    expect([b.time, b.outcome, b.search]).toEqual([a.time, a.outcome, a.search]);
  });
});

describe('the fringe', () => {
  const atCut = () => {
    const h = createHunt(new World(3), 2, config, 1, true), s = h.search!, end = s.stretches[0].prints.length - 1;
    Object.assign(h.dogs[0], { x: s.stretches[0].prints[end].x, z: s.stretches[0].prints[end].z });
    s.at[0].i = end;
    return { h, s };
  };

  it('is the same for the same game and thickens next to the trail', () => {
    const { h, s } = atCut(), motes = fringeOf(s.stretches[1], h.seed, config.search.fringe);
    expect(motes).toEqual(fringeOf(s.stretches[1], h.seed, config.search.fringe));
    const dense = (a: number, b: number) => motes.filter((m) => m.near >= a && m.near < b).length;
    expect(dense(0.75, 1.01)).toBeGreaterThan(2 * dense(0, 0.25));
  });

  it('only appears where the tracks run out, and never from the trail of the packmate', () => {
    const { s } = atCut();
    expect(fringed(s, 0, 1)).toBe(true);
    expect(s.stretches.some((p, k) => p.trail === 1 && fringed(s, 0, k))).toBe(false);
    s.at[0].i = 0;
    expect(fringed(s, 0, 1)).toBe(false);
  });

  it('the ring does not tell the side until you have been lost for a while', () => {
    const { h } = atCut();
    expect(nose(h).aim).toBe(0);
    h.time = config.search.helpAfter + 10;
    expect(nose(h).aim).toBe(1);
  });
});
