import { describe, expect, it } from 'vitest';
import { airCutoff, behind, echoShare, hidden, loudness, sideways, surroundings, takes } from '../src/acoustics';
import { config } from '../src/config';
import { World } from '../src/sim/world';

const db = (d: number) => 20 * Math.log10(loudness(d, config.sound));
const ear = { x: 0, y: 0, z: 0, fx: 0, fz: -1 };

describe('sound by distance', () => {
  it('plays in full up close, clearly less at 15 m and is still audible at 60 m', () => {
    expect(db(2)).toBe(0);
    expect(db(15)).toBeLessThan(-9);
    expect(db(60)).toBeLessThan(db(15) - 6);
    expect(db(60)).toBeGreaterThan(-24);
  });
  it('distant sounds lose treble and gain echo', () => {
    for (const [near, far] of [[2, 5], [5, 15], [15, 30], [30, 60]]) {
      expect(airCutoff(far)).toBeLessThan(airCutoff(near));
      expect(echoShare(far)).toBeGreaterThan(echoShare(near));
    }
    expect(echoShare(2)).toBe(0);
  });
  it('only dims what is behind', () => {
    expect(behind(ear, { x: 0, y: 0, z: 10 })).toBe(1);
    expect(behind(ear, { x: 0, y: 0, z: -10 })).toBe(0);
    expect(behind(ear, { x: 10, y: 0, z: 0 })).toBe(0);
    expect(behind(ear, { x: 0, y: 0, z: 2 })).toBe(0); // the packmate right at your back is not dimmed
  });
  it('nearby sounds keep their treble and are barely panned', () => {
    expect(airCutoff(2)).toBeGreaterThan(16000);
    expect(sideways(ear, { x: 1, y: 0, z: 0 })).toBeCloseTo(0.3);
    expect(sideways(ear, { x: -30, y: 0, z: 0 })).toBeLessThan(-0.8);
    expect(sideways({ ...ear, fx: 1, fz: 0 }, { x: 0, y: 0, z: 30 })).toBeGreaterThan(0.8); // facing east, south is on the right
  });
  it('finds the barks in any recording', () => {
    const rate = 1000, data = new Float32Array(2000);
    for (const [from, to] of [[100, 250], [900, 1100], [1500, 1510]]) for (let i = from; i < to; i++) data[i] = i % 2 ? 0.8 : -0.8;
    const found = takes(data, rate); // the third one is a click
    expect(found.map((f) => Math.round(f.start * 10) / 10)).toEqual([0.1, 0.9]);
    expect(found[1].length).toBeCloseTo(0.2, 1);
  });
});

describe('what surrounds the dog', () => {
  const world = new World(1);
  it('the stream sounds from its nearest bank', () => {
    const { stream } = surroundings(world, 10, world.streamZ(10) + 12);
    expect(stream.z).toBeCloseTo(world.streamZ(stream.x));
    expect(stream.d).toBeLessThanOrEqual(12);
    expect(stream.d).toBeCloseTo(Math.hypot(stream.x - 10, stream.z - world.streamZ(10) - 12));
  });
  it('there are leaves next to a holm oak, and the wind blows differently depending on the place', () => {
    const oak = world.obstacles.find((o) => o.kind === 'holmOak')!;
    const here = surroundings(world, oak.x + 1, oak.z);
    expect(here.tree!.d).toBeCloseTo(1);
    expect(here.trees).toBeGreaterThan(0.8);
    const winds: number[] = [];
    for (let x = -60; x <= 60; x += 10) for (let z = -60; z <= 60; z += 10) winds.push(surroundings(world, x, z).exposure);
    expect(Math.max(...winds) - Math.min(...winds)).toBeGreaterThan(0.6);
  });
  it('a hill in between muffles, open ground does not', () => {
    const flat = { heightAt: () => 0 } as unknown as World, hill = { heightAt: (x: number) => (Math.abs(x - 10) < 3 ? 4 : 0) } as unknown as World;
    const from = { x: 0, y: 0.5, z: 0 }, to = { x: 20, y: 0.6, z: 0 };
    expect(hidden(flat, from, to)).toBe(0);
    expect(hidden(hill, from, to)).toBe(1);
  });
});
