import * as THREE from 'three';
import type { HunterPose } from './render/painted/hunter';
import type { DogState } from './sim/dog';
import { type World } from './sim/world';
import { t } from './i18n';

/** Where the hunter waits at the start of any game, seen from the start (`World.fromSpawn`). */
export const HUNTER = { x: -3.5, z: 1 };

/** The three shots of the introduction, in seconds: from above, the hunter and the turn round the dog. */
const HIGH = 4.4, SPEECH = 9, FACE = 10.8, END = 13.4;
/** What the hunter says. Each line has its recording in `assets/voice`: `es-1.mp3`, `en-1.mp3`… */
export interface Line { take: number; from: number; to: number; text: string }
const LINES: Line[] = [
  { take: 1, from: 0.7, to: HIGH - 0.1, text: t('Come on, boys! There’s a rabbit around here.') },
  { take: 2, from: HIGH + 0.4, to: SPEECH - 0.1, text: t('Search the brambles: that’s where it hides.') },
  { take: 3, from: SPEECH + 0.1, to: END - 0.2, text: t('And follow the tracks on the ground. Go get it!') },
];
/** Black cinema bars, as fractions of the screen height. They open at the end, as the camera reaches the game's. */
const TOP = 0.09, BOTTOM = 0.17, TEXT = 58 /* px the subtitle needs */, OPEN = 1.3;
/** On the title screen the rabbit goes back and forth between three brambles behind the dogs. In seconds and metres. */
const HIDE = 2.2, SIT = 1.1, RUN = 3.4, RUSTLE = 0.45, THICKET = 0.8;
/** A bramble that is only there for the title screen. `shake`: how much it leans as the rabbit goes in or out. */
export interface Thicket { x: number; z: number; r: number; tall: number; rot: number; shake: number }
export interface Hare { x: number; z: number; y: number; heading: number; speed: number; running: boolean; hidden: boolean }
const WALK = 6; // how long they take to reach their place
const smooth = (v: number) => { const c = Math.min(1, Math.max(0, v)); return c * c * (3 - 2 * c); };
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Moves at a steady pace and brakes over the last fifth. Returns the part covered and the speed. */
function arrive(time: number) {
  const u = Math.min(1, time / WALK), brake = 0.2, v = 1 / (1 - brake / 2);
  if (u < 1 - brake) return { part: v * u, speed: v / WALK };
  const left = (1 - u) / brake;
  return { part: 1 - (v * brake * left * left) / 2, speed: (v * left) / WALK };
}

/**
 * Title screen and introduction: they place the characters and the camera without touching the game, which waits without advancing.
 * Everything is in metres seen from the start and converted to the scrubland at the end: that way it works for any of them.
 */
export class Stage {
  playing = false; // false: title screen
  time = 0;
  private slant: number;
  private look = new THREE.Vector3();
  private from = new THREE.Vector3();
  private to = new THREE.Vector3();
  private homes: { x: number; z: number }[];
  private spots: { x: number; z: number }[];
  readonly thickets: Thicket[];

  constructor(private world: World, dogs: readonly { x: number; z: number }[]) {
    this.homes = dogs.map((d) => world.toSpawn(d.x, d.z));
    const homes = this.homes;
    // They come in from wherever there are fewer stones and bushes to cross.
    let best = Infinity;
    this.slant = 0;
    for (const s of [0, 0.15, -0.15, 0.3, -0.3, 0.45, -0.45, 0.6, -0.6]) {
      let hits = Math.abs(s);
      for (const [p, far] of [...homes.map((h) => [h, 13] as const), [HUNTER, 8] as const]) for (let d = 5; d <= far; d += 0.5) {
        const { x, z } = world.fromSpawn(p.x + s * d, p.z + d);
        if (world.inScrub(x, z)) hits += 1;
        for (const o of world.obstaclesNear(x, z)) if (Math.hypot(o.x - x, o.z - z) < o.r + o.halfLen + 0.4) hits += 2;
      }
      if (hits < best) { best = hits; this.slant = s; }
    }
    // The first two fall on ground that is always clear; the third looks for a gap among the stones.
    const near = { x: -4.2, z: 5 };
    let least = Infinity, third = { x: -8, z: 4.4 };
    for (const x of [-8, -7.4, -8.6]) for (const z of [4.4, 5.2, 3.6, 6]) {
      let hits = 0;
      for (let k = 0.2; k <= 1; k += 0.1) {
        const p = world.fromSpawn(lerp(near.x, x, k), lerp(near.z, z, k)), wide = k > 0.85 ? THICKET : 0.3;
        if (world.inScrub(p.x, p.z)) hits += 1;
        for (const o of world.obstaclesNear(p.x, p.z)) if (Math.hypot(o.x - p.x, o.z - p.z) < o.r + o.halfLen + wide) hits += 2;
      }
      if (hits < least) { least = hits; third = { x, z }; }
    }
    this.spots = [{ x: 0.3, z: 4.6 }, near, third];
    this.thickets = this.spots.map((s, i) => ({ ...world.fromSpawn(s.x, s.z), r: THICKET, tall: 0.75, rot: i * 2.1, shake: 0 }));
  }

  get done() { return this.playing && this.time >= END; }
  start() { this.playing = true; this.time = 0; }

  /** What the hunter is saying at this moment. */
  get line(): Line | null {
    return (this.playing && LINES.find((l) => this.time > l.from && this.time < l.to)) || null;
  }

  /** Height of each bar right now. The page paints them and the camera frames within what they leave visible. */
  bars(height: number) {
    const on = this.playing ? 1 - smooth((this.time - END + OPEN) / OPEN) : 0;
    return { top: TOP * on, bottom: Math.max(BOTTOM, TEXT / height) * on };
  }

  private height(x: number, z: number) { const p = this.world.fromSpawn(x, z); return this.world.heightAt(p.x, p.z); }

  private walk(home: { x: number; z: number }, far: number) {
    const { part, speed } = this.playing ? arrive(this.time) : { part: 1, speed: 0 }, left = far * (1 - part);
    const x = home.x + this.slant * left, z = home.z + left;
    // On arrival it straightens towards the scrubland.
    const heading = -Math.atan2(-this.slant, 1) * smooth(left / 2);
    return { x, z, y: this.height(x, z), heading, speed: speed * far * Math.hypot(1, this.slant), walked: far * part };
  }

  /** The real dog, borrowed for the scene. */
  dog(d: DogState, i: number): DogState {
    // On the title screen the packmate is always next to the hunter, to leave room for the menu.
    const home = this.homes[i], { x, y, z, heading, speed } = this.walk(this.playing ? home : { x: -Math.abs(home.x), z: home.z }, i ? 14 : 12.5);
    return { ...d, ...this.world.fromSpawn(x, z), y, heading: heading + this.world.spawn.heading, speed, effort: 0 };
  }

  hunter(): HunterPose {
    const { x, y, z, heading, speed, walked } = this.walk(HUNTER, 8);
    const s = this.time;
    return { ...this.world.fromSpawn(x, z), y, heading: heading + this.world.spawn.heading, walked, walking: Math.min(1, speed / 0.8), pointing: this.playing ? smooth((s - WALK + 0.2) / 0.6) * (1 - smooth((s - SPEECH - 0.5) / 0.8)) : 0 };
  }

  /** The rabbit of the title screen: it waits hidden, dashes to the next bramble and on the way it sits up to look around. */
  hare(): Hare {
    const s = this.spots, legs = [[0, 1, 0.36], [1, 2, 0.4], [2, 1, 0.6], [1, 0, 0.64]].map(([a, b, rest]) => { // it stops where neither the dog nor the hunter covers it
      const length = Math.hypot(s[b].x - s[a].x, s[b].z - s[a].z);
      return { a, b, length, rest, first: (length * rest) / RUN, last: (length * (1 - rest)) / RUN, all: HIDE + SIT + length / RUN };
    });
    let left = (this.time + HIDE - 0.6) % legs.reduce((sum, l) => sum + l.all, 0); // it soon shows itself
    const leg = legs.find((l) => { if (left < l.all) return true; left -= l.all; return false; }) ?? legs[0];
    const { a, b, length, rest, first, last } = leg, run = left - HIDE, second = run > first + SIT, end = first + SIT + last;
    const u = Math.min(1, Math.max(0, second ? (run - first - SIT) / last : run / first)), part = second ? rest + (1 - rest) * smooth(u) : rest * smooth(u);
    const speed = RUN * 6 * u * (1 - u), gone = part * length;
    this.thickets.forEach((t, i) => {
      const stir = Math.max(i === a ? 1 - Math.abs(run) / RUSTLE : 0, i === b ? 1 - Math.abs(run - end + 0.2) / RUSTLE : 0, 0);
      t.shake = Math.sin(this.time * 38) * 0.09 * stir;
    });
    const x = lerp(s[a].x, s[b].x, part), z = lerp(s[a].z, s[b].z, part);
    const heading = Math.atan2(s[a].x - s[b].x, s[a].z - s[b].z) + this.world.spawn.heading;
    return { ...this.world.fromSpawn(x, z), y: this.height(x, z), heading, speed, running: true, hidden: Math.min(gone, length - gone) < THICKET * 0.6 };
  }

  /** `cam` arrives placed as in the game, so that the last shot ends exactly there. */
  shoot(cam: THREE.PerspectiveCamera, height: number) {
    const ground = this.height(0, 0), s = this.time, home = this.homes[0];
    let fov = 45;
    const turn = this.world.spawn.heading, up = THREE.Object3D.DEFAULT_UP;
    cam.getWorldDirection(this.look).applyAxisAngle(up, -turn);
    const here = this.world.toSpawn(cam.position.x, cam.position.z);
    cam.position.x = here.x; cam.position.z = here.z;
    if (!this.playing) {
      const drift = Math.sin(s * 0.12);
      cam.position.set(2.6 + drift * 0.5, 0, -4.6);
      cam.position.y = Math.max(ground + 0.75, this.height(cam.position.x, cam.position.z) + 0.6);
      // In landscape they are on the right, with room for the menu; in portrait, at the bottom.
      if (cam.aspect > 1) this.look.set(Math.min(1.2, 1.2 + (cam.aspect - 2.24) * 2.3), ground + 1.15, 1);
      else { this.look.set(-1.9, ground + 2.6, 1); fov = 66; }
    } else if (s < HIGH) {
      // Almost vertical at first; it comes down and tilts until it shows the scrubland ahead.
      const k = smooth(s / HIGH), group = this.walk(home, 10);
      cam.position.set(this.slant * 6 * (1 - k), ground + lerp(17, 8.5, k), group.z + lerp(3.5, 9.5, k));
      this.look.set(-0.8 + this.slant * 5 * (1 - k), ground, group.z - lerp(0, 3.5, k));
      fov = 50;
    } else if (s < SPEECH) {
      const k = smooth((s - HIGH) / (SPEECH - HIGH));
      cam.position.set(0.6 - k * 0.5, 0, -4.2 + k * 0.7);
      cam.position.y = Math.max(ground + 0.95, this.height(cam.position.x, cam.position.z) + 0.6);
      this.look.set(HUNTER.x + 1.5, ground + 0.9, HUNTER.z);
      fov = 42;
    } else {
      // The dog's face and half a turn round until it is behind, where the game is played. It starts from where nobody
      // is cut off at the edge: from the hunter's side if the two are together; from the front if the dog is in between.
      const face = Math.PI + (this.homes[1]?.x > 0 ? 0.05 : 0.4);
      const k = smooth((s - FACE) / (END - FACE)), y = this.height(home.x, home.z);
      this.to.copy(cam.position);
      let last = cam.fov;
      if (this.to.z < home.z) {
        // The game is played from her eyes: the turn ends behind and cuts from there.
        this.to.set(home.x, y + 1.7, home.z + 3.4);
        this.look.set(0, -0.25, -1).normalize();
        last = 55;
      }
      const reach = Math.max(1, Math.hypot(this.to.x - home.x, this.to.z - home.z));
      const aim = this.look.multiplyScalar(reach).add(this.to), end = Math.atan2(this.to.x - home.x, this.to.z - home.z);
      const close = 1.6 - 0.2 * smooth((s - SPEECH) / (FACE - SPEECH));
      const angle = lerp(face, end, k), far = lerp(close, reach, k * k);
      this.from.set(home.x, y + 0.72, home.z - 0.35);
      fov = lerp(30, last, k);
      cam.position.set(home.x + Math.sin(angle) * far, 0, home.z - 0.35 * (1 - k) + Math.cos(angle) * far);
      cam.position.y = Math.max(lerp(y + 0.78, this.to.y, k), this.height(cam.position.x, cam.position.z) + 0.4);
      this.look.lerpVectors(this.from, aim, k);
    }
    const eye = this.world.fromSpawn(cam.position.x, cam.position.z), aim = this.world.fromSpawn(this.look.x, this.look.z);
    cam.position.x = eye.x; cam.position.z = eye.z;
    cam.lookAt(aim.x, this.look.y, aim.z);
    // The whole shot fits between the bars: the field of view opens and the centre rises to the middle of what is visible.
    const { top, bottom } = this.bars(height), rad = Math.PI / 360;
    cam.fov = Math.atan(Math.tan(fov * rad) / (1 - top - bottom)) / rad;
    cam.setViewOffset(cam.aspect, 1, 0, (bottom - top) / 2, cam.aspect, 1); // the first value is the aspect ratio: it is replaced by the one given
    cam.updateMatrixWorld();
  }
}
