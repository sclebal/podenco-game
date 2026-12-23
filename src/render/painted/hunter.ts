import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toon } from './style';
import { blob, flat, noise, outline, polygonise, rgb, shadowMaterial, type Part, type V3 } from './mesh';

const SKIN = 0xc98d63, SHIRT = 0x55603a, VEST = 0xd0662a, CLOTH = 0x7a6243, BOOT = 0x3d2a1c, HAT = 0x6e4f30, BAND = 0x33241a, HAIR = 0x8d8478, LEATHER = 0x5e3a20, WOOD = 0x8a6236;
type Limb = [a: V3, b: V3, ra: number, rb: number, flat?: number];

/** A volume of merged capsules in a single colour, with some texture. */
function piece(hex: number, limbs: Limb[], cell = 0.016, k = 0.05) {
  const parts: Part[] = limbs.map(([a, b, ra, rb, f = 1]) => ({ a, b, ra, rb, bone: '', k, flat: f }));
  const min: V3 = [9, 9, 9], max: V3 = [-9, -9, -9];
  for (const p of parts) for (const [v, r] of [[p.a, p.ra], [p.b, p.rb]] as [V3, number][]) for (let i = 0; i < 3; i++) {
    const reach = (i === 0 ? r / Math.min(1, p.flat) : r) + 0.05;
    min[i] = Math.min(min[i], v[i] - reach); max[i] = Math.max(max[i], v[i] + reach);
  }
  const { pos, nor, index } = polygonise(parts, cell, min, max), c = rgb(hex), colors: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    const v = 1 + (noise(pos[i] * 26, pos[i + 1] * 18, pos[i + 2] * 26) - 0.5) * 0.3;
    colors.push(c[0] * v, c[1] * v, c[2] * v);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  return g;
}
const solid = (g: THREE.BufferGeometry, hex: number) => { g.deleteAttribute('uv'); return flat(g, hex); };
const lathe = (points: [number, number][], hex: number) => solid(new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), 20), hex);

function torso() {
  return mergeGeometries([
    piece(CLOTH, [[[0, 0.93, 0], [0, 1.0, 0], 0.13, 0.13, 0.76]]),
    piece(SHIRT, [[[0, 1.06, 0], [0, 1.3, 0], 0.13, 0.15, 0.74], [[-0.2, 1.4, 0], [0.2, 1.4, 0], 0.075, 0.075], [[0, 1.42, 0], [0, 1.5, -0.01], 0.09, 0.066]]),
    piece(VEST, [[[0, 1.08, 0], [0, 1.31, 0], 0.142, 0.166, 0.74], [[-0.12, 1.39, 0], [0.12, 1.39, 0], 0.088, 0.088]]),
    piece(LEATHER, [[[0.15, 1.45, -0.06], [-0.1, 1.16, -0.165], 0.014, 0.014], [[-0.1, 1.16, -0.165], [-0.23, 0.98, -0.06], 0.014, 0.014], [[0.15, 1.45, 0.06], [-0.1, 1.18, 0.165], 0.014, 0.014], [[-0.1, 1.18, 0.165], [-0.23, 0.98, 0.08], 0.014, 0.014]], 0.012, 0.01),
    piece(LEATHER, [[[-0.25, 0.86, -0.06], [-0.25, 0.86, 0.1], 0.075, 0.075, 1.4], [[-0.25, 0.95, -0.06], [-0.25, 0.95, 0.1], 0.07, 0.07, 1.4]]),
  ]);
}

function head() {
  return mergeGeometries([
    piece(SKIN, [
      [[0, -0.02, 0.01], [0, 0.05, 0], 0.062, 0.066], [[0, 0.14, 0], [0, 0.2, 0.005], 0.082, 0.096], [[0, 0.09, -0.035], [0, 0.11, -0.03], 0.05, 0.06],
      [[0, 0.165, -0.095], [0, 0.135, -0.118], 0.014, 0.022], [[-0.094, 0.16, 0.012], [-0.098, 0.135, 0.01], 0.022, 0.016], [[0.094, 0.16, 0.012], [0.098, 0.135, 0.01], 0.022, 0.016],
    ], 0.0095, 0.025),
    piece(HAIR, [[[-0.045, 0.098, -0.09], [0, 0.112, -0.105], 0.012, 0.018], [[0.045, 0.098, -0.09], [0, 0.112, -0.105], 0.012, 0.018]], 0.007, 0.01),
    piece(HAIR, [[[-0.05, 0.203, -0.088], [-0.02, 0.2, -0.1], 0.008, 0.01], [[0.05, 0.203, -0.088], [0.02, 0.2, -0.1], 0.008, 0.01]], 0.006, 0.004),
    piece(HAIR, [[[-0.05, 0.15, 0.05], [0.05, 0.15, 0.05], 0.058, 0.058], [[-0.05, 0.22, 0.04], [0.05, 0.22, 0.04], 0.06, 0.06]], 0.013),
    ...[-1, 1].map((s) => solid(new THREE.SphereGeometry(0.0125, 10, 8).translate(s * 0.036, 0.172, -0.089), 0x20130c)),
    ...[-1, 1].map((s) => solid(new THREE.SphereGeometry(0.0038, 6, 5).translate(s * 0.036 - 0.005, 0.177, -0.1), 0xfff2d6)),
    lathe([[0.001, 0.365], [0.05, 0.37], [0.092, 0.35], [0.106, 0.3], [0.112, 0.262]], HAT),
    lathe([[0.112, 0.262], [0.1155, 0.258], [0.1165, 0.232], [0.114, 0.226]], BAND),
    lathe([[0.112, 0.228], [0.15, 0.218], [0.205, 0.226], [0.212, 0.222], [0.205, 0.214], [0.15, 0.206], [0.1, 0.214]], HAT),
  ]);
}

const leg = () => mergeGeometries([
  piece(CLOTH, [[[0, 0.02, 0], [0, -0.4, -0.012], 0.092, 0.072], [[0, -0.4, -0.012], [0, -0.68, 0.01], 0.07, 0.064]]),
  piece(BOOT, [[[0, -0.6, 0.01], [0, -0.84, 0.015], 0.07, 0.058], [[0, -0.87, 0.02], [0, -0.885, -0.13], 0.05, 0.045]], 0.014, 0.03),
]);
const arm = (stick: boolean) => mergeGeometries([
  piece(SHIRT, [[[0, 0, 0], [0, -0.27, 0.015], 0.07, 0.056], [[0, -0.27, 0.015], [0, -0.5, -0.03], 0.055, 0.044]]),
  piece(SKIN, [[[0, -0.53, -0.036], [0, -0.58, -0.045], 0.032, 0.034], ...(stick ? [] : [[[0, -0.6, -0.05], [0, -0.68, -0.055], 0.017, 0.012]] as Limb[])], 0.011, 0.02),
  ...(stick ? [solid(new THREE.CylinderGeometry(0.017, 0.013, 1.25, 8).toNonIndexed().translate(0, -0.72, -0.07), WOOD)].map((g) => { g.setIndex([...Array(g.getAttribute('position').count).keys()]); return g; }) : []),
]);

export interface HunterPose { x: number; y: number; z: number; heading: number; walked: number; walking: number; pointing: number }

/** The hunter: hat, orange vest, game bag and staff. Faces -Z. Scenery only. */
export class HunterModel {
  readonly root = new THREE.Group();
  readonly shadow = blob(0.42);
  private body = new THREE.Group();
  private legs: THREE.Group[];
  private arms: THREE.Group[];
  private head: THREE.Group;

  constructor() {
    const mat = toon({ rim: 0.9, fill: 0.45, side: THREE.DoubleSide }), line = outline(0.0055, 0x2e1d14), shade = shadowMaterial();
    const hang = (g: THREE.BufferGeometry, x: number, y: number, parent: THREE.Object3D) => {
      const pivot = new THREE.Group(), cast = new THREE.Mesh(g, shade);
      pivot.position.set(x, y, 0);
      cast.renderOrder = 2;
      cast.frustumCulled = false;
      pivot.add(new THREE.Mesh(g, mat), new THREE.Mesh(g, line), cast);
      parent.add(pivot);
      return pivot;
    };
    this.root.add(this.body);
    hang(torso(), 0, 0, this.body);
    this.head = hang(head(), 0, 1.5, this.body);
    const limb = leg();
    this.legs = [-1, 1].map((s) => hang(limb, s * 0.095, 0.93, this.root));
    this.arms = [-1, 1].map((s) => hang(arm(s < 0), s * 0.235, 1.4, this.body));
    this.root.scale.setScalar(1.08);
  }

  update(p: HunterPose, time: number) {
    const w = (p.walked / 0.72) * Math.PI, swing = Math.sin(w) * 0.42 * p.walking, breath = Math.sin(time * 1.7);
    this.root.position.set(p.x, p.y + (Math.abs(Math.cos(w)) - 1) * 0.035 * p.walking, p.z);
    this.root.rotation.y = p.heading;
    this.body.rotation.set(-0.05 * p.walking, Math.sin(w) * 0.05 * p.walking, 0);
    this.body.position.y = breath * 0.004;
    this.legs.forEach((l, i) => l.rotation.set(i ? swing : -swing, 0, 0));
    // The staff goes in the left hand; the right one points at the scrubland.
    this.arms[0].rotation.set(0.12 + swing * 0.35, 0, -0.09);
    this.arms[1].rotation.order = 'YXZ'; // first raises it, then opens it out to their right
    this.arms[1].rotation.set(-swing * 0.8 * (1 - p.pointing) + p.pointing * (1.3 + Math.sin(time * 5) * 0.05), p.pointing * -0.95, 0.09 * (1 - p.pointing));
    this.head.rotation.set(0.05 - p.pointing * 0.12 + breath * 0.01, p.pointing * -0.12, 0);
    this.shadow.position.set(p.x, p.y + 0.03, p.z);
  }
}
