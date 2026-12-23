import type { Config } from '../config';
import { isLow, WORLD_RADIUS, type Obstacle, type World } from './world';

export const STEP = 1 / 60;
const DEG = Math.PI / 180;

export interface DogInput {
  turn: number; // -1 left, 1 right
  pace: number; // 0 still, 1 normal run, 2 full sprint
  jump: boolean; // only on the step in which it is pressed
}

export interface DogState {
  x: number; y: number; z: number;
  heading: number; // 0 faces -Z; grows to the left
  speed: number;
  turnRate: number;
  vy: number;
  airborne: boolean;
  breath: number;
  exhausted: boolean;
  effort: number; // 0 normal run, 1 full sprint
  inScrub: boolean;
  inStream: boolean;
  climb: number; // height of the log or low rock it is climbing
  hits: number; // collisions so far
  touching: boolean;
  sinceTouch: number; // seconds since the last brush
  detour: number; // turn caused by the obstacle, not by the player
  jumps: number;
}

export function createDog(world: World, cfg: Config, offset = 0): DogState {
  const { x, z } = world.fromSpawn(offset, 0);
  return {
    x, z, y: world.heightAt(x, z), heading: world.spawn.heading,
    speed: 0, turnRate: 0, vy: 0, airborne: false,
    breath: cfg.breath.max, exhausted: false, effort: 0,
    inScrub: false, inStream: false, climb: 0, hits: 0, touching: false, sinceTouch: 9, detour: 0, jumps: 0,
  };
}

/** Advances the dog by one fixed step. It knows nothing about screen or keyboard. */
export function stepDog(d: DogState, input: DogInput, world: World, cfg: Config) {
  const { dog, breath, jump, terrain } = cfg;
  const gravity = (8 * jump.height) / jump.airTime ** 2;

  if (input.jump && !d.airborne && d.breath >= breath.jumpCost) {
    d.airborne = true;
    d.vy = (gravity * jump.airTime) / 2;
    d.breath -= breath.jumpCost;
    d.jumps++;
  }

  const pace = Math.max(0, Math.min(2, input.pace));
  let maxTurn = dog.turnAir;

  // In the air speed is kept; the turn can only be partly corrected.
  if (!d.airborne) {
    d.inScrub = world.inScrub(d.x, d.z);
    d.inStream = world.inStream(d.x, d.z);
    d.effort = d.exhausted ? 0 : Math.max(0, pace - 1);

    if (d.effort > 0) {
      d.breath = Math.max(0, d.breath - d.effort * STEP); // half a sprint uses half as much
      if (d.breath === 0) d.exhausted = true;
    } else {
      d.breath = Math.min(breath.max, d.breath + (breath.max / breath.recoverTime) * STEP);
      if (d.breath >= breath.exhaustedUntil) d.exhausted = false;
    }

    const gait = Math.min(1, pace);
    let target = gait * dog.runSpeed + d.effort * (dog.sprintSpeed - dog.runSpeed);
    if (d.inScrub) target *= 1 - terrain.scrubSlow;
    if (d.inStream) target *= 1 - terrain.streamSlow;
    if (d.climb > 0.05) target *= 1 - terrain.climbSlow;
    const change = (target > d.speed ? dog.accel : dog.decel) * STEP;
    d.speed += Math.max(-change, Math.min(change, target - d.speed));

    maxTurn = dog.turnRun + d.effort * (dog.turnSprint - dog.turnRun) + (1 - gait) * (dog.turnSlow - dog.turnRun);
  } else {
    d.inScrub = d.inStream = false;
  }
  const wanted = -Math.max(-1, Math.min(1, input.turn)) * maxTurn * DEG;
  d.turnRate += (wanted - d.turnRate) * (1 - Math.exp(-dog.turnResponse * STEP));
  d.heading += d.turnRate * STEP;
  steerAround(d, input, world, cfg);

  d.x -= Math.sin(d.heading) * d.speed * STEP;
  d.z -= Math.cos(d.heading) * d.speed * STEP;
  slide(d, input, world, cfg);

  // Logs and low rocks never block: without jumping they are climbed, more slowly.
  let low = 0;
  for (const o of world.obstaclesNear(d.x, d.z)) if (isLow(o) && distanceTo(o, d.x, d.z) < o.r + dog.radius * 0.5) low = Math.max(low, o.h);
  const ground = world.heightAt(d.x, d.z);
  if (d.airborne) {
    d.climb = 0;
    d.y += d.vy * STEP - (gravity * STEP * STEP) / 2;
    d.vy -= gravity * STEP;
    const floor = ground + low;
    if (d.y <= floor && d.vy < 0) { d.airborne = false; d.vy = 0; d.y = floor; d.climb = low; }
    else if (d.y < floor) d.y = floor;
  } else {
    d.climb += (low - d.climb) * (1 - Math.exp(-20 * STEP));
    if (d.climb < 0.01) d.climb = 0;
    d.y = ground + d.climb;
  }
}

/**
 * A dog does not run into a holm oak: if it is going to hit, it moves aside a little earlier.
 * Once past, it returns to its heading, unless the player is already turning.
 */
function steerAround(d: DogState, input: DogInput, world: World, cfg: Config) {
  const steering = Math.abs(input.turn) > 0.2;
  if (steering) d.detour = 0;
  if (d.airborne || d.speed < 1) return;

  const fx = -Math.sin(d.heading), fz = -Math.cos(d.heading);
  const reach = d.speed * cfg.bump.ahead;
  let turn = 0, nearest = Infinity;
  for (const o of world.obstaclesNear(d.x + fx * reach, d.z + fz * reach)) {
    if (isLow(o)) continue;
    const dx = o.x - d.x, dz = o.z - d.z, wide = o.r + cfg.dog.radius + 0.05;
    const front = dx * fx + dz * fz, left = dx * fz - dz * fx; // left > 0: it is on the left
    const gap = Math.hypot(dx, dz) - wide;
    if (front <= 0 || gap > reach || Math.abs(left) >= wide || gap >= nearest) continue;
    nearest = gap;
    const away = Math.abs(left) > wide * 0.12 ? -Math.sign(left) : input.turn < 0 ? 1 : -1;
    const need = Math.asin(Math.min(1, wide / (gap + wide))) + away * Math.atan2(left, front);
    turn = away * Math.min(cfg.bump.aheadTurn * DEG * STEP, Math.max(0, need));
  }
  if (nearest === Infinity && !d.touching && !steering) {
    const back = cfg.bump.backTurn * DEG * STEP;
    turn = -Math.max(-back, Math.min(back, d.detour));
  }
  d.heading += turn;
  d.detour += turn;
}

/**
 * Collision with tall rocks, holm oaks and the edge of the scrubland. Instead of stopping dead,
 * the dog turns by itself until it rounds them: a glancing hit loses almost nothing.
 */
function slide(d: DogState, input: DogInput, world: World, cfg: Config) {
  const x = d.x, z = d.z;
  let touching = false;
  for (const o of world.obstaclesNear(d.x, d.z)) if (!isLow(o)) touching = pushOut(d, o, world, cfg.dog.radius) || touching;
  const edge = Math.hypot(d.x, d.z);
  if (edge > WORLD_RADIUS) { d.x *= WORLD_RADIUS / edge; d.z *= WORLD_RADIUS / edge; touching = true; }

  const px = d.x - x, pz = d.z - z, push = Math.hypot(px, pz);
  if (touching && push > 1e-6 && d.speed > 0.5) {
    const nx = px / push, nz = pz / push, fx = -Math.sin(d.heading), fz = -Math.cos(d.heading);
    const into = Math.max(0, -(fx * nx + fz * nz)); // 0 glancing, 1 head-on
    // When rounding, contact comes and goes: only the first counts as a hit.
    if (d.sinceTouch > 0.35) { d.speed *= 1 - cfg.bump.loss * into * into; d.hits++; }
    // Exactly head-on, it goes by which way the player is turning.
    const cross = nx * fz - nz * fx;
    const side = Math.abs(cross) > 0.08 ? Math.sign(cross) : input.turn < 0 ? 1 : -1;
    const along = Math.atan2(nz * side, -nx * side);
    const off = Math.atan2(Math.sin(along - d.heading), Math.cos(along - d.heading));
    const max = cfg.bump.slideTurn * DEG * STEP;
    const turn = Math.max(-max, Math.min(max, off));
    d.heading += turn;
    if (edge <= WORLD_RADIUS) d.detour += turn; // at the edge of the scrubland there is no heading to recover
    else d.detour = 0;
  }
  d.touching = touching;
  d.sinceTouch = touching ? 0 : d.sinceTouch + STEP;
}

/** Distance from the point to the centre of a rock or the axis of a log. */
export function distanceTo(o: Obstacle, x: number, z: number) {
  const c = closest(o, x, z);
  return Math.hypot(x - c.x, z - c.z);
}

function closest(o: Obstacle, x: number, z: number) {
  if (o.halfLen === 0) return { x: o.x, z: o.z };
  const ax = Math.cos(o.rot), az = -Math.sin(o.rot);
  const t = Math.max(-o.halfLen, Math.min(o.halfLen, (x - o.x) * ax + (z - o.z) * az));
  return { x: o.x + ax * t, z: o.z + az * t };
}

/** Pushes a round body out of an obstacle, unless it is passing over it. */
export function pushOut(d: { x: number; y: number; z: number }, o: Obstacle, world: World, radius: number) {
  const { x: cx, z: cz } = closest(o, d.x, d.z);
  const dx = d.x - cx, dz = d.z - cz;
  const dist = Math.hypot(dx, dz), min = o.r + radius;
  if (dist >= min) return false;
  if (d.y >= world.heightAt(cx, cz) + o.h - 0.05) return false; // passing over it
  const nx = dist > 1e-5 ? dx / dist : 1, nz = dist > 1e-5 ? dz / dist : 0;
  d.x = cx + nx * min;
  d.z = cz + nz * min;
  return true;
}
