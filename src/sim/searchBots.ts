import type { Config } from '../config';
import { createBot, createRival, jumpAhead, type Style } from './bots';
import type { DogInput } from './dog';
import type { Hunt } from './hunt';
import { createRng } from './rng';
import { cutAhead, enterable, OLD, searching } from './search';
import { freeHeading, headingTo, wrapAngle } from './steer';

/**
 * How it behaves at a break. "circle": goes round ever wider. "straight": carries
 * on, like someone who has not understood that the trail breaks; used to measure whether the breaks matter.
 * "nose": takes a while to react and goes where the scent pulls, like someone watching the screen.
 * "fringe": takes the wide turn until it sees specks, and then goes to them.
 */
export type Policy = 'circle' | 'straight' | 'nose' | 'fringe';
export interface SearchStyle { policy: Policy; pace: number; think: number; doubt: number; seed: number }

const still: DogInput = { turn: 0, pace: 0, jump: false };

/**
 * Automatic dog that tracks. It knows the same as the player: the stretches it has found and how
 * vivid they are. Never where the rabbit is or where the trail goes on after a break.
 */
export function createSearchBot(style: SearchStyle, index = 0) {
  const rng = createRng(style.seed * 131 + index * 17 + 3);
  let cutAt = -1, side = 1, cut = -1; // since when it has been searching, towards which side and on which stretch
  let oldStep = 0, rejected = false;

  return (h: Hunt, cfg: Config): DogInput => {
    const s = h.search!, d = h.dogs[index], known = s.known[index], at = s.at[index];
    if (s.inside[index]) return still;
    const near = (p: { x: number; z: number }) => Math.hypot(p.x - d.x, p.z - d.z);
    let tx: number, tz: number, pace = style.pace, den = -1;

    const old = s.stretches.findIndex((p, k) => p.trail === OLD && known[k]);
    const here = s.stretches[at.stretch], next = at.stretch + 1;
    const continues = !here.last && known[next];
    if (old >= 0 && !rejected && !continues && here.trail === 0 && at.i >= here.prints.length - 3) {
      // It has picked up the old trail: it follows it until it realises it is fading.
      const prints = s.stretches[old].prints;
      while (oldStep < prints.length - 1 && near(prints[oldStep]) < 2) oldStep++;
      if (oldStep >= Math.min(style.doubt, prints.length - 1)) { rejected = true; cutAt = -1; }
      ({ x: tx, z: tz } = prints[Math.min(prints.length - 1, oldStep + 1)]);
    } else if (continues || at.i < here.prints.length - 1) {
      cutAt = -1;
      const path = continues ? s.stretches[next].prints : here.prints;
      ({ x: tx, z: tz } = path[continues ? 0 : Math.min(path.length - 1, at.i + 3)]);
      // If it has left the trail, it goes back to the last track it stepped on.
      if (!continues && near(here.prints[at.i]) > 6) ({ x: tx, z: tz } = here.prints[at.i]);
    } else if (here.last) {
      const end = here.prints[here.prints.length - 1];
      den = s.sites.reduce((best, p, k) => (enterable(s, k) && (best < 0 || Math.hypot(p.x - end.x, p.z - end.z) < Math.hypot(s.sites[best].x - end.x, s.sites[best].z - end.z)) ? k : best), -1);
      if (den < 0) return still;
      ({ x: tx, z: tz } = s.sites[den]);
      // It barks for a moment at the bramble and goes in, wherever you are.
      if (s.mark?.dog === index && h.time - s.mark.t < cfg.search.markTime) return { turn: Math.max(-1, Math.min(1, -wrapAngle(headingTo(d.x, d.z, tx, tz) - d.heading) / 0.25)), pace: 0, jump: false };
    } else {
      const end = here.prints[here.prints.length - 1];
      if (cutAt < 0 || cut !== at.stretch) { cutAt = h.time; cut = at.stretch; side = rng() < 0.5 ? 1 : -1; }
      const t = h.time - cutAt;
      const smelt = style.policy === 'nose' || style.policy === 'fringe' ? cutAhead(s, index, d, h.time, cfg) : null;
      // The specks at the edge are sparse: they really become visible a little further in.
      const scent = smelt && (style.policy === 'nose' || near(smelt.land) < cfg.search.fringe + cfg.search.fringeSee * 0.4) ? smelt : null;
      if (scent && scent.pull > 0.05 && t >= style.think) ({ x: tx, z: tz } = scent.land);
      else if (style.policy === 'straight' || t < style.think) { tx = d.x - Math.sin(d.heading) * 5; tz = d.z - Math.cos(d.heading) * 5; }
      else {
        const r = 6 + t * 0.7, a = end.heading + side * ((t - style.think) * 6.5) / r;
        tx = end.x - Math.sin(a) * r; tz = end.z - Math.cos(a) * r;
      }
      pace = Math.min(pace, 1);
    }

    // No progress even with tracks ahead: something is in the way, so it takes a detour now and then.
    const blocked = cutAt < 0 && s.mark?.dog !== index && h.time - at.t > 6 && h.time % 4 < 1.5 ? (Math.floor(h.time / 4) % 2 ? 1.3 : -1.3) : 0;
    const wanted = headingTo(d.x, d.z, tx, tz) + blocked;
    const free = freeHeading(h.world, d.x, d.z, wanted, Math.min(5, Math.hypot(tx - d.x, tz - d.z)), cfg.dog.radius + 0.15, 'tall');
    const off = wrapAngle(free - d.heading);
    if (Math.abs(off) > 0.9 && pace > 0) pace = Math.min(pace, 0.55);
    let press = false;
    if (!d.airborne && d.breath >= cfg.breath.jumpCost) {
      if (den >= 0) press = near(s.sites[den]) < s.sites[den].r + cfg.search.reach - 0.6 && Math.abs(wrapAngle(wanted - d.heading)) < 0.5 && (index === 0 || s.mark !== null);
      else press = d.speed > 5 && d.breath > cfg.breath.jumpCost + 0.3 && !s.sites.some((p, k) => enterable(s, k) && near(p) < p.r + cfg.search.reach + 3) && jumpAhead(h, d, cfg);
    }
    return { turn: Math.max(-1, Math.min(1, -off / 0.25)), pace, jump: press };
  };
}

/** It searches and, when someone flushes the rabbit, it chases. */
function thenChase(search: ReturnType<typeof createSearchBot>, chase: ReturnType<typeof createBot>) {
  return (h: Hunt, cfg: Config) => (searching(h) ? search(h, cfg) : chase(h, cfg));
}

export const createFullRival = (seed: number, cfg: Config, index = 1) => thenChase(
  createSearchBot({ policy: cfg.search.rivalPolicy, pace: cfg.search.rivalPace, think: cfg.search.rivalThink, doubt: 8, seed }, index),
  createRival(seed, cfg, index),
);

export const createFullBot = (policy: Policy, seed: number, chase: Style = 'cut') => thenChase(
  createSearchBot({ policy, pace: 1, think: policy === 'nose' ? 1 : 0.5, doubt: 7, seed: seed + 9973 }, 0),
  createBot(chase),
);
