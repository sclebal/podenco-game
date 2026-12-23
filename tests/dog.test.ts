import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { stickToDog, stickToPace } from '../src/input';
import { createDog, stepDog, STEP, type DogInput, type DogState } from '../src/sim/dog';
import { World, WORLD_RADIUS, STREAM_HALF_WIDTH, type Obstacle } from '../src/sim/world';

const idle: DogInput = { turn: 0, pace: 1, jump: false };
const cfg = () => structuredClone(config);

const START = { x: 0, z: 58, heading: 0 };
/** A real scrubland, but empty and flat, to measure one thing at a time. */
function flat(obstacles: Obstacle[] = [], stream = false) {
  const w = new World(1);
  w.heights.fill(0);
  Object.assign(w.spawn, START);
  w.inScrub = () => false;
  w.inStream = stream ? (_x, z) => Math.abs(z) < STREAM_HALF_WIDTH : () => false;
  w.obstaclesNear = () => obstacles;
  return w;
}
function run(d: DogState, w: World, seconds: number, input: Partial<DogInput> = {}) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) stepDog(d, { ...idle, ...input }, w, config);
}
const obstacle = (o: Partial<Obstacle>): Obstacle => ({ kind: 'rock', x: 0, z: 0, r: 1, h: 2, rot: 0, halfLen: 0, ...o });

describe('scrubland', () => {
  it('the same seed gives the same scrubland and another seed gives a different one', () => {
    const a = new World(7), b = new World(7), c = new World(8);
    expect(a.scrubs).toEqual(b.scrubs);
    expect(a.obstacles).toEqual(b.obstacles);
    expect(a.scrubs).not.toEqual(c.scrubs);
  });
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('seed %i fills up, with a clear start and stream', (seed) => {
    const w = new World(seed);
    expect(w.scrubs.length).toBeGreaterThan(900);
    expect(w.obstacles.length).toBeGreaterThan(300);
    expect(w.streamDistance(w.spawn.x, w.spawn.z)).toBeGreaterThan(15);
    for (const o of w.obstacles) expect(w.inStream(o.x, o.z)).toBe(false);
  });
});

describe('dog', () => {
  it('reaches the expected speeds and the sprint lasts as long as stated', () => {
    const w = flat(), d = createDog(w, cfg());
    run(d, w, 2);
    expect(d.speed).toBeCloseTo(8.5);
    run(d, w, 2, { pace: 2 });
    expect(d.speed).toBeCloseTo(11.5);
    expect(d.breath).toBeCloseTo(5, 1);
    run(d, w, 5.1, { pace: 2 });
    expect(d.exhausted).toBe(true);
    run(d, w, 10);
    expect(d.breath).toBeCloseTo(7, 1);
  });
  it('turns right with positive turn, and less when sprinting', () => {
    const w = flat(), a = createDog(w, cfg()), b = createDog(w, cfg());
    run(a, w, 0.5, { turn: 1 });
    run(b, w, 0.5, { turn: 1, pace: 2 });
    expect(a.x).toBeGreaterThan(START.x);
    expect(Math.abs(a.heading)).toBeGreaterThan(Math.abs(b.heading) * 1.5);
  });
  it('speed and stamina use are progressive', () => {
    const speedAt = (pace: number) => { const w = flat(), d = createDog(w, cfg()); run(d, w, 2, { pace }); return d; };
    expect(speedAt(1.5).speed).toBeCloseTo(10);
    expect(speedAt(1.5).breath).toBeCloseTo(6, 1);
    expect(speedAt(0.5).speed).toBeCloseTo(4.25);
    expect(speedAt(0.5).breath).toBeCloseTo(7);
  });
  it('stops completely on release, also against a rock, and can turn while standing', () => {
    for (const w of [flat(), flat([obstacle({ z: START.z - 12, r: 2 })])]) {
      const d = createDog(w, cfg());
      run(d, w, 1.5);
      run(d, w, 1, { pace: 0 });
      expect(d.speed).toBe(0);
      const { x, z, heading } = d;
      run(d, w, 1, { pace: 0, turn: 1 });
      expect(Math.hypot(d.x - x, d.z - z)).toBeLessThan(0.01);
      expect(d.heading).toBeLessThan(heading - 2);
    }
  });
  it('outside the inner circle it sprints more the further out, but not sideways or backwards', () => {
    expect(stickToDog(0, 0.55).pace).toBe(1);
    expect(stickToDog(0, 0.7).pace).toBeCloseTo(1.25);
    expect(stickToDog(0, 0.9).pace).toBeCloseTo(1.75);
    expect(stickToDog(0, 1).pace).toBeCloseTo(2);
    expect(stickToDog(0.8, 0.45)).toEqual({ turn: 1, pace: expect.closeTo(0.98, 1) });
    expect(stickToDog(1, 0).pace).toBe(0);
    expect(stickToDog(0, -1).pace).toBe(0);
  });
  it('the joystick goes from still to sprint without sudden jumps', () => {
    expect([0, 0.6, 1].map(stickToPace)).toEqual([0, 1, 2]);
    for (let y = 0.13; y < 1; y += 0.01) expect(stickToPace(y + 0.01) - stickToPace(y)).toBeLessThan(0.05);
  });
  it('the jump curves towards the turn, less than on the ground', () => {
    const turned = (jump: boolean) => {
      const w = flat(), d = createDog(w, cfg());
      run(d, w, 1);
      stepDog(d, { ...idle, turn: 1, jump }, w, config);
      run(d, w, 0.6, { turn: 1 });
      return { angle: Math.abs(d.heading), x: d.x };
    };
    expect(turned(true).x).toBeGreaterThan(1);
    expect(turned(true).angle).toBeLessThan(turned(false).angle * 0.65);
  });
  it('jumps 0.9 m for 0.7 s and goes straight when not turning', () => {
    const w = flat(), d = createDog(w, cfg());
    run(d, w, 1);
    stepDog(d, { ...idle, jump: true }, w, config);
    const heading = d.heading;
    let top = 0, steps = 1;
    while (d.airborne && steps < 200) { stepDog(d, idle, w, config); top = Math.max(top, d.y); steps++; if (d.airborne) expect(d.heading).toBe(heading); }
    expect(top).toBeCloseTo(0.9, 1);
    expect(steps * STEP).toBeCloseTo(0.7, 1);
  });
  it('does not jump without enough stamina', () => {
    const w = flat(), d = createDog(w, cfg());
    d.breath = 0.5;
    stepDog(d, { ...idle, jump: true }, w, config);
    expect(d.airborne).toBe(false);
  });
  it('jumping the stream avoids the slowdown; crossing it on foot does not', () => {
    const minSpeed = (jump: boolean) => {
      const w = flat([], true), d = createDog(w, cfg());
      d.z = 12; d.speed = 8.5;
      let min = 99;
      while (d.z > -8) { stepDog(d, { ...idle, jump: jump && d.z < 2.9 && d.z > 2.5 }, w, config); min = Math.min(min, d.speed); }
      return min;
    };
    expect(minSpeed(true)).toBeCloseTo(8.5);
    expect(minSpeed(false)).toBeLessThan(5);
  });
  const cross = (o: Obstacle, jump: boolean, x = 0, turn = 0) => {
    const w = flat([o]), d = createDog(w, cfg());
    d.x = x; d.z = 10; d.speed = 8.5;
    let min = 99;
    for (let i = 0; i < 150; i++) { stepDog(d, { ...idle, turn, jump: jump && d.z < 2.4 && d.z > 1 }, w, config); min = Math.min(min, d.speed); }
    return { x: d.x, z: d.z, min, end: d.speed, hits: d.hits };
  };
  it('a log is climbed with a slowdown and jumped without one, but never blocks', () => {
    const log = obstacle({ kind: 'log', r: 0.25, h: 0.5, halfLen: 2 });
    expect(cross(log, true).min).toBeCloseTo(8.5);
    expect(cross(log, false).min).toBeLessThan(7.5);
    expect(cross(log, false).z).toBeLessThan(-5);
    expect(cross(log, false).hits).toBe(0);
  });
  it('a tall rock is dodged automatically, without slowing, and then the heading is recovered', () => {
    for (const side of [-0.6, -0.01, 0.01, 0.6]) {
      const w = flat([obstacle({})]), d = createDog(w, cfg());
      Object.assign(d, { x: side, z: 8, speed: 8.5 });
      let min = Infinity, widest = 0;
      for (let i = 0; i < 150; i++) { stepDog(d, idle, w, config); min = Math.min(min, d.speed); widest = Math.max(widest, Math.abs(d.x)); }
      expect(min).toBeGreaterThan(8);
      expect(widest).toBeGreaterThan(1);
      expect(d.z).toBeLessThan(-8);
      expect(d.heading).toBeCloseTo(0, 1);
    }
  });
  it('if the player turns after dodging, the player is in charge', () => {
    const w = flat([obstacle({})]), d = createDog(w, cfg());
    Object.assign(d, { x: 0.3, z: 6, speed: 8.5 });
    while (d.z > 1.4) stepDog(d, idle, w, config);
    stepDog(d, { ...idle, turn: 1 }, w, config);
    expect(Math.abs(d.detour)).toBeLessThan(0.1);
    run(d, w, 1, { turn: 1 });
    expect(d.heading).toBeLessThan(-1.5);
  });
  it('if it still hits head-on, it slows down only once', () => {
    const c = cfg(); c.bump.aheadTurn = 0;
    const w = flat([obstacle({})]), d = createDog(w, c);
    Object.assign(d, { x: 0.05, z: 5, speed: 8.5 });
    let min = Infinity;
    for (let i = 0; i < 120; i++) { stepDog(d, idle, w, c); min = Math.min(min, d.speed); }
    expect(d.hits).toBe(1);
    expect(min).toBeGreaterThan(4);
    expect(min).toBeLessThan(7);
  });
  it.each([1, 2, 3])('running at random through scrubland %i it never leaves it or breaks', (seed) => {
    const w = new World(seed), d = createDog(w, cfg());
    for (let i = 0; i < 60 * 120; i++) {
      stepDog(d, { turn: Math.sin(i / 47 + seed) * Math.sin(i / 131), pace: 1 + Math.sin(i / 90), jump: i % 170 === 0 }, w, config);
      expect(Number.isFinite(d.x + d.y + d.z + d.speed)).toBe(true);
      expect(Math.hypot(d.x, d.z)).toBeLessThanOrEqual(WORLD_RADIUS + 0.01);
      expect(d.y).toBeGreaterThanOrEqual(w.heightAt(d.x, d.z) - 0.001);
    }
  });
});
