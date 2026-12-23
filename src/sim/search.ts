import type { Config } from '../config';
import { stepDog, STEP, type DogInput, type DogState } from './dog';
import type { Hunt } from './hunt';
import { planRoute } from './rabbit';
import { createRng } from './rng';
import { freeHeading, headingTo, wrapAngle } from './steer';
import { isLow, STREAM_HALF_WIDTH, WORLD_RADIUS, type World } from './world';

/** A bramble you can enter. It takes the place of a bush that was already there: the scrubland does not change. */
export interface Site { x: number; z: number; r: number; rot: number }
export interface Entry { t: number; dog: number; site: number; rabbit: boolean }
interface Inside { site: number; t: number; x: number; z: number; y: number; speed: number }
/** A track with scent. `fresh` goes from 0 (it passed long ago) to 1 (it has just passed). */
export interface Print { x: number; z: number; heading: number; fresh: number }
/** An unbroken stretch of tracks. Between one stretch and the next of the same trail, the rabbit leapt. */
export interface Stretch { trail: number; order: number; last: boolean; prints: Print[] }
/** Furthest track each dog has stepped on, and when. */
export interface Progress { stretch: number; i: number; t: number }

export interface Search {
  sites: Site[];
  rabbitSite: number;
  oldSite: number; // where the old trail leads
  stretches: Stretch[]; // trail 0: the player's; 1: the packmate's; 2: the old one
  known: boolean[][]; // per dog and stretch: already found it
  at: Progress[];
  under: number[]; // stretch each dog has under its nose, or -1
  recovered: number[]; // breaks each dog has got past
  searched: boolean[];
  inside: (Inside | null)[];
  entries: Entry[];
  mark: { dog: number; t: number } | null; // the packmate is barking at the right bramble, about to go in
  found: number; // dog that flushed it; -1 while searching
  duration: number;
}

export const OLD = 2;
export const searching = (h: Hunt) => h.search !== null && h.search.found < 0;

const sitesOf = new WeakMap<World, Map<number, Site[]>>();

/** The brambles depend only on the scrubland: large bushes, spaced apart and with no rocks on them. */
export function findSites(world: World, spacing: number): Site[] {
  let bySpacing = sitesOf.get(world);
  if (!bySpacing) sitesOf.set(world, (bySpacing = new Map()));
  let sites = bySpacing.get(spacing);
  if (sites) return sites;
  const rng = createRng(world.seed + 333);
  const pool = world.scrubs.filter((s) => s.r >= 0.95 && Math.hypot(s.x, s.z) < WORLD_RADIUS - 8 && world.streamDistance(s.x, s.z) > s.r + 3
    && !world.obstaclesNear(s.x, s.z).some((o) => !isLow(o) && Math.hypot(o.x - s.x, o.z - s.z) < o.r + s.r + 0.8));
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  sites = [];
  for (const s of pool) {
    if (sites.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < spacing)) continue;
    sites.push({ x: s.x, z: s.z, r: Math.max(1.3, s.r), rot: s.rot });
  }
  bySpacing.set(spacing, sites);
  return sites;
}

export const occupied = (s: Search, i: number) => s.inside.some((e) => e?.site === i);
/** It can be entered: nobody has searched it and there is no other dog inside. */
export const enterable = (s: Search, i: number) => !s.searched[i] && !occupied(s, i);

const inBounds = (x: number, z: number) => Math.hypot(x, z) < WORLD_RADIUS - 9;

/**
 * The rabbit's walk to a bramble: it meanders, goes round anything tall and, at each break, leaps
 * sideways and carries on elsewhere. No tracks are left in the water.
 */
function walkTrail(world: World, rng: () => number, trail: number, from: { x: number; z: number }, first: { x: number; z: number }, den: Site, bend: number, breaks: number, cfg: Config): Stretch[] {
  const c = cfg.search, line = headingTo(from.x, from.z, den.x, den.z), total = Math.hypot(den.x - from.x, den.z - from.z);
  const point = (k: number, side: number) => ({ x: from.x + (den.x - from.x) * k - Math.cos(line) * side, z: from.z + (den.z - from.z) * k + Math.sin(line) * side });
  const stops = bend ? [point(0.18, bend), point(0.45, bend * 0.25), point(0.62, -bend * 0.55), point(0.85, bend * 0.45)].filter((p) => inBounds(p.x, p.z)) : [];
  stops.push(den);
  if (trail !== OLD) stops.unshift(first); // it starts in front of the muzzle
  const out: Stretch[] = [{ trail, order: 0, last: false, prints: [] }];
  let { x, z } = from, heading = headingTo(x, z, stops[0].x, stops[0].z), walked = 0, since = c.printSpacing;
  // The breaks are spread along the way, never falling next to the start or next to the bramble.
  const marks = Array.from({ length: breaks }, (_, i) => total * (1 + Math.abs(bend) * 0.022) * ((i + 0.75 + rng() * 0.35) / (breaks + 0.7)));
  for (let step = 0; step < 1200; step++) {
    const left = Math.hypot(den.x - x, den.z - z);
    if (left < den.r + 0.9) break;
    const stop = stops[0];
    if (stops.length > 1 && Math.hypot(stop.x - x, stop.z - z) < 4) { stops.shift(); continue; }
    const wanted = freeHeading(world, x, z, headingTo(x, z, stop.x, stop.z) + Math.sin(walked * 0.22 + trail) * 0.35, Math.min(3, left), 0.45, 'tall');
    heading += Math.max(-0.22, Math.min(0.22, wrapAngle(wanted - heading)));
    x -= Math.sin(heading) * 0.4; z -= Math.cos(heading) * 0.4;
    walked += 0.4; since += 0.4;
    if (since >= c.printSpacing && world.streamDistance(x, z) > STREAM_HALF_WIDTH) {
      // A long stretch through water also breaks the trail.
      if (since > 6 && out[out.length - 1].prints.length) out.push({ trail, order: out.length, last: false, prints: [] });
      out[out.length - 1].prints.push({ x, z, heading, fresh: 0 });
      since = 0;
    }
    if (marks.length && walked > marks[0] && out[out.length - 1].prints.length > 5) {
      if (left < 20) { marks.length = 0; continue; }
      const land = leap(world, rng, x, z, heading, cfg);
      if (!land) continue;
      marks.shift();
      ({ x, z } = land);
      heading = headingTo(x, z, stop.x, stop.z);
      since = c.printSpacing;
      out.push({ trail, order: out.length, last: false, prints: [] });
    }
  }
  const kept = out.filter((s) => s.prints.length);
  kept.forEach((s, i) => { s.order = i; });
  kept[kept.length - 1].last = true;
  return kept;
}

/** Where the rabbit lands after the leap: to one side, on clear ground. */
function leap(world: World, rng: () => number, x: number, z: number, heading: number, cfg: Config, side = rng() < 0.5 ? 1 : -1) {
  const c = cfg.search;
  for (let tries = 0; tries < 12; tries++) {
    const a = heading + (tries % 2 ? -side : side) * (0.65 + rng() * 0.75), far = c.gapMin + rng() * (c.gapMax - c.gapMin);
    const nx = x - Math.sin(a) * far, nz = z - Math.cos(a) * far;
    if (!inBounds(nx, nz) || world.streamDistance(nx, nz) < 4) continue;
    if (world.obstaclesNear(nx, nz).some((o) => Math.hypot(o.x - nx, o.z - nz) < o.r + o.halfLen + 0.6)) continue;
    return { x: nx, z: nz };
  }
  return null;
}

/** The narrowest break: if the trail doubles back on itself, the break goes unnoticed and another must be laid. */
function narrowest(t: Stretch[]) {
  let best = 99;
  for (let k = 1; k < t.length; k++) for (const a of t[k - 1].prints) for (const b of t[k].prints) best = Math.min(best, Math.hypot(a.x - b.x, a.z - b.z));
  return t.length < 3 ? 0 : best;
}

/** Spreads the freshness along the trail. */
function age(stretches: Stretch[], from: number, to: number) {
  const n = stretches.reduce((t, s) => t + s.prints.length, 0);
  let i = 0;
  for (const s of stretches) for (const p of s.prints) p.fresh = from + (to - from) * (i++ / Math.max(1, n - 1));
}

export function createSearch(world: World, seed: number, dogs: number, cfg: Config): Search {
  const c = cfg.search, rng = createRng(seed * 7919 + world.seed * 104729 + 555);
  const sites = findSites(world, c.spacing), start = world.spawn;
  const pick = (list: number[]) => (list.length ? list[Math.floor(rng() * list.length)] : -1);
  const all = sites.map((_, i) => i), far = (i: number) => Math.hypot(sites[i].x - start.x, sites[i].z - start.z);
  const ahead = all.filter((i) => Math.abs(wrapAngle(headingTo(start.x, start.z, sites[i].x, sites[i].z) - start.heading)) < 0.85);
  let rabbitSite = pick(ahead.filter((i) => far(i) > c.denFrom && far(i) < c.denTo));
  if (rabbitSite < 0) rabbitSite = all.reduce((a, b) => (Math.abs(far(b) - c.denFrom) < Math.abs(far(a) - c.denFrom) ? b : a));
  const den = sites[rabbitSite];
  // The rabbit went through two places before settling: you go one way and your packmate the other.
  const bend = () => c.bend * (0.75 + rng() * 0.5);
  const lay = (trail: number, x: number, z: number, side: number) => {
    // The first 9 m head straight out, but not always dead ahead.
    const from = world.fromSpawn(x, z), aim = (rng() - 0.5) * 0.8, first = world.fromSpawn(x + Math.sin(aim) * 9, z - Math.cos(aim) * 9);
    let best: Stretch[] = [], score = -1;
    for (let i = 0; i < 8 && score < 8; i++) {
      const t = walkTrail(world, rng, trail, from, first, den, side * bend(), c.breaks, cfg), gap = narrowest(t);
      if (gap > score) { score = gap; best = t; }
    }
    return best;
  };
  const mine = lay(0, 0, -2.5, -start.side);
  const theirs = lay(1, -10 * start.side, -6, start.side);
  age(mine, 0.28, 1);
  age(theirs, 0.28, 1);

  // At one of the breaks an old trail also starts: it fades as you follow it.
  const oldStart = mine[Math.min(mine.length - 1, rng() < 0.5 ? 0 : 1)], end = oldStart.prints[oldStart.prints.length - 1];
  const next = mine[oldStart.order + 1]?.prints[0];
  const turn = next ? wrapAngle(headingTo(end.x, end.z, next.x, next.z) - end.heading) : 1;
  const land = leap(world, rng, end.x, end.z, end.heading, cfg, turn > 0 ? -1 : 1);
  const oldSite = land ? pick(all.filter((i) => { const d = Math.hypot(sites[i].x - land.x, sites[i].z - land.z); return i !== rabbitSite && d > 14 && d < 40 && Math.hypot(sites[i].x - den.x, sites[i].z - den.z) > 12; })) : -1;
  const old = land && oldSite >= 0 ? walkTrail(world, rng, OLD, land, land, sites[oldSite], 0, 0, cfg) : [];
  age(old, end.fresh, 0);

  const stretches = [...mine, ...theirs, ...old], each = <T>(f: (i: number) => T) => Array.from({ length: dogs }, (_, i) => f(i));
  return {
    sites, rabbitSite, oldSite, stretches,
    known: each((i) => stretches.map((p) => p.order === 0 && p.trail === Math.min(i, 1))),
    at: each((i) => ({ stretch: i === 0 ? 0 : mine.length, i: 0, t: 0 })), under: each(() => -1), recovered: each(() => 0),
    searched: sites.map(() => false), inside: each((): Inside | null => null), entries: [], mark: null, found: -1, duration: 0,
  };
}

/** One search step: the dogs follow the trail and the rabbit holds still. */
export function stepSearch(h: Hunt, inputs: readonly DogInput[], cfg: Config) {
  const s = h.search!, c = cfg.search;
  s.duration = h.time;
  for (let i = 0; i < h.dogs.length; i++) {
    const d = h.dogs[i], e = s.inside[i];
    if (e) {
      e.t += STEP;
      plunge(d, e, s.sites[e.site], h.world, cfg);
      if (e.site === s.rabbitSite) { if (e.t >= cfg.jump.airTime + c.flushDelay) { flush(h, i, e, cfg); return; } }
      // Empty: it goes through and keeps running.
      else if (e.t >= cfg.jump.airTime) { s.searched[e.site] = true; s.inside[i] = null; d.speed = e.speed * 0.75; d.airborne = false; }
      continue;
    }
    const jumps = d.jumps;
    stepDog(d, inputs[i], h.world, cfg);
    const over = (k: number) => Math.hypot(s.sites[k].x - d.x, s.sites[k].z - d.z) < s.sites[k].r * 0.8 && enterable(s, k);
    const target = d.jumps > jumps ? aimedSite(s, d, cfg) : d.airborne ? s.sites.findIndex((_, k) => over(k)) : -1;
    if (target >= 0) enter(h, i, target, 0);
    else if (over(s.rabbitSite)) enter(h, i, s.rabbitSite, cfg.jump.airTime); // stepping on it flushes it too
  }
  h.dogs.forEach((d, i) => { if (!s.inside[i]) follow(h, i, d, cfg); });
  callOut(h, cfg);
  h.distance = Math.hypot(h.rabbit.x - h.dogs[0].x, h.rabbit.z - h.dogs[0].z);
}

/** How far away it notices a new stretch: it grows after a while without progress, so nobody is left stranded. */
export const reachOf = (s: Search, dog: number, time: number, cfg: Config) =>
  cfg.search.sense + Math.max(0, time - s.at[dog].t - cfg.search.helpAfter) * cfg.search.helpGrow;

/**
 * The break a dog has in front: where the rabbit landed. `pull` is how strongly the
 * scent pulls its nose: 0 if far away, 1 when almost on it. Null if it is not at a break.
 */
export function cutAhead(s: Search, dog: number, d: DogState, time: number, cfg: Config) {
  const at = s.at[dog], here = s.stretches[at.stretch];
  if (here.last || s.known[dog][at.stretch + 1]) return null;
  const land = s.stretches[at.stretch + 1].prints[0];
  const reach = reachOf(s, dog, time, cfg), far = Math.hypot(land.x - d.x, land.z - d.z);
  const lost = at.i >= here.prints.length - 4 && s.under[dog] < 0;
  return { land, pull: lost ? Math.max(0, Math.min(1, 1 - (far - reach) / cfg.search.scent)) : 0 };
}

/** Advances along the known tracks and discovers the next stretch when passing close by. */
function follow(h: Hunt, i: number, d: DogState, cfg: Config) {
  const s = h.search!, at = s.at[i], known = s.known[i], reach = reachOf(s, i, h.time, cfg);
  let nearest = cfg.search.follow, under = -1;
  s.stretches.forEach((p, k) => {
    if (!known[k]) {
      // Only the continuation of what has been walked can be smelt, or the beginning of another trail.
      if (p.order > 0 && !known[k - 1]) return;
      if (!p.prints.some((q) => Math.hypot(q.x - d.x, q.z - d.z) < reach)) return;
      known[k] = true;
      if (p.order > 0) s.recovered[i]++;
      at.t = h.time;
      return;
    }
    p.prints.forEach((q, n) => {
      const dist = Math.hypot(q.x - d.x, q.z - d.z);
      if (dist < nearest) { nearest = dist; under = k; }
      if (dist > cfg.search.follow || p.trail === OLD) return;
      const here = s.stretches[at.stretch], better = p.trail === here.trail ? k > at.stretch || (k === at.stretch && n > at.i) : q.fresh > here.prints[at.i].fresh;
      if (better) { at.stretch = k; at.i = n; at.t = h.time; }
    });
  });
  s.under[i] = under;
}

/** The packmate that reaches the right bramble barks at it for a moment and goes in. */
function callOut(h: Hunt, cfg: Config) {
  const s = h.search!, den = s.sites[s.rabbitSite];
  for (let i = 1; i < h.dogs.length; i++) {
    const d = h.dogs[i];
    if (!s.mark && s.stretches[s.at[i].stretch].last && Math.hypot(d.x - den.x, d.z - den.z) < den.r + 2.6) s.mark = { dog: i, t: h.time };
    if (s.mark?.dog !== i || h.time < h.nextBark[i]) continue;
    h.barks[i]++;
    h.nextBark[i] = h.time + cfg.search.markBark;
  }
}

/** The bramble a jump is aimed at: the one you are on top of or right in front of. */
export function aimedSite(s: Search, d: DogState, cfg: Config) {
  let best = -1, bestDist = Infinity;
  s.sites.forEach((p, i) => {
    const dist = Math.hypot(p.x - d.x, p.z - d.z);
    if (dist > p.r + cfg.search.reach || dist >= bestDist || !enterable(s, i)) return;
    if (dist > p.r && Math.abs(wrapAngle(headingTo(d.x, d.z, p.x, p.z) - d.heading)) > 0.8) return;
    best = i; bestDist = dist;
  });
  return best;
}

function enter(h: Hunt, dog: number, site: number, t: number) {
  const s = h.search!, d = h.dogs[dog];
  s.inside[dog] = { site, t, x: d.x, z: d.z, y: d.y, speed: d.speed };
  s.entries.push({ t: Math.round(h.time * 10) / 10, dog, site, rabbit: site === s.rabbitSite });
}

/** The jump into the bramble. */
function plunge(d: DogState, e: Inside, site: Site, world: World, cfg: Config) {
  const k = Math.min(1, e.t / cfg.jump.airTime);
  if (k < 1) d.heading += wrapAngle(headingTo(e.x, e.z, site.x, site.z) - d.heading) * 0.15;
  d.x = e.x + (site.x - e.x) * k;
  d.z = e.z + (site.z - e.z) * k;
  d.y = world.heightAt(d.x, d.z) + Math.max(0, e.y - world.heightAt(e.x, e.z)) * (1 - k) + Math.sin(Math.PI * k) * cfg.jump.height;
  d.airborne = k < 1;
  d.vy = d.speed = d.turnRate = d.climb = d.effort = 0;
  d.inScrub = k === 1;
  d.inStream = false;
}

/** The rabbit comes out on the side opposite the dog, which barks: the chase begins. */
function flush(h: Hunt, dog: number, e: Inside, cfg: Config) {
  const s = h.search!, d = h.dogs[dog], r = h.rabbit, site = s.sites[e.site];
  s.found = dog;
  s.duration = h.time;
  s.inside.fill(null);
  s.searched[e.site] = true; // it is left open and flattened: it shows which way the rabbit comes out
  const rng = createRng(h.seed * 6151 + h.world.seed);
  const away = freeHeading(h.world, site.x, site.z, headingTo(e.x, e.z, site.x, site.z), site.r + 4, 0.4, 'tall');
  r.x = site.x - Math.sin(away) * (site.r + 1.6);
  r.z = site.z - Math.cos(away) * (site.r + 1.6);
  r.y = h.world.heightAt(r.x, r.z);
  r.route = planRoute(h.world, r.x, r.z, away, rng);
  r.heading = away;
  r.running = true;
  r.bolt = cfg.rabbit.flushTime;
  r.speed = cfg.rabbit.flushSpeed; // it comes out at full speed: it set off while still inside
  r.burst = cfg.rabbit.flushTime + cfg.rabbit.burstTime;
  r.cooldown = Math.max(0.5, cfg.rabbit.flushTime);
  h.rng = rng;
  d.heading += wrapAngle(away - d.heading); // no full turns when drawing
  d.airborne = false;
  d.y = h.world.heightAt(d.x, d.z);
  // It barks at once: the bramble itself may hide the rabbit from it right afterwards.
  h.sees[dog] = true;
  h.barks[dog]++;
  h.nextBark[dog] = h.time + cfg.bark.near;
  h.distance = Math.hypot(r.x - h.dogs[0].x, r.z - h.dogs[0].z);
  h.approachReady = h.distance > cfg.score.rearmAt; // coming out beside you is not you getting closer
  h.tick = 0;
}
