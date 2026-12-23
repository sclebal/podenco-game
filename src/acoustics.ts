/**
 * How a sound arrives depending on where it is. Just maths, no WebAudio, so it can be tested.
 * The ear sits on the dog's head: distance is measured from there, not from the camera.
 */
import type { World } from './sim/world';

export interface Place { x: number; y: number; z: number }
/** Ear: position and which way it faces (horizontally, without tilt). */
export interface Ear extends Place { fx: number; fz: number }
/** `near`: m up to which it plays at full level; `rolloff`: 1 falls off as in the open air, less carries further. */
/** `air`: how much of the distance shows in the treble (1 if not given). */
export interface Falloff { near: number; rolloff: number; air?: number }

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

export const distance = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export const loudness = (d: number, f: Falloff) => (f.near / Math.max(d, f.near)) ** f.rolloff;

/** Air eats the treble first: it is the cue that best says "that is far away". Up close it removes nothing. */
export const airCutoff = (d: number) => clamp(20000 / (1 + (d / 10) ** 1.5), 900, 20000);

/** How much the echo weighs against the direct sound: almost nothing up close, a lot far away. */
export const echoShare = (d: number) => clamp((d - 3) / 90, 0, 0.5);

/**
 * 0 in front or beside, 1 right behind: stereo cannot tell behind from in front, so it is dimmed a little.
 * Not within 3 m: the packmate runs alongside and would lose its presence.
 */
export function behind(ear: Ear, at: Place) {
  const dx = at.x - ear.x, dz = at.z - ear.z, d = Math.hypot(dx, dz);
  return d < 3 ? 0 : Math.max(0, -(dx * ear.fx + dz * ear.fz) / d) * clamp((d - 3) / 7);
}

/** -1 left, 1 right. Anything very close is barely panned: in one ear only it would sound out of place. */
export function sideways(ear: Ear, at: Place) {
  const dx = at.x - ear.x, dz = at.z - ear.z, d = Math.hypot(dx, dz);
  return d < 0.01 ? 0 : (0.9 * (dz * ear.fx - dx * ear.fz)) / (d + 2);
}

/** 0 in plain sight; 1 with a whole hill in between. */
export function hidden(world: World, ear: Place, at: Place) {
  let deepest = 0;
  for (let i = 1; i < 10; i++) {
    const k = i / 10, x = ear.x + (at.x - ear.x) * k, z = ear.z + (at.z - ear.z) * k;
    deepest = Math.max(deepest, world.heightAt(x, z) - (ear.y + (at.y - ear.y) * k));
  }
  return clamp(deepest / 1.5);
}

export interface Surroundings {
  stream: Place & { d: number }; // the nearest point of the stream
  tree: (Place & { d: number }) | null; // the nearest holm oak canopy
  trees: number; // 0 open ground, 1 among holm oaks
  scrub: number; // 0 clear, 1 deep in the scrub
  exposure: number; // 0 in a hollow or under cover, 1 high up and exposed
  perches: Place[]; // canopies a bird can sing from
}

export function surroundings(world: World, x: number, z: number): Surroundings {
  const stream = { x, y: 0, z: world.streamZ(x), d: Math.abs(world.streamZ(x) - z) };
  for (let u = x - 24; u <= x + 24; u += 0.5) {
    const v = world.streamZ(u), d = Math.hypot(u - x, v - z);
    if (d < stream.d) { stream.x = u; stream.z = v; stream.d = d; }
  }
  stream.y = world.heightAt(stream.x, stream.z);
  let tree: Surroundings['tree'] = null, trees = 0, scrub = 0, ring = 0;
  const perches: Place[] = [];
  for (const o of world.obstacles) {
    if (o.kind !== 'holmOak') continue;
    const d = Math.hypot(o.x - x, o.z - z);
    trees += Math.max(0, 1 - d / 14);
    if (d > 45) continue;
    const top = { x: o.x, y: world.heightAt(o.x, o.z) + 3, z: o.z };
    if (d > 8) perches.push(top);
    if (d < 25 && (!tree || d < tree.d)) tree = { ...top, d };
  }
  for (const s of world.scrubs) scrub += Math.max(0, 1 - Math.max(0, Math.hypot(s.x - x, s.z - z) - s.r) / 4);
  for (let i = 0; i < 8; i++) ring += world.heightAt(x + Math.cos((i * Math.PI) / 4) * 18, z + Math.sin((i * Math.PI) / 4) * 18);
  trees = clamp(trees); scrub = clamp(scrub / 4);
  const exposure = clamp(0.5 + (world.heightAt(x, z) - ring / 8) / 3) * (1 - 0.5 * trees) * (1 - 0.3 * scrub);
  return { stream, tree, trees, scrub, exposure, perches };
}

/** Where each bark in a recording starts and how long it lasts, separated by silence. In seconds. */
export function takes(data: Float32Array, rate: number) {
  const step = Math.round(rate * 0.005), levels: number[] = [];
  for (let i = 0; i + step <= data.length; i += step) {
    let peak = 0;
    for (let j = i; j < i + step; j++) peak = Math.max(peak, Math.abs(data[j]));
    levels.push(peak);
  }
  const top = levels.reduce((a, b) => Math.max(a, b), 0), found: { start: number; length: number }[] = [];
  for (let i = 0; i < levels.length; i++) {
    if (levels[i] < top * 0.15) continue;
    let end = i;
    for (let k = i; k < levels.length && k - end < 14; k++) if (levels[k] > top * 0.05) end = k; // 70 ms of quiet: it is over
    // Under 40 ms it is a click; over 0.6 s, a howl or several overlapping barks.
    if (end - i >= 8 && end - i <= 120) found.push({ start: Math.max(0, i * 0.005 - 0.003), length: (end - i + 1) * 0.005 + 0.003 });
    i = end;
  }
  return found;
}
