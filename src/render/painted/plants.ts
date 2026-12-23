import * as THREE from 'three';
import { createNoise, createRng } from '../../sim/rng';
import { col } from './style';
import { Builder } from './geo';

/** Vegetation made by code. Shrubs are 1 in radius and 1 high; they are scaled when planted. */
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const clamp = THREE.MathUtils.clamp;

function tools(seed: number) {
  const rng = createRng(seed);
  const range = (a: number, b: number) => a + rng() * (b - a);
  const unit = () => {
    const y = range(-1, 1), a = rng() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    return V(Math.cos(a) * r, y, Math.sin(a) * r);
  };
  const shade = (dark: THREE.Color, light: THREE.Color, t: number, jitter = 0.1) => dark.clone().lerp(light, clamp(t, 0, 1)).multiplyScalar(1 + range(-jitter, jitter));
  return { rng, range, unit, shade };
}

/** Leaves over the shell of a mass: they are what breaks up the round silhouette. */
function leafShell(b: Builder, seed: number, c: THREE.Vector3, rx: number, ry: number, rz: number, count: number, len: number, width: number,
  dark: THREE.Color, light: THREE.Color, floor: number, ceil: number, sway = 0.35) {
  const { rng, range, unit, shade } = tools(seed);
  for (let i = 0; i < count; i++) {
    const d = unit();
    if (d.y < -0.8) d.y *= -0.5;
    const out = range(0.72, 1.12);
    const at = V(c.x + d.x * rx * out, c.y + d.y * ry * out, c.z + d.z * rz * out);
    if (at.y < 0.02) at.y = 0.02 + rng() * 0.1;
    const dir = d.clone().multiplyScalar(0.9).add(unit().multiplyScalar(0.75)).add(V(0, 0.25, 0)).normalize();
    const normal = d.clone().add(V(0, 0.35, 0)).normalize();
    const color = shade(dark, light, (at.y - floor) / (ceil - floor) * 0.85 + d.y * 0.25 + range(-0.15, 0.2));
    b.leaf(at, dir, d, len * range(0.7, 1.25), width * range(0.8, 1.2), color, normal, sway * range(0.6, 1.3));
  }
}

const massColor = (dark: THREE.Color, light: THREE.Color, floor: number, ceil: number) => (p: THREE.Vector3, up: number) =>
  dark.clone().lerp(light, clamp((p.y - floor) / (ceil - floor) * 0.8 + up * 0.25, 0, 1));

// --- Bramble: arched canes that leave the ground and return to it --------------
export function bramble(seed: number, detail: boolean) {
  const b = new Builder(), { rng, range, shade } = tools(seed);
  const deep = col(0x1e2e22), green = col(0x3d5a30), tip = col(0x879a46), wine = col(0x6e2c38), rust = col(0xb0552f);
  const cane = col(0x5a2c2c), caneTip = col(0xa0604a), berry = col(0x2a1424), ripe = col(0x8a2330);
  // A background of tiny leaves: it covers the gap without forming a ball.
  b.blob(rng, V(0, 0.08, 0), 0.4, 0.22, 0.4, massColor(deep, green, 0, 0.5), 0, 0.9);
  leafShell(b, seed + 3, V(0, 0.24, 0), 0.6, 0.36, 0.6, detail ? 190 : 40, detail ? 0.16 : 0.32, detail ? 0.1 : 0.24, deep, green, 0, 0.6, 0.2);
  leafShell(b, seed + 4, V(0.1, 0.3, -0.06), 0.34, 0.34, 0.34, detail ? 70 : 8, detail ? 0.14 : 0.32, detail ? 0.1 : 0.24, deep, tip, 0.1, 0.65, 0.2);
  const canes = detail ? 17 : 9;
  for (let i = 0; i < canes; i++) {
    const a = i * 2.4 + range(-0.3, 0.3);
    const reach = range(0.8, 1.36), high = i % 5 === 0 ? range(1.02, 1.28) : range(0.52, 0.92);
    const from = V(Math.cos(a) * range(0, 0.3), range(0.05, 0.3), Math.sin(a) * range(0, 0.3));
    const top = V(Math.cos(a + 0.2) * reach * 0.55, high * 1.35, Math.sin(a + 0.2) * reach * 0.55);
    const end = V(Math.cos(a + range(-0.3, 0.5)) * reach, range(0.02, 0.6), Math.sin(a + range(-0.3, 0.5)) * reach);
    const curve = new THREE.QuadraticBezierCurve3(from, top, end);
    const segs = detail ? 5 : 4;
    const pts = curve.getPoints(segs);
    b.tube(pts, pts.map((_, k) => (detail ? 0.017 : 0.024) - 0.012 * (k / segs)), 3, (p) => shade(cane, caneTip, p.y * 0.9, 0.06), pts.map((_, k) => (k / segs) * 0.55));
    const leaves = detail ? 9 : 4;
    for (let j = 0; j < leaves; j++) {
      const t = range(0.18, 1), at = curve.getPoint(t), tan = curve.getTangent(t);
      const side = V().crossVectors(tan, UP).normalize().multiplyScalar(j % 2 ? 1 : -1);
      const dir = side.addScaledVector(tan, 0.6).add(V(0, range(-0.5, 0.4), 0)).normalize();
      const red = rng();
      const color = red < 0.12 ? shade(wine, rust, rng()) : shade(green, tip, at.y * 0.9 + range(-0.3, 0.3));
      const facing = V(range(-0.4, 0.4), 1, range(-0.4, 0.4)).normalize();
      const normal = V(at.x * 0.6, 0.9, at.z * 0.6).normalize();
      if (detail) {
        // A leaf with three leaflets, like the blackberry's.
        const stalk = at.clone().addScaledVector(dir, 0.04), across = V().crossVectors(dir, facing).normalize();
        for (const turn of [-1, 0, 1]) b.leaf(stalk, dir.clone().addScaledVector(across, turn * 1.1).normalize(), facing, turn ? 0.095 : 0.125, turn ? 0.064 : 0.082, color, normal, t * 0.55);
      } else b.leaf(at, dir, facing, range(0.22, 0.34), range(0.17, 0.24), color, normal, t * 0.55);
    }
    if (detail && i % 5 === 1) {
      const at = curve.getPoint(range(0.75, 0.98));
      for (let k = 0; k < 2; k++) b.blob(rng, at.clone().add(V(range(-0.04, 0.04), range(-0.05, 0.02), range(-0.04, 0.04))), 0.024, 0.027, 0.024, () => (k ? berry.clone() : ripe.clone()), 0, 0.1, 0.45);
    }
  }
  return b.build();
}

// --- Kermes oak: dense bush of small prickly leaves, with stiff shoots ---------
export function kermesOak(seed: number, detail: boolean) {
  const b = new Builder(), { rng, range, shade } = tools(seed);
  const deep = col(0x2c3b24), green = col(0x596a2c), tip = col(0xb5a548), wood = col(0x55412f);
  const lumps: [number, number, number, number][] = [[0, 0.48, 0, 0.48], [-0.48, 0.3, 0.2, 0.36], [0.47, 0.36, -0.14, 0.38], [0.1, 0.24, 0.5, 0.32], [-0.14, 0.34, -0.5, 0.34], [0.2, 0.76, 0.1, 0.27], [-0.28, 0.66, -0.08, 0.25]];
  lumps.forEach(([x, y, z, r], i) => {
    const c = V(x + range(-0.07, 0.07), y, z + range(-0.07, 0.07));
    b.blob(rng, c, r * 0.56, r * 0.54, r * 0.56, massColor(deep, green, 0, 0.8), detail && i < 3 ? 1 : 0, 0.95);
    leafShell(b, seed + i, c, r, r * 0.95, r, detail ? 90 : 11, detail ? 0.15 : 0.3, detail ? 0.072 : 0.17, deep.clone().lerp(green, 0.45), tip, 0.05, 1.02, 0.22);
  });
  const shoots = detail ? 16 : 6;
  for (let i = 0; i < shoots; i++) {
    const a = i * 2.4, out = range(0.25, 0.95);
    const from = V(Math.cos(a) * out * 0.5, 0.35, Math.sin(a) * out * 0.5);
    const end = V(Math.cos(a) * out, range(0.8, 1.18) - out * 0.3, Math.sin(a) * out);
    b.tube([from, end], [0.014, 0.005], 3, () => wood.clone(), [0, 0.4]);
    for (let j = 0; j < (detail ? 9 : 2); j++) {
      const at = from.clone().lerp(end, 0.45 + (j / (detail ? 9 : 2)) * 0.55), t = j * 2.4;
      const dir = V(Math.cos(t), range(0.2, 0.9), Math.sin(t)).normalize();
      b.leaf(at, dir, V(-dir.z, 0.6, dir.x), detail ? 0.11 : 0.22, detail ? 0.062 : 0.13, shade(green, tip, at.y), V(end.x, 0.9, end.z).normalize(), 0.3);
    }
  }
  return b.build();
}

// --- Rockrose: upright narrow-leaved stems. No flowers: white is reserved for the bramble -------------
export function rockrose(seed: number, detail: boolean) {
  const b = new Builder(), { rng, range, shade } = tools(seed);
  const wood = col(0x4a3029), deep = col(0x273622), green = col(0x4f6b30), tip = col(0x93a548);
  b.blob(rng, V(0, 0.08, 0), 0.3, 0.17, 0.3, massColor(deep.clone().lerp(green, 0.4), green, 0, 0.3), 0, 0.9);
  leafShell(b, seed + 9, V(0, 0.2, 0), 0.5, 0.3, 0.5, detail ? 110 : 24, detail ? 0.16 : 0.3, detail ? 0.05 : 0.11, deep, tip, 0, 0.8, 0.2);
  const stems = detail ? 26 : 10;
  for (let i = 0; i < stems; i++) {
    const a = i * 2.4 + range(-0.3, 0.3), out = Math.sqrt((i + 0.5) / stems);
    const end = V(Math.cos(a) * out * 0.9, range(0.72, 1.08) - out * 0.24, Math.sin(a) * out * 0.9);
    const foot = V(end.x * 0.45 + range(-0.12, 0.12), 0, end.z * 0.45 + range(-0.12, 0.12));
    const curve = new THREE.QuadraticBezierCurve3(foot, V(foot.x + range(-0.15, 0.15), end.y * 0.6, foot.z + range(-0.15, 0.15)), end);
    b.tube(curve.getPoints(3), [0.018, 0.015, 0.011, 0.006], 3, () => wood.clone(), [0, 0.1, 0.25, 0.45]);
    const leaves = detail ? 22 : 6;
    for (let j = 0; j < leaves; j++) {
      const t = 0.3 + (j / leaves) * 0.72, at = curve.getPoint(Math.min(1, t)), around = j * 2.4;
      const dir = V(Math.cos(around), range(0.2, 1), Math.sin(around)).normalize();
      const size = detail ? 1 : 2.3;
      b.leaf(at, dir, V(-Math.sin(around), 0.4, Math.cos(around)), range(0.1, 0.17) * size, range(0.038, 0.052) * size,
        shade(deep, tip, t * 0.75 + range(-0.1, 0.3)), V(end.x * 0.6, 0.8, end.z * 0.6).normalize(), t * 0.4);
    }
  }
  return b.build();
}

// --- Holm oak: short twisted trunk, wide dense canopy ---------------------------
export function holmOak(seed: number, detail: boolean) {
  const b = new Builder(), { rng, range } = tools(seed);
  const barkDark = col(0x241d1c), bark = col(0x55453c), moss = col(0x55602c);
  const skin = (p: THREE.Vector3, n: THREE.Vector3) => {
    const ridge = Math.abs(Math.sin(Math.atan2(n.x, n.z) * 4 + p.y * 3));
    const c = barkDark.clone().lerp(bark, ridge);
    return c.lerp(moss, clamp((n.x * 0.8 + n.z * 0.5) * 0.9 - p.y * 0.3, 0, 0.6));
  };
  // The holm oak's trunk radius is 1 (scaled by the collision radius) and it is about 4.4 m high.
  const lean = V(range(-0.25, 0.25), 0, range(-0.25, 0.25));
  const fork = V(lean.x, 1.35, lean.z);
  b.tube([V(0, -0.2, 0), V(lean.x * 0.2, 0.25, lean.z * 0.2), V(lean.x * 0.8, 0.85, lean.z * 0.7), fork], [0.56, 0.36, 0.29, 0.27], detail ? 9 : 5, skin);
  if (detail) for (let i = 0; i < 5; i++) {
    const a = i * 1.3 + range(-0.3, 0.3);
    b.tube([V(Math.cos(a) * 0.18, 0.4, Math.sin(a) * 0.18), V(Math.cos(a) * 0.48, 0.08, Math.sin(a) * 0.48), V(Math.cos(a) * 0.85, -0.12, Math.sin(a) * 0.85)], [0.16, 0.11, 0.04], 5, skin);
  }
  const limbs: THREE.Vector3[] = [];
  for (let i = 0; i < 4; i++) {
    const a = i * 1.62 + range(-0.3, 0.3), out = range(1.3, 2);
    const end = V(Math.cos(a) * out, range(2.25, 2.95), Math.sin(a) * out);
    const elbow = fork.clone().lerp(end, 0.5).add(V(Math.cos(a) * 0.3, range(-0.15, 0.25), Math.sin(a) * 0.3));
    b.tube([fork, elbow, end], [0.22, 0.13, 0.06], detail ? 6 : 4, skin);
    if (detail) {
      const twig = elbow.clone().add(V(Math.cos(a + 1.2) * 0.8, 0.6, Math.sin(a + 1.2) * 0.8));
      b.tube([elbow, twig], [0.08, 0.03], 4, skin);
      limbs.push(twig);
    }
    limbs.push(end);
  }
  const deep = col(0x1d2a22), green = col(0x40573a), silver = col(0x8c9c62);
  // Holm oak canopy: one continuous dome, a good deal wider than it is high.
  const clumps: [THREE.Vector3, number][] = [[V(0, 3.25, 0), 1.45]];
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9 + range(-0.2, 0.2), out = range(1.75, 2.35);
    clumps.push([V(Math.cos(a) * out, range(2.45, 2.85), Math.sin(a) * out), range(0.8, 1.05)]);
  }
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26 + 0.5 + range(-0.2, 0.2), out = range(0.95, 1.4);
    clumps.push([V(Math.cos(a) * out, range(3.05, 3.55), Math.sin(a) * out), range(0.75, 1)]);
  }
  for (const l of limbs) clumps.push([l.clone().add(V(0, 0.15, 0)), range(0.42, 0.62)]);
  clumps.forEach(([c, r], i) => {
    if (!detail && i > 12) return;
    b.blob(rng, c, r * 0.6, r * 0.38, r * 0.6, massColor(deep, green, 2, 4.2), detail ? 1 : 0, 0.8, 0.04);
    leafShell(b, seed * 31 + i, c, r, r * 0.66, r, detail ? Math.round(105 * r) : Math.round(28 * r), detail ? 0.22 : 0.44, detail ? 0.13 : 0.27, deep, silver, 2, 4.3, 0.09);
  });
  return b.build();
}

/** Scrub beyond 30 m: two broken masses and a few large leaves in the colour of its species. */
export function farShrub(seed: number, low: number, high: number) {
  const b = new Builder(), { rng } = tools(seed);
  const deep = col(low), light = col(high);
  b.blob(rng, V(-0.15, 0.3, 0.1), 0.62, 0.4, 0.62, massColor(deep, light, 0, 0.9), 0, 0.9);
  b.blob(rng, V(0.3, 0.45, -0.2), 0.45, 0.4, 0.45, massColor(deep, light, 0, 0.9), 0, 0.9);
  leafShell(b, seed + 1, V(0, 0.45, 0), 0.75, 0.5, 0.75, 34, 0.36, 0.22, deep, light, 0, 0.95, 0.2);
  return b.build();
}

/** Distant holm oak to dress the hills: a few masses and a stick. */
export function farTree(seed: number) {
  const b = new Builder(), { rng } = tools(seed);
  const deep = col(0x1c2c24), green = col(0x46583a);
  b.tube([V(0, 0, 0), V(0, 1.6, 0)], [0.24, 0.18], 3, () => col(0x332a24));
  [[0, 2.7, 0, 1.6], [-1.2, 2.2, 0.4, 1.05], [1.25, 2.35, -0.3, 1.15]].forEach(([x, y, z, r], i) => {
    b.blob(rng, V(x, y, z), r * 0.8, r * 0.54, r * 0.8, massColor(deep, green, 1.6, 3.8), 0, 0.9);
    leafShell(b, seed + i, V(x, y, z), r, r * 0.66, r, 16, 0.6, 0.42, deep, green, 1.6, 3.8, 0);
  });
  return b.build();
}

// --- Tall grass: curved blades and the odd ear ---------------------------------
export function tuft(seed: number, detail: boolean, low: number, high: number, spikes: boolean) {
  const b = new Builder(), { rng, range } = tools(seed);
  const root = col(low), end = col(high), seedColor = col(0xf0d597);
  const blades = detail ? 15 : 6;
  for (let i = 0; i < blades; i++) {
    const a = i * 2.4 + range(-0.4, 0.4), lean = range(0.15, 0.85), h = range(0.55, 1) * (1 - lean * 0.25);
    const base = V(Math.cos(a) * range(0, 0.14), 0, Math.sin(a) * range(0, 0.14));
    const out = V(Math.cos(a), 0, Math.sin(a));
    const curve = new THREE.QuadraticBezierCurve3(base, base.clone().addScaledVector(out, lean * 0.2).setY(h * 0.9), base.clone().addScaledVector(out, lean * 0.75).setY(h * (1 - lean * 0.45)));
    const side = V(-out.z, 0, out.x), normal = out.clone().multiplyScalar(0.3).setY(0.9).normalize();
    const segs = detail ? 3 : 1;
    const width = (detail ? 0.036 : 0.085) * range(0.8, 1.3);
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs, t1 = (s + 1) / segs, p0 = curve.getPoint(t0), p1 = curve.getPoint(t1);
      const c0 = root.clone().lerp(end, t0), c1 = root.clone().lerp(end, t1);
      const l0 = p0.clone().addScaledVector(side, width * (1 - t0)), r0 = p0.clone().addScaledVector(side, -width * (1 - t0));
      const l1 = p1.clone().addScaledVector(side, width * (1 - t1)), r1 = p1.clone().addScaledVector(side, -width * (1 - t1));
      b.vert(l0, normal, c0, t0 * t0); b.vert(r0, normal, c0, t0 * t0); b.vert(l1, normal, c1, t1 * t1);
      if (s < segs - 1) { b.vert(l1, normal, c1, t1 * t1); b.vert(r0, normal, c0, t0 * t0); b.vert(r1, normal, c1, t1 * t1); }
    }
  }
  if (spikes) for (let i = 0; i < (detail ? 3 : 2); i++) {
    const a = rng() * 6.3, end2 = V(Math.cos(a) * range(0.1, 0.4), range(1.15, 1.45), Math.sin(a) * range(0.1, 0.4));
    b.tube([V(0, 0, 0), end2.clone().multiplyScalar(0.5).setY(end2.y * 0.6), end2], [0.012, 0.008, 0.005], 3, () => col(0xb89a5c), [0, 0.3, 1]);
    for (let k = 0; k < (detail ? 5 : 2); k++) {
      const at = end2.clone().add(V(range(-0.02, 0.02), k * 0.035 - 0.05, range(-0.02, 0.02)));
      b.leaf(at, V(range(-0.5, 0.5), 1, range(-0.5, 0.5)).normalize(), V(0, 0, 1), 0.09, 0.035, seedColor, UP, 1);
    }
  }
  return b.build();
}

// --- Stream rushes and ferns ----------------------------------------------------
export function rush(seed: number) {
  const b = new Builder(), { range } = tools(seed);
  const root = col(0x23352a), end = col(0x87984e), head = col(0x7a4a28);
  for (let i = 0; i < 26; i++) {
    const a = range(0, 6.3), r = range(0, 0.3), lean = range(0.05, 0.4);
    const base = V(Math.cos(a) * r, 0, Math.sin(a) * r);
    const top = base.clone().add(V(Math.cos(a) * lean, range(0.6, 1), Math.sin(a) * lean));
    const mid = base.clone().lerp(top, 0.55).add(V(0, 0.07, 0));
    b.tube([base, mid, top], [0.017, 0.012, 0.002], 3, (p) => root.clone().lerp(end, p.y), [0, 0.2, 0.7]);
    if (i % 7 === 0) b.tube([top.clone().add(V(0, -0.17, 0)), top.clone().add(V(0, -0.02, 0))], [0.028, 0.02], 5, () => head.clone(), [0.55, 0.65]);
  }
  return b.build();
}

export function fern(seed: number) {
  const b = new Builder(), { range, shade } = tools(seed);
  const deep = col(0x28432a), light = col(0x7f9a3e), dry = col(0xb4722f);
  for (let i = 0; i < 9; i++) {
    const a = i * 0.72 + range(-0.2, 0.2), reach = range(0.65, 1), dead = i % 4 === 3;
    const out = V(Math.cos(a), 0, Math.sin(a));
    const curve = new THREE.QuadraticBezierCurve3(V(0, 0.05, 0), out.clone().multiplyScalar(reach * 0.45).setY(range(0.7, 1)), out.clone().multiplyScalar(reach).setY(range(0.15, 0.45)));
    const side = V(-out.z, 0, out.x);
    for (let j = 1; j < 11; j++) {
      const t = j / 11, at = curve.getPoint(t), tan = curve.getTangent(t), len = 0.21 * (1 - t * 0.7);
      const color = dead ? shade(dry, light, t * 0.3) : shade(deep, light, t * 0.6 + at.y * 0.5);
      for (const s of [-1, 1]) b.leaf(at, side.clone().multiplyScalar(s).addScaledVector(tan, 0.45).add(V(0, -0.15, 0)).normalize(), UP, len, len * 0.36, color, V(out.x * 0.3, 1, out.z * 0.3).normalize(), t * 0.5);
    }
    b.tube(curve.getPoints(4), [0.014, 0.011, 0.008, 0.006, 0.003], 3, () => col(0x6f6a2c), [0, 0.1, 0.2, 0.35, 0.5]);
  }
  return b.build();
}

// --- Stones, fallen logs and burrows --------------------------------------------
export function stone(seed: number, mossy = true) {
  const b = new Builder(), { rng } = tools(seed);
  const dark = col(mossy ? 0x4b4a44 : 0x37332c), light = col(mossy ? 0x99907d : 0x8c7a62), moss = col(mossy ? 0x55632f : 0x6f604a);
  b.blob(rng, V(0, 0.3, 0), 1, 0.75, 0.9, (p, up) => dark.clone().lerp(light, clamp(p.y * 0.9, 0, 1)).lerp(moss, clamp((up - 0.45) * 2.4, 0, 1)), 1, 0.45);
  return b.build();
}

/** Large rock: split faces, veins and moss on top. 1 in radius and 1 high, like the stone. */
export function boulder(seed: number, detail: number) {
  const b = new Builder(), g = new THREE.IcosahedronGeometry(1, detail), p = g.getAttribute('position');
  const wide = createNoise(seed), fine = createNoise(seed + 1), blot = createNoise(seed + 2);
  const dark = col(0x45433f), light = col(0xa39a87), warm = col(0x9a7f5c), moss = col(0x5d6a34);
  const place = (i: number) => {
    const n = new THREE.Vector3().fromBufferAttribute(p, i);
    // Steps instead of bumps: stone breaks along planes.
    const step = Math.round(wide(n.x * 1.6 + n.y + 20, n.z * 1.6 - n.y + 20) * 5) / 5;
    const k = 0.82 + 0.3 * step + 0.12 * fine(n.x * 4 + n.y * 3 + 40, n.z * 4 - n.y * 3 + 40);
    return { n, at: V(n.x * k, 0.3 + n.y * k * 0.75, n.z * k * 0.9) };
  };
  for (let i = 0; i < p.count; i += 3) {
    const t = [place(i), place(i + 1), place(i + 2)];
    const face = new THREE.Vector3().crossVectors(t[1].at.clone().sub(t[0].at), t[2].at.clone().sub(t[0].at)).normalize();
    for (const { n, at } of t) {
      const c = dark.clone().lerp(light, clamp(at.y * 0.8 + 0.1, 0, 1)).lerp(warm, clamp(blot(at.x * 2 + 9, at.y * 2 + at.z + 9) * 1.6 - 0.8, 0, 0.6));
      c.lerp(moss, clamp((face.y - 0.55) * 2.2, 0, 1) * clamp(blot(at.x * 1.7 + 30, at.z * 1.7 + 30) * 2.4 - 0.7, 0, 1));
      b.vert(at, face.clone().lerp(n, 0.08).normalize(), c);
    }
  }
  g.dispose();
  return b.build();
}

export function log(seed: number) {
  const b = new Builder(), { range, shade } = tools(seed);
  const bark = col(0x332620), light = col(0x7b6046), moss = col(0x647a2e), cut = col(0xbf9560), heart = col(0x6e4a2c);
  const xs = [-1, -0.6, -0.2, 0.2, 0.6, 1], sides = 11;
  const rings = xs.map((x) => Array.from({ length: sides }, (_, k) => {
    const t = (k / sides) * Math.PI * 2, rr = (k % 2 ? 0.86 : 1.06) * range(0.9, 1.08) * (1 - (x + 1) * 0.07);
    return { p: V(x + range(-0.03, 0.03), Math.cos(t) * rr, Math.sin(t) * rr), n: V(0, Math.cos(t), Math.sin(t)) };
  }));
  const skin = (p: THREE.Vector3, n: THREE.Vector3, k: number) => shade(bark, light, k % 2 ? 0.05 : 0.7, 0.12).lerp(moss, clamp((n.y - 0.55) * 1.6 + Math.sin(p.x * 11 + k * 2.3) * 0.45, 0, 0.75));
  for (let i = 0; i < xs.length - 1; i++) for (let k = 0; k < sides; k++) {
    const a = rings[i][k], c = rings[i][(k + 1) % sides], d = rings[i + 1][k], e = rings[i + 1][(k + 1) % sides];
    for (const q of [a, c, d, d, c, e]) b.vert(q.p, q.n, skin(q.p, q.n, k));
  }
  for (const end of [0, xs.length - 1]) {
    const x = xs[end], n = V(Math.sign(x), 0.15, 0).normalize(), mid = V(x * 1.02, 0, 0);
    for (let k = 0; k < sides; k++) {
      const p = rings[end][k].p, q = rings[end][(k + 1) % sides].p;
      const pi = mid.clone().lerp(p, 0.55), qi = mid.clone().lerp(q, 0.55);
      b.tri(mid, pi, qi, n, heart);
      b.tri(pi, p, q, n, cut);
      b.tri(pi, q, qi, n, cut);
    }
  }
  b.tube([V(0.2, 0.5, 0), V(0.32, 1.9, 0.5)], [0.3, 0.08], 5, () => bark.clone().lerp(light, 0.4));
  for (let i = 0; i < 3; i++) leafShell(b, seed + i, V(range(-0.7, 0.7), 0.95, range(-0.2, 0.2)), 0.24, 0.3, 0.55, 22, 0.2, 0.2, col(0x44581f), col(0xa3ab45), 0.7, 1.3, 0);
  return b.build();
}

export function burrow(seed: number) {
  const b = new Builder(), { rng, range } = tools(seed);
  const earth = col(0x54382a), top = col(0x99683f), grass = col(0x6a6e2e), dark = col(0x120b08), stone = col(0x857a68);
  const soil = (p: THREE.Vector3, up: number) => earth.clone().lerp(top, clamp(p.y * 3 + range(-0.2, 0.2), 0, 1)).lerp(grass, clamp((up - 0.75) * 2.5 * rng(), 0, 0.8));
  b.blob(rng, V(0, -0.08, -0.15), 0.95, 0.3, 0.85, soil, 1, 0.8);
  // The mouth: a black hole with a lip of earth and stones around it.
  const n = V(0, 0.45, 1).normalize();
  for (let k = 0; k < 10; k++) {
    const t0 = (k / 10) * Math.PI, t1 = ((k + 1) / 10) * Math.PI, at = (t: number) => V(Math.cos(t) * 0.22, Math.sin(t) * 0.16, 0.74 - Math.sin(t) * 0.08);
    b.tri(V(0, 0.01, 0.74), at(t0), at(t1), n, dark);
  }
  const lip = Array.from({ length: 9 }, (_, k) => V(Math.cos((k / 8) * Math.PI) * 0.27, Math.sin((k / 8) * Math.PI) * 0.18, 0.72 - Math.sin((k / 8) * Math.PI) * 0.09));
  b.tube(lip, lip.map((_, k) => 0.045 + (k % 2) * 0.03), 4, (p) => soil(p, 0).multiplyScalar(0.8));
  // Tufts on top: they break up the mound and blend it into the ground.
  for (const [x, z, r] of [[-0.5, -0.2, 0.34], [0.35, -0.5, 0.38], [0.55, 0.15, 0.26], [-0.15, -0.65, 0.3], [0.05, 0.05, 0.22]]) leafShell(b, seed + Math.round(x * 50), V(x, 0.16, z), r, r * 0.55, r, 46, 0.17, 0.05, col(0x4c5a2a), col(0xb6a355), 0, 0.45, 0);
  for (let i = 0; i < 34; i++) {
    const a = range(-1.5, 1.5), d = range(0.35, 1.15);
    const r = range(0.025, 0.07);
    b.blob(rng, V(Math.sin(a) * d, r * 0.2, 0.55 + Math.cos(a) * d * 0.6), r, r * 0.6, r, () => (i % 3 ? soil(V(0, rng() * 0.3, 0), 0) : stone.clone()), 0, 0.5);
  }
  for (let i = 0; i < 260; i++) {
    const a = rng() * 6.3, d = range(0.1, 1), at = V(Math.cos(a) * d, 0, -0.15 + Math.sin(a) * d * 0.9);
    if (at.z > 0.45 && Math.abs(at.x) < 0.4) continue;
    at.y = 0.22 * Math.sqrt(Math.max(0, 1 - d * d)) - 0.06;
    b.leaf(at, V(range(-0.5, 0.5), 1, range(-0.5, 0.5)).normalize(), V(rng(), 0, 1).normalize(), range(0.12, 0.3), 0.032, col(0x6d7a34).lerp(col(0xd2b46a), rng()), UP, 0);
  }
  return b.build();
}
