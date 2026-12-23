import { createNoise, createRng } from './rng';

export type ScrubKind = 'bramble' | 'kermesOak';
export interface Scrub { kind: ScrubKind; x: number; z: number; r: number; h: number; rot: number }
export type ObstacleKind = 'rock' | 'lowRock' | 'log' | 'holmOak';
/** Low ones are climbed or jumped; tall ones are rounded. */
export const isLow = (o: { kind: ObstacleKind }) => o.kind === 'lowRock' || o.kind === 'log';
export interface Obstacle {
  kind: ObstacleKind;
  x: number; z: number;
  r: number; // collision radius
  h: number; // height above the ground; it is cleared if the dog is higher
  rot: number;
  halfLen: number; // logs only; 0 for the rest
}

export interface Burrow { x: number; z: number; rot: number }

export const WORLD_RADIUS = 95;
export const GRID_SIZE = 240;
export const GRID_SEGS = 192;
const CELL = GRID_SIZE / GRID_SEGS;
const HASH = 6;
export const STREAM_HALF_WIDTH = 2;
/** Metres from the centre at which you start. */
const START = 58;
/** Where the game starts, always facing the centre. `side`: 1, your packmate leaves to the left and your trail bends right; -1, the reverse. */
export interface Spawn { x: number; z: number; heading: number; side: 1 | -1 }

const smooth = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };

export class World {
  readonly heights = new Float32Array((GRID_SEGS + 1) ** 2);
  readonly scrubs: Scrub[] = [];
  readonly obstacles: Obstacle[] = [];
  readonly burrows: Burrow[] = [];
  readonly spawn: Spawn;
  private scrubHash = new Map<number, Scrub[]>();
  private obstacleHash = new Map<number, Obstacle[]>();
  private phaseA: number;
  private phaseB: number;

  constructor(readonly seed: number) {
    const rng = createRng(seed);
    this.phaseA = rng() * Math.PI * 2;
    this.phaseB = rng() * Math.PI * 2;
    this.spawn = this.chooseSpawn();
    this.buildHeights();
    this.placeObstacles(rng);
    this.placeBurrows();
    this.placeScrub(rng);
  }

  /** Any point on the edge, with room in front and behind without going into the stream. */
  private chooseSpawn(): Spawn {
    const rng = createRng(this.seed + 911), side = rng() < 0.5 ? 1 : -1;
    for (let tries = 0; tries < 200; tries++) {
      const heading = (rng() * 2 - 1) * Math.PI, spawn: Spawn = { x: Math.sin(heading) * START, z: Math.cos(heading) * START, heading, side };
      if (this.streamDistance(spawn.x, spawn.z) < 17) continue;
      const dry = (x: number, z: number) => { const p = this.fromSpawn(x, z, spawn); return this.streamDistance(p.x, p.z) > 6; };
      if ([-12, 0, 12].every((x) => [-14, -7, 0, 8, 15].every((z) => dry(x, z)))) return spawn;
    }
    return { x: 0, z: START, heading: 0, side };
  }

  /** From metres seen from the start (`x` to the right, `z` backwards) to their place in the scrubland. */
  fromSpawn(x: number, z: number, s = this.spawn) {
    const sin = Math.sin(s.heading), cos = Math.cos(s.heading);
    return { x: s.x + x * cos + z * sin, z: s.z - x * sin + z * cos };
  }

  /** The opposite of `fromSpawn`. */
  toSpawn(x: number, z: number) {
    const sin = Math.sin(this.spawn.heading), cos = Math.cos(this.spawn.heading), dx = x - this.spawn.x, dz = z - this.spawn.z;
    return { x: dx * cos - dz * sin, z: dx * sin + dz * cos };
  }

  /** The stream crosses the scrubland from west to east: z as a function of x. */
  streamZ(x: number) {
    return 14 * Math.sin(x * 0.03 + this.phaseA) + 5 * Math.sin(x * 0.085 + this.phaseB);
  }

  streamDistance(x: number, z: number) {
    const slope = (this.streamZ(x + 0.5) - this.streamZ(x - 0.5));
    return Math.abs(z - this.streamZ(x)) / Math.hypot(1, slope);
  }

  inStream(x: number, z: number) { return this.streamDistance(x, z) < STREAM_HALF_WIDTH; }

  /** Ground height, interpolated over the same triangles that are drawn. */
  heightAt(x: number, z: number) {
    const gx = Math.min(GRID_SEGS - 1e-4, Math.max(0, (x + GRID_SIZE / 2) / CELL));
    const gz = Math.min(GRID_SEGS - 1e-4, Math.max(0, (z + GRID_SIZE / 2) / CELL));
    const ix = Math.floor(gx), iz = Math.floor(gz);
    const fx = gx - ix, fz = gz - iz;
    const w = GRID_SEGS + 1;
    const a = this.heights[iz * w + ix], b = this.heights[iz * w + ix + 1];
    const c = this.heights[(iz + 1) * w + ix], d = this.heights[(iz + 1) * w + ix + 1];
    return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }

  inScrub(x: number, z: number) {
    for (const s of this.nearby(this.scrubHash, x, z)) {
      if (Math.hypot(x - s.x, z - s.z) < s.r * 0.85) return true;
    }
    return false;
  }

  /** Scrub taller than `height` (above sea level) at that point: it blocks the view. */
  scrubBlocks(x: number, height: number, z: number) {
    return this.nearby(this.scrubHash, x, z).some((s) => Math.hypot(x - s.x, z - s.z) < s.r * 0.8 && height < this.heightAt(s.x, s.z) + s.h * 0.85);
  }

  obstaclesNear(x: number, z: number) { return this.nearby(this.obstacleHash, x, z); }

  private buildHeights() {
    const noise = createNoise(this.seed);
    const base = (x: number, z: number) => noise(x / 45 + 50, z / 45 + 50) * 9 + noise(x / 16 + 90, z / 16 + 90) * 1.6;
    const w = GRID_SEGS + 1;
    for (let iz = 0; iz < w; iz++) {
      for (let ix = 0; ix < w; ix++) {
        const x = ix * CELL - GRID_SIZE / 2, z = iz * CELL - GRID_SIZE / 2;
        // The hills enclose the map; the stream cuts through them instead of climbing.
        const edge = Math.max(0, Math.hypot(x, z) - WORLD_RADIUS + 3);
        const natural = base(x, z) + edge * edge * 0.018;
        const bed = base(x, this.streamZ(x)) - 0.55;
        const k = 1 - smooth((this.streamDistance(x, z) - 2.4) / 6);
        this.heights[iz * w + ix] = natural + (bed - natural) * k;
      }
    }
  }

  private placeObstacles(rng: () => number) {
    const plan: [ObstacleKind, number][] = [['holmOak', 45], ['rock', 90], ['lowRock', 150], ['log', 70]];
    for (const [kind, count] of plan) {
      let placed = 0;
      for (let tries = 0; placed < count && tries < count * 30; tries++) {
        const angle = rng() * Math.PI * 2, dist = Math.sqrt(rng()) * (WORLD_RADIUS - 2);
        const x = Math.cos(angle) * dist, z = Math.sin(angle) * dist;
        const o: Obstacle = { kind, x, z, r: 0, h: 0, rot: rng() * Math.PI * 2, halfLen: 0 };
        if (kind === 'holmOak') { o.r = 0.3 + rng() * 0.15; o.h = 5; }
        if (kind === 'rock') { o.r = 0.7 + rng() * 1.1; o.h = o.r * (1 + rng() * 0.4) + 0.4; }
        if (kind === 'lowRock') { o.r = 0.35 + rng() * 0.35; o.h = 0.3 + rng() * 0.18; }
        if (kind === 'log') { o.r = 0.18 + rng() * 0.08; o.h = o.r * 2; o.halfLen = 1.3 + rng() * 1.2; }
        const size = o.r + o.halfLen;
        if (this.streamDistance(x, z) < STREAM_HALF_WIDTH + size + 0.8) continue;
        if (Math.hypot(x - this.spawn.x, z - this.spawn.z) < 7 + size) continue;
        if (this.obstacles.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + p.halfLen + size + 1.4)) continue;
        this.obstacles.push(o);
        this.insert(this.obstacleHash, o, size + 0.6);
        placed++;
      }
    }
  }

  private placeBurrows() {
    const rng = createRng(this.seed + 500);
    for (let tries = 0; this.burrows.length < 7 && tries < 2000; tries++) {
      const angle = rng() * Math.PI * 2, dist = 25 + rng() * 60;
      const x = Math.cos(angle) * dist, z = Math.sin(angle) * dist;
      if (this.streamDistance(x, z) < 7) continue;
      if (Math.hypot(x - this.spawn.x, z - this.spawn.z) < 25) continue;
      if (this.burrows.some((b) => Math.hypot(b.x - x, b.z - z) < 28)) continue;
      if (this.obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + o.halfLen + 1.8)) continue;
      this.burrows.push({ x, z, rot: rng() * Math.PI * 2 });
    }
  }

  /** The scrub is grouped in patches: between them there are corridors for cutting the corner. */
  private placeScrub(rng: () => number) {
    const patches = createNoise(this.seed + 77);
    for (let tries = 0; this.scrubs.length < 1500 && tries < 30000; tries++) {
      const angle = rng() * Math.PI * 2, dist = Math.sqrt(rng()) * (WORLD_RADIUS + 7);
      const x = Math.cos(angle) * dist, z = Math.sin(angle) * dist;
      const density = patches(x / 13 + 40, z / 13 + 40);
      const onEdge = dist > WORLD_RADIUS;
      if (!onEdge && rng() > smooth((density - 0.42) / 0.3) + 0.03) continue;
      const kind: ScrubKind = patches(x / 24 + 9, z / 24 + 9) > 0.5 ? 'bramble' : 'kermesOak';
      const r = kind === 'bramble' ? 0.9 + rng() * 0.9 : 0.6 + rng() * 0.6;
      const h = kind === 'bramble' ? 0.7 + rng() * 0.6 : 0.8 + rng() * 0.9;
      if (this.streamDistance(x, z) < STREAM_HALF_WIDTH + r * 0.8) continue;
      if (Math.hypot(x - this.spawn.x, z - this.spawn.z) < 6 + r) continue;
      if (this.burrows.some((b) => Math.hypot(b.x - x, b.z - z) < r + 1.2)) continue;
      if (this.nearby(this.scrubHash, x, z).some((s) => Math.hypot(s.x - x, s.z - z) < (s.r + r) * 0.6)) continue;
      const s = { kind, x, z, r, h, rot: rng() * Math.PI * 2 };
      this.scrubs.push(s);
      this.insert(this.scrubHash, s, r);
    }
  }

  private key(cx: number, cz: number) { return (cx + 500) * 1000 + cz + 500; }

  private insert<T extends { x: number; z: number }>(hash: Map<number, T[]>, item: T, reach: number) {
    for (let cx = Math.floor((item.x - reach) / HASH); cx <= Math.floor((item.x + reach) / HASH); cx++) {
      for (let cz = Math.floor((item.z - reach) / HASH); cz <= Math.floor((item.z + reach) / HASH); cz++) {
        const k = this.key(cx, cz);
        const list = hash.get(k);
        if (list) list.push(item); else hash.set(k, [item]);
      }
    }
  }

  private nearby<T>(hash: Map<number, T[]>, x: number, z: number): readonly T[] {
    return hash.get(this.key(Math.floor(x / HASH), Math.floor(z / HASH))) ?? [];
  }
}
