import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { STEP } from '../src/sim/dog';
import { canSee, createHunt, explain, stepHunt, totalScore, type Hunt } from '../src/sim/hunt';
import { World } from '../src/sim/world';
import { createBot, createRival } from '../src/sim/bots';
import { Tracker } from '../src/sim/tracker';
import { play } from './balance';

const still = { turn: 0, pace: 0, jump: false };
const world = new World(1);
const run = (h: Hunt, s: number) => { for (let i = 0; i < s / STEP && !h.outcome; i++) stepHunt(h, [still], config); };

describe('rabbit', () => {
  it('there are plenty of burrows in every scrubland', () => {
    for (let seed = 1; seed <= 20; seed++) expect(new World(seed).burrows.length).toBeGreaterThanOrEqual(4);
  });
  it('the same start and the same commands repeat the exact game', () => {
    const a = play('follow', 5, config), b = play('follow', 5, config);
    expect([a.time, a.outcome, a.rabbit.x]).toEqual([b.time, b.outcome, b.rabbit.x]);
  });
  it('starts crouching, nearby and in sight, in different places', () => {
    const spots = new Set<string>();
    for (let s = 1; s <= 40; s++) {
      const h = createHunt(world, s, config);
      expect(h.distance).toBeGreaterThan(12);
      expect(h.distance).toBeLessThan(20);
      expect(h.rabbit.running).toBe(false);
      spots.add(`${h.rabbit.x.toFixed(1)},${h.rabbit.z.toFixed(1)}`);
    }
    expect(spots.size).toBe(40);
  });
  it('the scent wake expires and has a gap at each swerve', () => {
    const h = createHunt(world, 1, config);
    run(h, 6);
    h.dogs[0].x = h.rabbit.x + 2; h.dogs[0].z = h.rabbit.z;
    const before = h.rabbit.dodges;
    run(h, 0.8);
    expect(h.rabbit.dodges).toBe(before + 1);
    const gaps = h.trail.slice(1).map((p, i) => Math.hypot(p.x - h.trail[i].x, p.z - h.trail[i].z));
    expect(Math.max(...gaps)).toBeGreaterThan(1.5);
    run(h, 8);
    if (!h.outcome) expect(h.time - h.trail[0].t).toBeLessThanOrEqual(config.trail.life + STEP);
  });
  it('standing still ends in a lost trail or a burrow, with a cause', () => {
    for (let s = 1; s <= 10; s++) {
      const h = createHunt(world, s, config);
      run(h, 120);
      expect(['trail', 'burrow']).toContain(h.outcome?.kind);
      expect(explain(h).text.length).toBeGreaterThan(10);
    }
  });
  it('a bush between the two blocks the view', () => {
    const w = new World(1), h = createHunt(w, 1, config), d = h.dogs[0];
    w.heights.fill(0); w.obstaclesNear = () => [];
    w.scrubBlocks = () => false;
    Object.assign(d, { x: 0, y: 0, z: 0, heading: 0 });
    const r = { ...h.rabbit, x: 0, y: 0, z: -10 };
    expect(canSee(w, d, r, 50)).toBe(true);
    w.scrubBlocks = (_x, y, z) => z < -4 && z > -6 && y < 1;
    expect(canSee(w, d, r, 50)).toBe(false);
  });
});

describe('rival, points and records', () => {
  const full = (seed: number) => {
    const h = createHunt(world, seed, config, 1), me = createBot('follow'), rival = createRival(seed, config), t = new Tracker();
    while (!h.outcome && h.time < 180) { stepHunt(h, [me(h, config), rival(h, config)], config); t.step(h); }
    return { h, t };
  };
  it('with a rival, the same start is still repeatable', () => {
    const a = full(4).h, b = full(4).h;
    expect([a.time, a.outcome, totalScore(a)]).toEqual([b.time, b.outcome, totalScore(b)]);
  });
  it('the points match what happened', () => {
    for (let s = 1; s <= 20; s++) {
      const { h, t } = full(s);
      expect(h.score.dodges).toBe(t.dodges.filter((d) => d.mine).length * 10);
      expect(h.score.capture).toBe(h.outcome!.kind !== 'catch' ? 0 : h.outcome!.kind === 'catch' && (h.outcome as { dog: number }).dog === 0 ? 100 : 40);
      expect(t.dodges.length).toBe(h.rabbit.dodges);
    }
  });
  it('getting close does not score again until you move away', () => {
    const h = createHunt(world, 1, config), d = h.dogs[0];
    h.rabbit.running = true;
    const at = (dist: number) => { d.x = h.rabbit.x + dist; d.z = h.rabbit.z; stepHunt(h, [still], config); return h.score.approaches; };
    expect([at(5), at(5), at(8), at(5), at(14), at(5)]).toEqual([5, 5, 5, 5, 5, 10]);
  });
  it('whoever sees the rabbit barks, and more often up close', () => {
    const { h } = full(2);
    expect(h.barks[0]).toBeGreaterThan(3);
    expect(h.barks[1]).toBeGreaterThan(3);
    const quiet = createHunt(world, 1, config);
    quiet.sees[0] = false; quiet.tick = 1;
    stepHunt(quiet, [still], config);
    expect(quiet.barks[0]).toBe(0);
  });
});
