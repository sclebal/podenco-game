import type { Config } from '../config';
import { pushOut, STEP, type DogState } from './dog';
import { createRng } from './rng';
import { freeHeading, headingTo, pathBlocked, wrapAngle } from './steer';
import { WORLD_RADIUS, type World } from './world';

const DEG = Math.PI / 180;

export interface RabbitState {
  x: number; y: number; z: number;
  heading: number;
  speed: number;
  running: boolean; // false: crouching
  burst: number; // s of extra speed left
  bolt: number; // s left of its burst out of the bramble
  cooldown: number; // s until it can swerve again
  dodge: number; // s left holding the swerve's heading
  dodgeHeading: number;
  dodges: number;
  route: { x: number; z: number }[]; // patches of scrub and, at the end, the burrow
  leg: number;
  detours: number; // times it has changed burrow
  inStream: boolean;
}

/** The start's seed decides where the rabbit is and which way it wants to flee. */
export function createRabbit(world: World, dog: DogState, seed: number): { rabbit: RabbitState; rng: () => number } {
  const rng = createRng(seed * 7919 + world.seed * 104729);
  let x = 0, z = 0;
  for (let tries = 0; tries < 300; tries++) {
    const angle = dog.heading + (rng() - 0.5) * 1.7, dist = 13 + rng() * 6;
    x = dog.x - Math.sin(angle) * dist;
    z = dog.z - Math.cos(angle) * dist;
    if (world.inScrub(x, z) || world.streamDistance(x, z) < 4) continue;
    if (world.obstaclesNear(x, z).some((o) => Math.hypot(o.x - x, o.z - z) < o.r + o.halfLen + 0.8)) continue;
    if (!pathBlocked(world, dog.x, dog.z, angle, dist, 0.1, 'tall')) break;
  }

  const route = planRoute(world, x, z, headingTo(dog.x, dog.z, x, z), rng);

  return { rng, rabbit: restingRabbit(world, x, z, headingTo(x, z, route[0].x, route[0].z), route) };
}

export function restingRabbit(world: World, x: number, z: number, heading: number, route: { x: number; z: number }[]): RabbitState {
  return {
    x, z, y: world.heightAt(x, z), heading, speed: 0, running: false,
    burst: 0, bolt: 0, cooldown: 0, dodge: 0, dodgeHeading: 0, dodges: 0, route, leg: 0, detours: 0, inStream: false,
  };
}

/** Patches of scrub leading away from `away` and, at the end, a burrow. */
export function planRoute(world: World, x: number, z: number, initialAway: number, rng: () => number) {
  const route: { x: number; z: number }[] = [];
  let from = { x, z }, away = initialAway;
  const legs = 3 + Math.floor(rng() * 3);
  for (let i = 0; i < legs; i++) {
    let best = null as null | { x: number; z: number };
    for (let tries = 0; tries < 200; tries++) {
      const s = world.scrubs[Math.floor(rng() * world.scrubs.length)];
      const d = Math.hypot(s.x - from.x, s.z - from.z);
      if (d < 30 || d > 60 || Math.hypot(s.x, s.z) > WORLD_RADIUS - 10) continue;
      best = { x: s.x, z: s.z };
      if (Math.abs(wrapAngle(headingTo(from.x, from.z, s.x, s.z) - away)) < 1.5) break;
    }
    if (!best) continue;
    away = headingTo(from.x, from.z, best.x, best.z);
    route.push(best);
    from = best;
  }
  const burrows = world.burrows.filter((b) => Math.hypot(b.x - from.x, b.z - from.z) > 20);
  const home = burrows[Math.floor(rng() * burrows.length)] ?? world.burrows[0];
  route.push({ x: home.x, z: home.z });

  return route;
}

/** Advances the rabbit one step. Returns which dog it has just swerved from (-1 if none) and whether it has reached the burrow. */
export function stepRabbit(r: RabbitState, dogs: readonly DogState[], time: number, rng: () => number, world: World, cfg: Config) {
  const c = cfg.rabbit;
  let near = dogs[0], dist = Infinity;
  for (const d of dogs) { const k = Math.hypot(d.x - r.x, d.z - r.z); if (k < dist) { dist = k; near = d; } }

  if (!r.running) {
    if (dist > c.boltDistance && time < c.boltDelay) return { dodgedFrom: -1, home: false };
    r.running = true;
    r.burst = c.burstTime;
    r.cooldown = 0.5;
  }

  let goal = r.route[r.leg];
  const last = r.leg === r.route.length - 1;
  const left = Math.hypot(goal.x - r.x, goal.z - r.z);
  if (last && left < 0.8) return { dodgedFrom: -1, home: true };
  if (!last && left < 4) goal = r.route[++r.leg];
  // If a dog is guarding the mouth of its burrow, it looks for another (twice at most).
  if (last && r.detours < 2 && left > 7 && dogs.some((d) => Math.hypot(d.x - goal.x, d.z - goal.z) < 6)) {
    const others = world.burrows.filter((b) => b.x !== goal.x || b.z !== goal.z);
    others.sort((a, b) => Math.hypot(a.x - r.x, a.z - r.z) - Math.hypot(b.x - r.x, b.z - r.z));
    if (others[0]) { goal = r.route[r.leg] = { x: others[0].x, z: others[0].z }; r.detours++; }
  }

  r.bolt = Math.max(0, r.bolt - STEP);
  r.burst = Math.max(0, r.burst - STEP);
  r.cooldown = Math.max(0, r.cooldown - STEP);
  r.dodge = Math.max(0, r.dodge - STEP);

  let dodgedFrom = -1;
  if (dist < c.dodgeDistance && r.cooldown === 0) {
    const angle = (c.dodgeMin + rng() * (c.dodgeMax - c.dodgeMin)) * DEG;
    const home = wrapAngle(headingTo(r.x, r.z, goal.x, goal.z) - r.heading);
    // The side opposite the dog; if it is right behind, whichever takes it closer to its destination.
    const side = wrapAngle(headingTo(r.x, r.z, near.x, near.z) - r.heading);
    let sign = Math.abs(Math.abs(side) - Math.PI) < 0.3 ? Math.sign(home) || 1 : -Math.sign(side) || 1;
    if (rng() < 0.2) sign = -sign; // sometimes it surprises
    if (pathBlocked(world, r.x, r.z, r.heading + sign * angle, 3, 0.25, 'tall')) sign = -sign;
    r.dodgeHeading = r.heading + sign * angle;
    r.dodge = c.dodgeHold;
    r.cooldown = c.dodgeCooldown;
    r.burst = c.burstTime;
    r.dodges++;
    dodgedFrom = dogs.indexOf(near);
  }

  let wanted = r.dodge > 0 ? r.dodgeHeading : headingTo(r.x, r.z, goal.x, goal.z);
  if (r.dodge === 0 && dist < 14) {
    // A dog between it and its destination: it goes round.
    const off = wrapAngle(headingTo(r.x, r.z, near.x, near.z) - wanted);
    if (Math.abs(off) < 0.9) wanted -= (Math.sign(off) || 1) * (0.9 - Math.abs(off) + 0.35);
  }
  const edge = Math.hypot(r.x, r.z);
  if (edge > WORLD_RADIUS - 6) wanted = headingTo(r.x, r.z, 0, 0);
  wanted = freeHeading(world, r.x, r.z, wanted, 4, 0.3, 'tall');
  const maxTurn = (r.dodge > 0 ? c.dodgeTurnRate : c.turnRate) * DEG * STEP;
  r.heading += Math.max(-maxTurn, Math.min(maxTurn, wrapAngle(wanted - r.heading)));

  r.inStream = world.inStream(r.x, r.z);
  let target = r.bolt > 0 ? c.flushSpeed : r.burst > 0 ? c.burstSpeed : c.speed;
  if (world.inScrub(r.x, r.z)) target *= 1 - c.scrubSlow;
  if (r.inStream) target *= 1 - cfg.terrain.streamSlow;
  r.speed += Math.max(-30 * STEP, Math.min(30 * STEP, target - r.speed));
  r.x -= Math.sin(r.heading) * r.speed * STEP;
  r.z -= Math.cos(r.heading) * r.speed * STEP;
  const body = { x: r.x, y: world.heightAt(r.x, r.z) + 0.8, z: r.z }; // it jumps low rocks and logs
  for (const o of world.obstaclesNear(r.x, r.z)) pushOut(body, o, world, 0.15);
  r.x = body.x; r.z = body.z;
  r.y = world.heightAt(r.x, r.z);
  return { dodgedFrom, home: false };
}
