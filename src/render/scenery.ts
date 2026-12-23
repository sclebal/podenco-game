import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createNoise, createRng } from '../sim/rng';
import { GRID_SEGS, GRID_SIZE, WORLD_RADIUS, type World } from '../sim/world';

const CHUNK = 40;
const color = (hex: number) => new THREE.Color(hex);

/** Distance at which the scrub dissolves into dots so as not to block the camera. */
export const nearFade = { value: 0.6 };
/** Gap around the dog: centre on screen (-1 to 1), radius in heights and depth down to which it opens. */
export const hole = { value: new THREE.Vector4() };

/** Opaque material: nearby pixels are discarded in a dither pattern, without using transparency. */
export function fadingMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uNear = nearFade;
    shader.uniforms.uHole = hole;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vDepth;\nvarying vec2 vScreen;\nuniform vec4 uHole;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvDepth = -mvPosition.z;\nvScreen = (gl_Position.xy - uHole.xy * gl_Position.w) * vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vDepth;\nvarying vec2 vScreen;\nuniform vec4 uHole;\nuniform float uNear;')
      .replace('void main() {', `void main() {
        float keep = smoothstep(uNear * 0.55, uNear * 1.25, vDepth);
        if (uHole.z > 0.0 && vDepth < uHole.w) keep = min(keep, smoothstep(uHole.z * 0.55, uHole.z, length(vScreen / vDepth)));
        float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
        if (grain > keep) discard;`);
  };
  return m;
}

/** Paints from dark at the bottom to light at the top: it gives volume without computing shadows. */
export function paint(g: THREE.BufferGeometry, low: number, high: number, minY: number, maxY: number) {
  const p = g.getAttribute('position');
  const colors = new Float32Array(p.count * 3);
  const a = color(low), b = color(high), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    c.lerpColors(a, b, THREE.MathUtils.clamp((p.getY(i) - minY) / (maxY - minY), 0, 1));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  return g;
}

export function blob(rng: () => number, r: number, x: number, y: number, z: number, squash = 1, detail = 1, rough = 0.35) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.getAttribute('position');
  const bump = createNoise(Math.floor(rng() * 1e6));
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
    const k = r * (1 - rough / 2 + rough * bump(px * 2.3 + py * 1.7 + 20, pz * 2.3 - py * 1.1 + 20));
    p.setXYZ(i, px * k + x, py * k * squash + y, pz * k + z);
  }
  return g;
}

interface Item { x: number; y: number; z: number; rot: number; sx: number; sy: number; sz: number; tint: number }

/** Spreads copies over plots so the camera can discard those it does not see. */
function addInstances(group: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, items: Item[]) {
  const chunks = new Map<string, Item[]>();
  for (const it of items) {
    const k = `${Math.floor(it.x / CHUNK)},${Math.floor(it.z / CHUNK)}`;
    const list = chunks.get(k);
    if (list) list.push(it); else chunks.set(k, [it]);
  }
  const o = new THREE.Object3D(), c = new THREE.Color();
  for (const list of chunks.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((it, i) => {
      o.position.set(it.x, it.y, it.z);
      o.rotation.set(0, it.rot, 0);
      o.scale.set(it.sx, it.sy, it.sz);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i, c.setScalar(it.tint));
    });
    mesh.computeBoundingSphere();
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
}

function buildGround(world: World) {
  const w = GRID_SEGS + 1, cell = GRID_SIZE / GRID_SEGS;
  const position = new Float32Array(w * w * 3), colors = new Float32Array(w * w * 3);
  const index: number[] = [];
  const patch = createNoise(world.seed + 5);
  const dry = color(0xb59a5e), green = color(0x7f8a45), earth = color(0x94683f), mud = color(0x5e4a33);
  const c = new THREE.Color();
  for (let iz = 0; iz < w; iz++) {
    for (let ix = 0; ix < w; ix++) {
      const i = iz * w + ix, x = ix * cell - GRID_SIZE / 2, z = iz * cell - GRID_SIZE / 2;
      position.set([x, world.heights[i], z], i * 3);
      c.lerpColors(dry, green, THREE.MathUtils.smoothstep(patch(x / 13 + 30, z / 13 + 30), 0.4, 0.7));
      c.lerp(earth, THREE.MathUtils.smoothstep(patch(x / 5 + 70, z / 5 + 70), 0.55, 0.8) * 0.8);
      c.lerp(mud, 1 - THREE.MathUtils.smoothstep(world.streamDistance(x, z), 2, 5));
      c.multiplyScalar(0.88 + patch(x * 1.7 + 200, z * 1.7 + 200) * 0.24);
      colors.set([c.r, c.g, c.b], i * 3);
      if (ix < GRID_SEGS && iz < GRID_SEGS) index.push(i, i + w, i + 1, i + 1, i + w, i + w + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
}

function buildStream(world: World) {
  const position: number[] = [], index: number[] = [];
  let n = 0;
  for (let x = -GRID_SIZE / 2 + 1; x < GRID_SIZE / 2; x += 1.25, n++) {
    const z = world.streamZ(x), slope = world.streamZ(x + 0.5) - world.streamZ(x - 0.5);
    const len = Math.hypot(1, slope), half = 2.15;
    const y = world.heightAt(x, z) + 0.1;
    position.push(x + (slope / len) * half, y, z - half / len, x - (slope / len) * half, y, z + half / len);
    if (n > 0) { const i = n * 2; index.push(i - 2, i - 1, i, i, i - 1, i + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x5f95a3, emissive: 0x16323a, side: THREE.DoubleSide }));
}

export function buildScenery(world: World) {
  const group = new THREE.Group();
  const rng = createRng(world.seed + 1000);
  const fading = fadingMaterial();
  const solid = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  group.add(buildGround(world), buildStream(world));

  // Geometries of size 1: each copy is scaled to its own measurements.
  const bramble = paint(mergeGeometries([
    blob(rng, 0.62, -0.32, 0.38, 0.1, 0.95), blob(rng, 0.58, 0.36, 0.42, -0.18, 1), blob(rng, 0.52, 0.05, 0.34, 0.45, 0.9),
  ]), 0x1f2a14, 0x5f7a35, 0, 0.95);
  const kermesOak = paint(mergeGeometries([
    blob(rng, 0.6, -0.15, 0.4, 0.05, 0.85), blob(rng, 0.52, 0.22, 0.62, -0.1, 0.75), blob(rng, 0.45, 0.1, 0.35, 0.4, 0.9),
  ]), 0x2b2c1a, 0x8b8f55, 0, 1);
  const rock = paint(blob(rng, 1, 0, 0.35, 0, 0.85, 1, 0.3), 0x5c554b, 0xaaa294, -0.2, 1.1);
  const log = paint(new THREE.CylinderGeometry(1, 0.85, 2, 7).rotateZ(Math.PI / 2).toNonIndexed(), 0x3d2c1f, 0x8f7050, -1, 1);
  const trunk = paint(new THREE.CylinderGeometry(0.75, 1.05, 1, 7).translate(0, 0.5, 0).toNonIndexed(), 0x3b3026, 0x5d4d3c, 0, 1);
  const crown = paint(mergeGeometries([
    blob(rng, 1.5, -0.7, 0, 0.2, 0.7), blob(rng, 1.6, 0.7, 0.25, -0.3, 0.7), blob(rng, 1.2, 0, 0.7, 0.6, 0.7),
  ]), 0x26301a, 0x66743c, -1, 1.6);
  const tuft = paint(mergeGeometries([0, 1, 2, 3].map((i) => {
    const g = new THREE.ConeGeometry(0.09, 1, 3, 1, true).translate(0, 0.5, 0).toNonIndexed();
    return g.rotateX(0.35).rotateY(i * 1.7).translate(Math.cos(i * 2) * 0.06, 0, Math.sin(i * 2) * 0.06);
  })), 0x7c6a3a, 0xd6c07c, 0, 1);

  const at = (x: number, z: number, sink = 0) => world.heightAt(x, z) - sink;
  const tint = () => 0.8 + rng() * 0.4;
  for (const kind of ['bramble', 'kermesOak'] as const) {
    addInstances(group, kind === 'bramble' ? bramble : kermesOak, fading, world.scrubs.filter((s) => s.kind === kind)
      .map((s) => ({ x: s.x, y: at(s.x, s.z, 0.08), z: s.z, rot: s.rot, sx: s.r, sy: s.h, sz: s.r, tint: tint() })));
  }
  const of = (kind: string) => world.obstacles.filter((o) => o.kind === kind);
  addInstances(group, rock, solid, [...of('rock'), ...of('lowRock')].map((o) => ({
    x: o.x, y: at(o.x, o.z), z: o.z, rot: o.rot, sx: o.r, sy: o.h / 1.2, sz: o.r, tint: tint(),
  })));
  addInstances(group, log, solid, of('log').map((o) => ({
    x: o.x, y: at(o.x, o.z) + o.r * 0.9, z: o.z, rot: o.rot, sx: o.halfLen, sy: o.r, sz: o.r, tint: tint(),
  })));
  const trees = of('holmOak').map((o) => ({ o, h: 2 + rng() * 0.7, s: 1 + rng() * 0.45 }));
  addInstances(group, trunk, fading, trees.map(({ o, h }) => ({
    x: o.x, y: at(o.x, o.z, 0.1), z: o.z, rot: o.rot, sx: o.r, sy: h, sz: o.r, tint: tint(),
  })));
  addInstances(group, crown, fading, trees.map(({ o, h, s }) => ({
    x: o.x, y: at(o.x, o.z) + h + 0.5 * s, z: o.z, rot: o.rot, sx: s, sy: s, sz: s, tint: tint(),
  })));

  // Burrows: a mound of earth with a dark mouth.
  const mound = paint(blob(rng, 0.8, 0, 0, 0, 0.5, 1, 0.25), 0x6b4a2c, 0xb98a56, -0.1, 0.4);
  const mouth = paint(new THREE.SphereGeometry(0.3, 8, 6).scale(1, 0.85, 0.6).translate(0, 0.12, 0.66).toNonIndexed(), 0x0d0805, 0x1c120b, 0, 0.4);
  const holes = world.burrows.map((b) => ({ x: b.x, y: at(b.x, b.z), z: b.z, rot: b.rot, sx: 1, sy: 1, sz: 1, tint: 1 }));
  addInstances(group, mound, solid, holes);
  addInstances(group, mouth, solid, holes);

  // Dry grass and pebbles: they are the reference that makes speed noticeable.
  const tufts: Item[] = [], pebbles: Item[] = [];
  for (let i = 0; i < 9000; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * (WORLD_RADIUS + 4);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (world.streamDistance(x, z) < 2.6) continue;
    const s = 0.12 + rng() * 0.22;
    if (i % 5) tufts.push({ x, y: at(x, z), z, rot: rng() * 6, sx: s, sy: s, sz: s, tint: tint() });
    else pebbles.push({ x, y: at(x, z), z, rot: rng() * 6, sx: s * 0.4, sy: s * 0.3, sz: s * 0.4, tint: tint() });
  }
  addInstances(group, tuft, solid, tufts);
  addInstances(group, paint(new THREE.IcosahedronGeometry(1, 0), 0x776c5c, 0xb7ac98, -1, 1), solid, pebbles);
  return group;
}
