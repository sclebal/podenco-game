import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { makeRecord } from '../src/session';
import { STEP, type DogInput } from '../src/sim/dog';
import { createHunt, stepHunt, type Hunt } from '../src/sim/hunt';
import { cutAhead, enterable, OLD, searching } from '../src/sim/search';
import { createFullRival } from '../src/sim/searchBots';
import { headingTo } from '../src/sim/steer';
import { Tracker } from '../src/sim/tracker';
import { World } from '../src/sim/world';
import { measureSearch, playSearch } from './searchSim';

const worlds = Array.from({ length: 20 }, (_, i) => new World(i + 1));
const world = worlds[0];
const still: DogInput = { turn: 0, pace: 0, jump: false };
const jump: DogInput = { turn: 0, pace: 0, jump: true };
const start = (seed = 3, w = world) => createHunt(w, seed, config, 0, true);
const run = (h: Hunt, s: number, input = still) => { for (let i = 0; i < Math.round(s / STEP); i++) stepHunt(h, [input], config); };
const place = (h: Hunt, x: number, z: number) => { const d = h.dogs[0]; d.x = x; d.z = z; d.y = h.world.heightAt(x, z); };

/** Leaves the player 2 m from the bramble, facing it. */
function face(h: Hunt, site: number) {
  const p = h.search!.sites[site];
  place(h, p.x, p.z + p.r + 2);
  h.dogs[0].heading = headingTo(h.dogs[0].x, h.dogs[0].z, p.x, p.z);
}

describe('trail', () => {
  it('the same start repeats the same trail', () => {
    for (let seed = 1; seed <= 20; seed++) expect(start(seed).search).toEqual(start(seed).search);
  });
  it('two trails reach the bramble of the rabbit, ever fresher; the old one fades and does not get there', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const s = start(seed, worlds[seed % 20]).search!, den = s.sites[s.rabbitSite];
      for (const trail of [0, 1, OLD]) {
        const prints = s.stretches.filter((t) => t.trail === trail).flatMap((t) => t.prints);
        if (trail === OLD && !prints.length) continue;
        const end = prints[prints.length - 1], sign = trail === OLD ? -1 : 1;
        expect(prints.every((p, i) => !i || (p.fresh - prints[i - 1].fresh) * sign > 0)).toBe(true);
        const gap = Math.hypot(end.x - den.x, end.z - den.z);
        if (trail === OLD) expect(gap).toBeGreaterThan(6); else expect(gap).toBeLessThan(den.r + 4);
      }
    }
  });
  it('each scrubland has its own start: spread along the edge, facing the centre, and with trails on both sides', () => {
    const many = Array.from({ length: 99 }, (_, i) => new World(i + 1)), quarters = [0, 0, 0, 0];
    let right = 0;
    for (const w of many) {
      const { x, z, heading } = w.spawn, back = w.toSpawn(w.fromSpawn(3, -7).x, w.fromSpawn(3, -7).z);
      expect(back.x).toBeCloseTo(3); expect(back.z).toBeCloseTo(-7);
      expect(Math.hypot(x - Math.sin(heading) * Math.hypot(x, z), z - Math.cos(heading) * Math.hypot(x, z))).toBeLessThan(0.01);
      expect(w.streamDistance(x, z)).toBeGreaterThan(15);
      quarters[Math.floor(((heading + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 2))]++;
      const trail = start(w.seed, w).search!.stretches.filter((t) => t.trail === 0).flatMap((t) => t.prints).map((p) => w.toSpawn(p.x, p.z));
      if ((trail.find((p) => Math.hypot(p.x, p.z) > 20)?.x ?? 0) > 0) right++;
    }
    for (const n of quarters) expect(n).toBeGreaterThan(8);
    expect(right).toBeGreaterThan(30); expect(right).toBeLessThan(69);
  });
  it('almost every trail breaks twice or more', () => {
    let few = 0;
    for (let seed = 1; seed <= 100; seed++) if (start(seed, worlds[seed % 20]).search!.stretches.filter((t) => t.trail === 0).length < 3) few++;
    expect(few).toBeLessThan(10);
  });
  it('the next stretch goes unnoticed from the end of the previous one, but not when approaching', () => {
    const h = start(), s = h.search!, end = s.stretches[0].prints[s.stretches[0].prints.length - 1], next = s.stretches[1].prints[0];
    place(h, end.x, end.z);
    stepHunt(h, [still], config);
    expect(s.known[0][1]).toBe(false);
    place(h, next.x, next.z);
    stepHunt(h, [still], config);
    expect(s.known[0][1]).toBe(true);
    expect(s.recovered[0]).toBe(1);
  });
  it('whoever stays lost ends up smelling the next stretch', () => {
    const h = start(), end = h.search!.stretches[0].prints[h.search!.stretches[0].prints.length - 1];
    place(h, end.x, end.z);
    run(h, 25);
    expect(h.search!.known[0][1]).toBe(true);
  });
  it('at a break the scent pulls the nose, and more so the closer it is', () => {
    const h = start(), s = h.search!, prints = s.stretches[0].prints, end = prints[prints.length - 1], next = s.stretches[1].prints[0];
    const pull = () => cutAhead(s, 0, h.dogs[0], h.time, config)?.pull;
    place(h, end.x, end.z);
    stepHunt(h, [still], config);
    expect(pull()).toBe(0); // it is not needed yet while on the tracks
    const at = (k: number) => { place(h, end.x + (next.x - end.x) * k, end.z + (next.z - end.z) * k); stepHunt(h, [still], config); return pull()!; };
    const far = at(0.3), near = at(0.55);
    expect(far).toBeGreaterThan(0);
    expect(near).toBeGreaterThan(far);
  });
  it('the rabbit holds still during the search', () => {
    const h = start(), { x, z } = h.rabbit;
    run(h, 60);
    expect([h.rabbit.x, h.rabbit.z, h.rabbit.running, h.lostFor, h.outcome, h.trail.length]).toEqual([x, z, false, 0, null, 0]);
    expect(searching(h)).toBe(true);
  });
  it('an empty bramble is crossed in one jump, without staying inside', () => {
    const h = start(), s = h.search!, site = s.rabbitSite === 0 ? 1 : 0;
    face(h, site);
    stepHunt(h, [jump], config);
    expect(s.inside[0]?.site).toBe(site);
    run(h, config.jump.airTime + 0.05);
    expect(s.inside[0]).toBeNull();
    expect(enterable(s, site)).toBe(false);
    expect(s.entries).toEqual([{ t: 0, dog: 0, site, rabbit: false }]);
  });
  it('on entering that of the rabbit, it comes out on the opposite side, the dog barks and the chase begins', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const h = start(seed), s = h.search!, p = s.sites[s.rabbitSite];
      face(h, s.rabbitSite);
      stepHunt(h, [jump], config);
      run(h, 1);
      expect(searching(h)).toBe(false);
      expect(h.rabbit.running).toBe(true);
      expect(h.barks[0]).toBeGreaterThan(0);
      expect(h.outcome).toBeNull();
      expect(h.rabbit.z).toBeLessThan(p.z + 1);
    }
  });
  it('the rabbit shoots out of the bramble and gains a lead before it can swerve', () => {
    for (let seed = 1; seed <= 10; seed++) {
      let wet = false; // the stream slows it down, and it takes a while to recover
      const h = playSearch('fringe', seed, config, 240, (g) => {
        wet ||= g.rabbit.inStream;
        const since = g.time - g.search!.duration;
        if (searching(g) || since > config.rabbit.flushTime - 0.1 || since < 0.05) return;
        expect(g.rabbit.dodges).toBe(0);
        if (!wet) expect(g.rabbit.speed).toBeGreaterThan(config.rabbit.burstSpeed);
      });
      expect(searching(h)).toBe(false);
    }
  });
  it('the packmate finds the bramble, barks and goes in soon even if you are far away', () => {
    let called = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const h = createHunt(worlds[seed % 20], seed, config, 1, true), rival = createFullRival(seed, config), s = h.search!;
      while (searching(h) && h.time < 120) stepHunt(h, [still, rival(h, config)], config);
      expect(s.found).toBe(1);
      expect(s.mark).not.toBeNull();
      expect(h.barks[1]).toBeGreaterThan(1);
      expect(s.duration - s.mark!.t).toBeGreaterThan(config.search.markTime - 0.5);
      expect(s.duration - s.mark!.t).toBeLessThan(config.search.markTime + 3);
      called++;
    }
    expect(called).toBe(20);
  });
  it('the packmate does not know where the trail continues: until it reaches the specks, it does the same if they are moved', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const a = createHunt(world, seed, config, 1, true), b = createHunt(world, seed, config, 1, true), s = b.search!;
      const first = s.stretches.findIndex((t) => t.trail === 1);
      for (const t of s.stretches.slice(first + 1)) if (t.trail === 1) for (const p of t.prints) { p.x += 300; }
      const ra = createFullRival(seed, config), rb = createFullRival(seed, config);
      const land = a.search!.stretches[first + 1].prints[0], sees = config.search.fringe + config.search.fringeSee;
      for (let i = 0; i < 1200 && !a.search!.known[1][first + 1] && Math.hypot(a.dogs[1].x - land.x, a.dogs[1].z - land.z) > sees; i++) {
        const x = ra(a, config), y = rb(b, config);
        expect(y).toEqual(x);
        stepHunt(a, [still, x], config); stepHunt(b, [still, y], config);
      }
    }
  });
  it('the duration, the breaks passed and who flushed it are stored', () => {
    const h = playSearch('circle', 7, config), r = makeRecord(h, new Tracker(), 'collision', { tester: null, extra: false, camera: 'third', touch: true, fps: 60 });
    expect(r.search!.duration).toBeCloseTo(h.search!.duration, 1);
    expect(r.search!.first).toBe(h.search!.found === 0 ? 'me' : 'rival');
    expect(r.search!.recovered).toBe(h.search!.recovered[0]);
    expect(r.search!.entries.some((e) => e.rabbit)).toBe(true);
    expect(r.time).toBeCloseTo(h.time - h.search!.duration, 1);
  });
});

it('breaks matter: looking for specks usually beats the packmate, circling blindly sometimes does and going straight on almost never', () => {
  const [round, straight, nose, motes] = (['circle', 'straight', 'nose', 'fringe'] as const).map((p) => measureSearch(p, 200, config));
  console.table([round, straight, nose, motes]);
  for (const r of [round, straight, nose, motes]) { expect(r.endless).toBe(0); expect(r.unflushed).toBe(0); }
  expect(round.median).toBeGreaterThan(25);
  expect(round.median).toBeLessThan(50);
  // The packmate looks for specks too: going blind you rarely beat it; looking for them, it is an even match.
  expect(round.beforePackmate).toBeGreaterThan(12);
  expect(round.beforePackmate).toBeLessThan(50);
  expect(motes.beforePackmate).toBeGreaterThan(40);
  expect(motes.beforePackmate).toBeGreaterThan(round.beforePackmate * 1.5);
  expect(motes.beforePackmate).toBeLessThan(80);
  expect(straight.beforePackmate).toBeLessThan(20);
  // With the scent clue, nobody who follows it is left going round in circles.
  expect(nose.breakP90).toBeLessThan(round.breakP90);
}, 60_000);
