import type { Config } from '../config';
import { t } from '../i18n';
import { createDog, stepDog, STEP, type DogInput, type DogState } from './dog';
import { createRabbit, restingRabbit, stepRabbit, type RabbitState } from './rabbit';
import { createSearch, searching, stepSearch, type Search } from './search';
import { headingTo, wrapAngle } from './steer';
import type { World } from './world';

export interface TrailPoint { x: number; z: number; t: number }
export type Outcome = { kind: 'catch'; dog: number } | { kind: 'burrow' } | { kind: 'trail' };
export type Cause = 'collision' | 'stream' | 'scrub' | 'dodge' | 'stamina' | 'noSprint' | 'speed';

export interface Hunt {
  world: World;
  seed: number;
  dogs: DogState[]; // 0 is the player
  rabbit: RabbitState;
  rng: () => number;
  trail: TrailPoint[]; // from oldest to most recent
  gap: number; // metres left before it leaves scent again
  time: number;
  sees: boolean[]; // which dogs see the rabbit
  smells: boolean[]; // which dogs are on the scent wake
  lostFor: number; // s without any dog seeing or smelling it
  outcome: Outcome | null;
  sinceDodge: number;
  losses: Record<Cause, number>; // metres the player has lost for each reason
  distance: number; // from the player to the rabbit
  tick: number;
  nextBark: number[]; // when each dog barks
  barks: number[]; // barks from each dog so far
  score: { capture: number; dodges: number; approaches: number };
  approachReady: boolean;
  search: Search | null; // null: it started straight in the chase
}

export const totalScore = (h: Hunt) => h.score.capture + h.score.dodges + h.score.approaches;

export function createHunt(world: World, seed: number, cfg: Config, rivals = 0, withSearch = false): Hunt {
  const dogs = [createDog(world, cfg)];
  for (let i = 0; i < rivals; i++) dogs.push(createDog(world, cfg, (i % 2 ? 3 : -3) * world.spawn.side));
  const search = withSearch ? createSearch(world, seed, dogs.length, cfg) : null;
  // During the search the rabbit holds in its bramble and the escape plan is decided when it is flushed.
  const den = search?.sites[search.rabbitSite];
  const { rabbit, rng } = den ? { rabbit: restingRabbit(world, den.x, den.z, 0, []), rng: () => 0 } : createRabbit(world, dogs[0], seed);
  return {
    search,
    world, seed, dogs, rabbit, rng, trail: [], gap: 0, time: 0,
    sees: dogs.map(() => !search), smells: dogs.map(() => false), lostFor: 0, outcome: null, sinceDodge: Infinity,
    losses: { collision: 0, stream: 0, scrub: 0, dodge: 0, stamina: 0, noSprint: 0, speed: 0 },
    distance: Math.hypot(rabbit.x - dogs[0].x, rabbit.z - dogs[0].z), tick: 0,
    nextBark: dogs.map((_, i) => 0.2 + i * 0.23), barks: dogs.map(() => 0),
    score: { capture: 0, dodges: 0, approaches: 0 }, approachReady: true,
  };
}

/** Is there a line of sight? Scrub, tall rocks and hills block it. */
export function canSee(world: World, d: DogState, r: RabbitState, maxDistance: number) {
  const dist = Math.hypot(r.x - d.x, r.z - d.z);
  if (dist > maxDistance) return false;
  if (dist < 2) return true;
  if (Math.abs(wrapAngle(headingTo(d.x, d.z, r.x, r.z) - d.heading)) > 2.1) return false;
  const from = d.y + 0.5, to = r.y + 0.25;
  for (let t = 0.8; t < dist - 0.5; t += 0.6) {
    const k = t / dist, x = d.x + (r.x - d.x) * k, z = d.z + (r.z - d.z) * k, y = from + (to - from) * k;
    if (y < world.heightAt(x, z) || world.scrubBlocks(x, y, z)) return false;
    if (world.obstaclesNear(x, z).some((o) => o.kind === 'rock' && Math.hypot(o.x - x, o.z - z) < o.r * 0.9 && y < world.heightAt(o.x, o.z) + o.h)) return false;
  }
  return true;
}

export function stepHunt(h: Hunt, inputs: readonly DogInput[], cfg: Config) {
  if (h.outcome) return;
  const { world, rabbit, dogs } = h;
  h.time += STEP;
  if (searching(h)) { stepSearch(h, inputs, cfg); keepApart(dogs); return; }
  dogs.forEach((d, i) => stepDog(d, inputs[i], world, cfg));
  keepApart(dogs);

  const oldX = rabbit.x, oldZ = rabbit.z;
  const { dodgedFrom, home } = stepRabbit(rabbit, dogs, h.time, h.rng, world, cfg);
  const dodged = dodgedFrom >= 0;
  h.sinceDodge = dodged ? 0 : h.sinceDodge + STEP;
  if (dodged) h.gap = cfg.trail.dodgeGap;
  layTrail(h, Math.hypot(rabbit.x - oldX, rabbit.z - oldZ), cfg);
  trackLosses(h, inputs[0]);
  if (dodgedFrom === 0) h.score.dodges += cfg.score.dodge;
  if (h.approachReady && h.rabbit.running && h.distance < cfg.score.approachAt) { h.score.approaches += cfg.score.approach; h.approachReady = false; }
  if (h.distance > cfg.score.rearmAt) h.approachReady = true;

  // Whoever gets there first makes the catch: between two at once, the closest.
  // Just flushed, the rabbit has a moment to get out from between their paws.
  const starting = h.search && h.time - h.search.duration < cfg.search.grace;
  let winner = -1, best = starting ? 0 : cfg.hunt.captureDistance;
  dogs.forEach((d, i) => {
    const dist = Math.hypot(d.x - rabbit.x, d.z - rabbit.z);
    if (dist < best && d.y - rabbit.y < 0.8) { best = dist; winner = i; }
  });
  if (winner >= 0) {
    h.outcome = { kind: 'catch', dog: winner };
    h.score.capture = winner === 0 ? cfg.score.capture : cfg.score.rivalCapture;
    return;
  }
  if (home) { h.outcome = { kind: 'burrow' }; return; }

  if (h.tick++ % 6 === 0) {
    dogs.forEach((d, i) => {
      h.sees[i] = canSee(world, d, rabbit, cfg.hunt.sightDistance);
      h.smells[i] = h.trail.some((p) => Math.hypot(p.x - d.x, p.z - d.z) < cfg.trail.smellRadius);
    });
  }
  bark(h, cfg);
  h.lostFor = h.sees.some(Boolean) || h.smells.some(Boolean) ? 0 : h.lostFor + STEP;
  if (h.lostFor >= cfg.hunt.loseAfter) h.outcome = { kind: 'trail' };
}

/** Whoever sees the rabbit running barks, more often the closer it is. */
function bark(h: Hunt, cfg: Config) {
  h.dogs.forEach((d, i) => {
    const dist = Math.hypot(d.x - h.rabbit.x, d.z - h.rabbit.z);
    if (!h.sees[i] || !h.rabbit.running || dist > cfg.bark.range || h.time < h.nextBark[i]) return;
    h.barks[i]++;
    h.nextBark[i] = h.time + cfg.bark.near + (cfg.bark.far - cfg.bark.near) * (dist / cfg.bark.range);
  });
}

/** Two dogs do not occupy the same place; the player is never pushed. */
function keepApart(dogs: DogState[]) {
  const me = dogs[0];
  for (const d of dogs.slice(1)) {
    const dx = d.x - me.x, dz = d.z - me.z, dist = Math.hypot(dx, dz);
    if (dist < 0.55 && dist > 1e-4) { d.x += (dx / dist) * (0.55 - dist) * 0.3; d.z += (dz / dist) * (0.55 - dist) * 0.3; }
  }
}

function layTrail(h: Hunt, moved: number, cfg: Config) {
  while (h.trail.length && h.time - h.trail[0].t > cfg.trail.life) h.trail.shift();
  if (!h.rabbit.running || h.rabbit.inStream) return;
  h.gap -= moved;
  if (h.gap > 0) return;
  h.trail.push({ x: h.rabbit.x, z: h.rabbit.z, t: h.time });
  h.gap = cfg.trail.spacing;
}

function trackLosses(h: Hunt, input: DogInput) {
  const d = h.dogs[0], dist = Math.hypot(d.x - h.rabbit.x, d.z - h.rabbit.z);
  const lost = dist - h.distance;
  h.distance = dist;
  if (lost <= 0 || !h.rabbit.running) return;
  const cause: Cause = d.touching || d.climb > 0.05 ? 'collision' : d.inStream ? 'stream' : d.inScrub ? 'scrub'
    : h.sinceDodge < 1.8 ? 'dodge' : d.exhausted || d.breath < 0.6 ? 'stamina'
    : input.pace <= 1 ? 'noSprint' : 'speed';
  h.losses[cause] += lost;
}

const WHY: Record<Cause, string> = {
  collision: t('Rocks and logs slowed you down. Jump the low ones and go around the tall ones.'),
  stream: t('Wading the stream slowed you down. Try jumping it.'),
  scrub: t('The scrub slowed you down. Go around it when you can.'),
  dodge: t('You overshot its dodges. Slow down before it turns, or get ahead of its escape.'),
  stamina: t('You ran out of stamina. Save your sprint for when it is close.'),
  noSprint: t('You were too slow when the rabbit sped up. Sprint at that moment.'),
  speed: t('You followed its exact path. Try cutting across to where it is heading.'),
};

/** The main cause is the reason for which most metres were lost. */
export function explain(h: Hunt) {
  const [cause] = (Object.entries(h.losses) as [Cause, number][]).reduce((a, b) => (b[1] > a[1] ? b : a));
  const beaten = h.outcome?.kind === 'catch' && h.outcome.dog !== 0;
  return { cause, text: (beaten ? t('It got there before you. ') : '') + WHY[cause] };
}
