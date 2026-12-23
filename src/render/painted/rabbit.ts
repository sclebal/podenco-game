import * as THREE from 'three';
import type { RabbitState } from '../../sim/rabbit';
import type { World } from '../../sim/world';
import { toon } from './style';
import { blob, flat, mix, noise, outline, polygonise, ramp, rgb, shadowMaterial, type Part, type V3 } from './mesh';

/** A wild rabbit sitting on its hocks. Faces -Z. */
const PARTS: Part[] = [];
const part = (a: V3, b: V3, ra: number, rb: number, k = 0.03, flat_ = 1) => PARTS.push({ a, b, ra, rb, bone: '', k, flat: flat_ });
part([0, 0.135, 0.08], [0, 0.155, 0.0], 0.105, 0.088, 0.05, 1.12);
part([0, 0.14, 0.0], [0, 0.17, -0.09], 0.08, 0.062, 0.05, 1.05);
part([0, 0.19, -0.09], [0, 0.245, -0.15], 0.055, 0.048, 0.04);
part([0, 0.268, -0.165], [0, 0.265, -0.19], 0.062, 0.052, 0.025, 0.95);
part([0, 0.255, -0.2], [0, 0.238, -0.245], 0.042, 0.025, 0.025);
for (const s of [-1, 1]) {
  part([s * 0.03, 0.247, -0.195], [s * 0.022, 0.243, -0.22], 0.028, 0.022, 0.018);
  part([s * 0.062, 0.095, 0.085], [s * 0.075, 0.075, 0.035], 0.062, 0.046, 0.025);
  part([s * 0.075, 0.026, 0.1], [s * 0.07, 0.02, -0.03], 0.024, 0.019, 0.015);
  part([s * 0.036, 0.13, -0.1], [s * 0.038, 0.03, -0.135], 0.026, 0.017, 0.022);
  part([s * 0.038, 0.02, -0.135], [s * 0.039, 0.016, -0.165], 0.019, 0.016, 0.012);
}

const COAT = rgb(0x9a7a56), BACK = rgb(0x6b5540), NAPE = rgb(0xc07a3c), PALE = rgb(0xf0e3cb), INNER = rgb(0xd69a88), TIP = rgb(0x3a2a22);

function buildBody() {
  const { pos, nor, index } = polygonise(PARTS, 0.0085, [-0.16, -0.02, -0.3], [0.16, 0.36, 0.22]);
  const colors: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    const [x, y, z] = pos.slice(i, i + 3), ny = nor[i + 1], wob = noise(x * 45, y * 45, z * 45) - 0.5;
    let c = mix(COAT, BACK, ramp(0.2, 0.9, ny) * ramp(0.12, 0.2, y) * 0.8);
    c = mix(c, NAPE, ramp(0.055, 0.02, Math.hypot(x, y - 0.29, z + 0.12) + wob * 0.03));
    c = mix(c, PALE, Math.max(ramp(-0.05, -0.65, ny), ramp(0.06, 0.035, y) * 0.8, ramp(0.05, 0.02, Math.hypot(x, (y - 0.21) * 0.8, z + 0.16) + wob * 0.02) * 0.7));
    c = mix(c, PALE, ramp(0.03, 0.017, Math.hypot(Math.abs(x) - 0.052, y - 0.277, z + 0.188)) * 0.9); // eye ring
    c = mix(c, PALE, ramp(0.03, 0.012, Math.hypot(x, y - 0.232, z + 0.248)) * 0.8);
    const v = 1 + (noise(x * 110, y * 110, z * 60) - 0.5) * 0.34 + wob * 0.14;
    colors.push(c[0] * v, c[1] * v, c[2] * v);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  return g;
}

function buildEar() {
  const L = 0.15, W = 0.031, U = 6, H = 9, pos: number[] = [], cols: number[] = [], index: number[] = [];
  for (const back of [0, 1]) for (let j = 0; j <= H; j++) for (let i = 0; i <= U; i++) {
    const v = j / H, u = (i / U) * 2 - 1;
    const w = W * Math.max(0.05, Math.sin(Math.PI * (0.2 + v * 0.8)) ** 0.65);
    pos.push(u * w, v * L, 0.018 * (1 - u * u) * (1 - v * 0.6) + back * 0.006 * (1 - u * u));
    const skin = mix(COAT, TIP, ramp(0.78, 0.95, v));
    cols.push(...(back ? skin : mix(INNER, skin, Math.max(ramp(0.5, 0.85, Math.abs(u)), ramp(0.75, 0.92, v)))));
  }
  for (const back of [0, 1]) for (let j = 0; j < H; j++) for (let i = 0; i < U; i++) {
    const a = back * (U + 1) * (H + 1) + j * (U + 1) + i, b = a + 1, c = a + U + 1, d = c + 1;
    if (back) index.push(a, b, c, b, d, c); else index.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export class PaintedRabbit {
  readonly root = new THREE.Group();
  readonly shadow = blob(0.2);
  private body = new THREE.Group();
  private ears: THREE.Mesh[] = [];
  private nose: THREE.Mesh;
  private stride = 0;
  private lift = 0;
  private time = 0;

  constructor() {
    const mat = toon({ rim: 1, fill: 0.42, side: THREE.DoubleSide }), line = outline(0.0038, 0x2e1d14), shade = shadowMaterial();
    const body = buildBody();
    this.root.add(this.body);
    const cast = (g: THREE.BufferGeometry) => {
      const m = new THREE.Mesh(g, shade);
      m.renderOrder = 2;
      m.frustumCulled = false; // the shadow falls outside the rabbit's bounding box
      return m;
    };
    this.body.add(new THREE.Mesh(body, mat), new THREE.Mesh(body, line), cast(body));
    const put = (g: THREE.BufferGeometry, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(g, mat);
      m.position.set(x, y, z);
      this.body.add(m);
      return m;
    };
    const ear = buildEar(), edgeLine = outline(0.003, 0x2e1d14);
    edgeLine.side = THREE.DoubleSide;
    for (const s of [-1, 1]) {
      const e = put(ear, s * 0.024, 0.308, -0.158);
      const edge = new THREE.Mesh(ear, edgeLine);
      edge.position.z = 0.003;
      e.add(edge, cast(ear));
      this.ears.push(e);
      put(flat(new THREE.SphereGeometry(0.0165, 12, 10), 0x1a0d08), s * 0.0495, 0.277, -0.192);
      put(flat(new THREE.SphereGeometry(0.0042, 8, 6), 0xfff2d6), s * 0.0635, 0.283, -0.199);
    }
    this.nose = put(flat(new THREE.SphereGeometry(0.0085, 8, 6), 0x9a5a4c), 0, 0.247, -0.268);
    this.nose.scale.set(1.2, 0.8, 0.7);
    // White scut: what shows most when it flees.
    const tail = put(flat(new THREE.IcosahedronGeometry(0.047, 2), 0xfff8e8), 0, 0.155, 0.19);
    tail.scale.set(0.95, 1.1, 0.85);
    this.root.scale.setScalar(1.5); // larger than a real one, to see it on a phone; it does not change the rules
  }

  update(r: RabbitState, x: number, z: number, world: World, dt: number) {
    const ground = world.heightAt(x, z);
    const low = r.running ? world.obstaclesNear(x, z).filter((o) => o.kind === 'lowRock' || o.kind === 'log')
      .reduce((top, o) => (Math.hypot(o.x - x, o.z - z) < o.r + o.halfLen + 0.7 ? Math.max(top, o.h) : top), 0) : 0;
    this.lift += (low - this.lift) * Math.min(1, dt * 14);
    this.stride += dt * r.speed * 1.5;
    const t = (this.time += dt), w = this.stride;
    const run = Math.min(1, r.speed / 5), hop = Math.abs(Math.sin(w));
    this.root.position.set(x, ground + this.lift, z);
    this.root.rotation.y = r.heading;
    this.body.position.y = hop * 0.13 * run;
    this.body.rotation.x = Math.cos(w) * Math.sign(Math.sin(w)) * 0.3 * run;
    const breath = 1 + Math.sin(t * 9) * 0.012 * (1 - run);
    this.body.scale.set(breath, r.running ? breath : 0.82 * breath, 1 + (hop - 0.5) * 0.3 * run); // crouching, it flattens
    const twitch = Math.max(0, Math.sin(t * 2.1)) ** 8;
    this.ears.forEach((e, i) => {
      const s = i ? 1 : -1;
      e.rotation.set(r.running ? 0.12 + run * 1.05 : 1.2, -s * 0.35, -s * (0.16 + (1 - run) * (i ? 0.06 : 0.12 * twitch)), 'ZYX');
    });
    this.nose.position.y = 0.247 + Math.sin(t * 26) * 0.0022 * (1 - run);
    this.shadow.position.set(x, ground + 0.03, z);
  }
}
