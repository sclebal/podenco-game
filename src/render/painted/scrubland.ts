import * as THREE from 'three';
import { createNoise, createRng } from '../../sim/rng';
import { GRID_SEGS, GRID_SIZE, WORLD_RADIUS, type World } from '../../sim/world';
import { col, COMMON, heightTexture, shared, SUN, toon } from './style';
import * as plants from './plants';

interface Item { x: number; y: number; z: number; r: number; matrix: THREE.Matrix4; tint: THREE.Color }
interface Lod { mesh: THREE.InstancedMesh; melt: THREE.InstancedBufferAttribute; max: number }
const BAND = 0.2; // final part of each distance in which one model blends into the next

/**
 * A single instanced mesh per species and level of detail. Each frame it is filled with
 * whatever is in view: that gives a lot of vegetation with very few draw calls.
 */
class Species {
  /** Plots of 10 m: each with a sphere round all its copies, to discard it whole. */
  private cells: { items: Item[]; bounds: THREE.Sphere }[];
  private lods: Lod[];
  private counts: number[];
  private sphere = new THREE.Sphere();

  constructor(group: THREE.Group, items: Item[], material: THREE.Material, levels: { geometry: THREE.BufferGeometry; max: number }[]) {
    const plots = new Map<number, Item[]>();
    for (const it of items) {
      const k = Math.floor(it.x / 10) * 1000 + Math.floor(it.z / 10);
      const list = plots.get(k);
      if (list) list.push(it); else plots.set(k, [it]);
    }
    this.cells = [...plots.values()].map((list) => {
      const points = list.map((it) => new THREE.Vector3(it.x, it.y, it.z));
      const bounds = new THREE.Box3().setFromPoints(points).getBoundingSphere(new THREE.Sphere());
      bounds.radius = Math.max(...list.map((it, i) => bounds.center.distanceTo(points[i]) + it.r)) + 1e-3;
      return { items: list, bounds };
    });
    this.lods = levels.map(({ geometry: shape, max }) => {
      const geometry = shape.hasAttribute('melt') ? shape.clone() : shape; // shared by two species
      const melt = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, items.length)).fill(1), 1).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('melt', melt);
      const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, items.length));
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, col(0xffffff));
      mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      group.add(mesh);
      return { mesh, melt, max };
    });
    this.counts = this.lods.map(() => 0);
  }

  private put(l: number, it: Item, melt: number) {
    const n = this.counts[l]++, lod = this.lods[l];
    it.matrix.toArray(lod.mesh.instanceMatrix.array, n * 16);
    it.tint.toArray(lod.mesh.instanceColor!.array, n * 3);
    lod.melt.array[n] = melt;
  }

  /** `reach` shortens the detail distances on phones that cannot keep up. */
  update(eye: THREE.Vector3, frustum: THREE.Frustum, reach: number) {
    this.counts.fill(0);
    const last = this.lods[this.lods.length - 1].max * reach, near = (last + 16) ** 2;
    // Squared distances and no iterators over the thousands of copies: this runs every frame.
    for (const { items, bounds } of this.cells) {
      const fx = items[0].x - eye.x, fz = items[0].z - eye.z;
      if (fx * fx + fz * fz > near || !frustum.intersectsSphere(bounds)) continue;
      for (let i = 0; i < items.length; i++) {
        const it = items[i], dx = it.x - eye.x, dz = it.z - eye.z, d2 = dx * dx + dz * dz;
        if (d2 > last * last) continue;
        this.sphere.center.set(it.x, it.y, it.z);
        this.sphere.radius = it.r;
        if (!frustum.intersectsSphere(this.sphere)) continue;
        const d = Math.sqrt(d2);
        let l = 0;
        while (d > this.lods[l].max * reach) l++;
        const end = this.lods[l].max * reach, t = Math.max(0, (d - end * (1 - BAND)) / (end * BAND));
        this.put(l, it, 1 - t);
        if (t > 0 && l + 1 < this.lods.length) this.put(l + 1, it, 1 + t);
      }
    }
    this.lods.forEach(({ mesh, melt }, l) => {
      mesh.count = this.counts[l];
      mesh.visible = mesh.count > 0;
      for (const a of [mesh.instanceMatrix, mesh.instanceColor!, melt]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, mesh.count * a.itemSize);
        a.needsUpdate = true;
      }
    });
  }
}

const up = new THREE.Vector3(0, 1, 0);
function item(x: number, y: number, z: number, rot: number, sx: number, sy: number, sz: number, r: number, tint: THREE.Color): Item {
  const matrix = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(up, rot), new THREE.Vector3(sx, sy, sz));
  return { x, y: y + sy * 0.5, z, r, matrix, tint };
}

/**
 * Outside the play area, the edge of the terrain shoots up to 100 m and covers the sky.
 * Here it is drawn trimmed into gentle hills; inside the scrubland nothing changes.
 */
function softHills(world: World) {
  const w = GRID_SEGS + 1, cell = GRID_SIZE / GRID_SEGS, out = Float32Array.from(world.heights);
  for (let iz = 0; iz < w; iz++) for (let ix = 0; ix < w; ix++) {
    const x = ix * cell - GRID_SIZE / 2, z = iz * cell - GRID_SIZE / 2;
    const edge = Math.max(0, Math.hypot(x, z) - WORLD_RADIUS + 3), rise = edge * edge * 0.018;
    const open = THREE.MathUtils.smoothstep(world.streamDistance(x, z), 2.4, 8.4);
    out[iz * w + ix] -= Math.max(0, rise - (3.6 + edge * 0.055)) * open;
  }
  return out;
}

/** Long shadows from the low sun and haze in the hollows, painted once into a texture of the scrubland. */
function lightTexture(world: World) {
  const size = 1024, k = size / GRID_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  // Green: how much haze settles; more in the stream and in some hollows.
  const low = document.createElement('canvas');
  low.width = low.height = 240;
  const lg = low.getContext('2d')!, img = lg.createImageData(240, 240), noise = createNoise(world.seed + 31);
  for (let j = 0; j < 240; j++) for (let i = 0; i < 240; i++) {
    const x = i - 120, z = j - 120;
    const stream = 1 - THREE.MathUtils.smoothstep(world.streamDistance(x, z), 2, 11);
    const hollow = THREE.MathUtils.smoothstep(noise(x / 26 + 11, z / 26 + 11), 0.44, 0.76);
    img.data.set([255, Math.round(Math.min(1, stream + hollow * 0.8) * 255), 0, 255], (j * 240 + i) * 4);
  }
  lg.putImageData(img, 0, 0);
  g.drawImage(low, 0, 0, size, size);

  // Red: multiplying only darkens the light.
  const sh = document.createElement('canvas');
  sh.width = sh.height = size;
  const s = sh.getContext('2d')!;
  s.fillStyle = '#fff';
  s.fillRect(0, 0, size, size);
  const away = new THREE.Vector2(-SUN.x, -SUN.z).normalize(), slope = Math.hypot(SUN.x, SUN.z) / SUN.y;
  const angle = Math.atan2(away.y, away.x);
  const spot = (x: number, z: number, rx: number, ry: number, dark: number) => {
    s.save();
    s.translate((x + 120) * k, (z + 120) * k);
    s.rotate(angle);
    s.scale(rx * k, ry * k);
    const fill = s.createRadialGradient(0, 0, 0, 0, 0, 1);
    fill.addColorStop(0, `rgba(0,0,0,${dark})`);
    fill.addColorStop(0.62, `rgba(0,0,0,${dark * 0.85})`);
    fill.addColorStop(1, 'rgba(0,0,0,0)');
    s.fillStyle = fill;
    s.fillRect(-1, -1, 2, 2);
    s.restore();
  };
  const rng = createRng(world.seed + 4);
  for (const sc of world.scrubs) {
    const long = Math.min(2.4, sc.h * slope * 0.42);
    spot(sc.x, sc.z, sc.r * 1.05, sc.r, 0.55);
    spot(sc.x + away.x * (sc.r * 0.6 + long), sc.z + away.y * (sc.r * 0.6 + long), sc.r * 0.6 + long, sc.r * 0.85, 0.62);
  }
  for (const o of world.obstacles) {
    if (o.kind !== 'holmOak') continue;
    spot(o.x, o.z, 1.6, 1.6, 0.6);
    spot(o.x + away.x * 3.4, o.z + away.y * 3.4, 3.6, 0.42, 0.75);
    // The canopy leaves dappled light: many small patches instead of one large one.
    for (let i = 0; i < 46; i++) {
      const d = 6.5 + (rng() - 0.5) * 6, side = (rng() - 0.5) * 4.6 * (1 - Math.abs(d - 6.5) / 7);
      spot(o.x + away.x * d - away.y * side, o.z + away.y * d + away.x * side, 0.5 + rng() * 0.8, 0.3 + rng() * 0.45, 0.5);
    }
  }
  g.globalCompositeOperation = 'multiply';
  // Multiplying by (shadow, 1, 1) leaves the haze untouched.
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = size;
  const tg = tmp.getContext('2d')!;
  tg.drawImage(sh, 0, 0);
  tg.globalCompositeOperation = 'lighten';
  tg.fillStyle = '#00ffff';
  tg.fillRect(0, 0, size, size);
  g.drawImage(tmp, 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.flipY = false;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Painted leaf litter, pebbles and blades: a grey tile that gives the ground its grain. */
function litterTexture() {
  const size = 512, c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!, rng = createRng(99);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, size, size);
  const wrap = (x: number, y: number, draw: (x: number, y: number) => void) => {
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) if (x + dx > -30 && x + dx < size + 30 && y + dy > -30 && y + dy < size + 30) draw(x + dx, y + dy);
  };
  for (let i = 0; i < 2600; i++) {
    const x = rng() * size, y = rng() * size, a = rng() * 6.3, len = 2 + rng() * rng() * 11, v = Math.round(70 + rng() * 120);
    wrap(x, y, (px, py) => {
      g.save(); g.translate(px, py); g.rotate(a);
      g.fillStyle = `rgba(30,30,30,0.35)`;
      g.beginPath(); g.ellipse(1.5, 2, len, len * 0.42, 0, 0, 6.3); g.fill();
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.beginPath(); g.ellipse(0, 0, len, len * 0.4, 0, 0, 6.3); g.fill();
      g.restore();
    });
  }
  g.lineWidth = 1.4;
  for (let i = 0; i < 1500; i++) {
    const x = rng() * size, y = rng() * size, a = rng() * 6.3, len = 6 + rng() * 16, v = Math.round(110 + rng() * 130);
    wrap(x, y, (px, py) => {
      g.strokeStyle = `rgb(${v},${v},${v})`;
      g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo(px + Math.cos(a) * len * 0.5, py + Math.sin(a) * len * 0.5 - 3, px + Math.cos(a) * len, py + Math.sin(a) * len); g.stroke();
    });
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** The same for every scrubland: it is painted only once. */
let litterTile: THREE.Texture | undefined;

function ground(world: World, heights: Float32Array) {
  const w = GRID_SEGS + 1, cell = GRID_SIZE / GRID_SEGS;
  const position = new Float32Array(w * w * 3), colors = new Float32Array(w * w * 3), normals = new Float32Array(w * w * 3);
  const a = createNoise(world.seed + 5), b = createNoise(world.seed + 6);
  const moss = col(0x56612d), grass = col(0x84803a), straw = col(0xab8c4a), earth = col(0x80583f), litter = col(0x5e3f2a), mud = col(0x3d332a), gravel = col(0x8b7a62);
  const c = new THREE.Color(), n = new THREE.Vector3();
  const trees = world.obstacles.filter((o) => o.kind === 'holmOak');
  const h = (ix: number, iz: number) => heights[THREE.MathUtils.clamp(iz, 0, GRID_SEGS) * w + THREE.MathUtils.clamp(ix, 0, GRID_SEGS)];
  for (let iz = 0; iz < w; iz++) for (let ix = 0; ix < w; ix++) {
    const i = iz * w + ix, x = ix * cell - GRID_SIZE / 2, z = iz * cell - GRID_SIZE / 2;
    position.set([x, heights[i], z], i * 3);
    n.set(h(ix - 1, iz) - h(ix + 1, iz), 2 * cell, h(ix, iz - 1) - h(ix, iz + 1)).normalize().toArray(normals, i * 3);
    c.lerpColors(moss, grass, THREE.MathUtils.smoothstep(a(x / 11 + 30, z / 11 + 30), 0.38, 0.66));
    c.lerp(straw, THREE.MathUtils.smoothstep(b(x / 9 + 12, z / 9 + 12), 0.55, 0.78));
    c.lerp(earth, THREE.MathUtils.smoothstep(a(x / 4.5 + 70, z / 4.5 + 70), 0.6, 0.8));
    for (const o of trees) {
      const d = Math.hypot(o.x - x, o.z - z);
      if (d < 3.6) c.lerp(litter, 1 - THREE.MathUtils.smoothstep(d, 1.2, 3.6));
    }
    const s = world.streamDistance(x, z);
    c.lerp(gravel, (1 - THREE.MathUtils.smoothstep(s, 2.4, 4.6)) * THREE.MathUtils.smoothstep(b(x / 3 + 5, z / 3 + 5), 0.42, 0.7));
    c.lerp(mud, 1 - THREE.MathUtils.smoothstep(s, 2.1, 3.4));
    // The hills enclosing the scrubland look like patches of scrub.
    const far = THREE.MathUtils.smoothstep(Math.hypot(x, z), WORLD_RADIUS - 4, WORLD_RADIUS + 6);
    c.lerp(col(0x3c4a2c), far * THREE.MathUtils.smoothstep(a(x / 5 + 8, z / 5 + 8), 0.35, 0.6));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uLitter: { value: (litterTile ??= litterTexture()) } },
    vertexColors: true,
    vertexShader: /* glsl */ `
      varying vec3 vWorld, vNormalW, vColor;
      void main() {
        vWorld = position; vNormalW = normal; vColor = color;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform sampler2D uLitter;
      varying vec3 vWorld, vNormalW, vColor;
      void main() {
        vec3 n = normalize(vNormalW);
        float grain = texture2D(uLitter, vWorld.xz * 0.52).r - 0.5;
        float wide = texture2D(uLitter, vWorld.zx * 0.057 + 0.37).r - 0.5;
        float patchy = vnoise(vWorld.xz * 1.3);
        vec3 base = vColor * (1.0 + grain * 0.75 + wide * 0.4 + (patchy - 0.5) * 0.3);
        base = mix(base, base * vec3(1.22, 1.04, 0.74), smoothstep(0.08, 0.3, grain) * 0.6);
        float sun = lightMap(vWorld.xz).r;
        // The grazing sun barely touches the ground: it is exaggerated so the light draws the relief.
        float lit = smoothstep(0.02, 0.5, dot(n, uSun)) * sun;
        vec3 c = base * (mix(uShade, uSunLight * 0.94, lit) + uSkyLight * 0.22);
        vec3 v = normalize(cameraPosition - vWorld);
        c += uSunLight * 0.11 * pow(max(dot(-v, uSun), 0.0), 3.0) * sun * (0.4 + grain * 1.6);
        // Dew: sparks that light up when looking towards the sun, only up close.
        float far = distance(cameraPosition, vWorld);
        vec2 cell = floor(vWorld.xz * 34.0);
        float drop = step(0.988, hash21(cell)) * smoothstep(0.42, 0.1, length(fract(vWorld.xz * 34.0) - 0.5));
        float twinkle = 0.5 + 0.5 * sin(uTime * 2.5 + hash21(cell + 7.0) * 40.0 + far * 3.0);
        c += vec3(1.0, 0.93, 0.74) * drop * twinkle * sun * smoothstep(9.0, 3.0, far) * pow(max(dot(-v, uSun), 0.0), 2.0) * 1.3;
        gl_FragColor = vec4(applyFog(c, vWorld), 1.0);
      }`,
  });
  // By plots, so as not to draw the scrubland left behind.
  const group = new THREE.Group(), parts = 8, step = GRID_SEGS / parts;
  const v = new THREE.Vector3();
  for (let pz = 0; pz < parts; pz++) for (let px = 0; px < parts; px++) {
    const box = new THREE.Box3();
    const build = () => {
      const pos: number[] = [], nor: number[] = [], cols: number[] = [], index: number[] = [], n = step + 1;
      for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
        const i = (pz * step + iz) * w + px * step + ix;
        for (let k = 0; k < 3; k++) { pos.push(position[i * 3 + k]); nor.push(normals[i * 3 + k]); cols.push(colors[i * 3 + k]); }
        box.expandByPoint(v.fromArray(position, i * 3));
      }
      for (let iz = 0; iz < n - 1; iz++) for (let ix = 0; ix < n - 1; ix++) {
        const i = iz * n + ix;
        index.push(i, i + n, i + 1, i + 1, i + n, i + n + 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      g.setIndex(index);
      return g;
    };
    const geometry = build();
    geometry.boundingSphere = box.expandByScalar(1).getBoundingSphere(new THREE.Sphere());
    group.add(new THREE.Mesh(geometry, material));
  }
  return group;
}

export function buildScrubland(world: World) {
  const group = new THREE.Group();
  const heights = softHills(world);
  shared.uHeight.value = heightTexture(heights);
  const visualAt = (x: number, z: number) => {
    const cell = GRID_SIZE / GRID_SEGS, ix = Math.round((x + GRID_SIZE / 2) / cell), iz = Math.round((z + GRID_SIZE / 2) / cell);
    return heights[THREE.MathUtils.clamp(iz, 0, GRID_SEGS) * (GRID_SEGS + 1) + THREE.MathUtils.clamp(ix, 0, GRID_SEGS)];
  };
  shared.uLight.value = lightTexture(world);
  group.add(ground(world, heights));

  const rng = createRng(world.seed + 1000);
  const range = (a: number, b: number) => a + rng() * (b - a);
  const at = (x: number, z: number, sink = 0) => world.heightAt(x, z) - sink;
  const tint = (warm = 0.08) => {
    const v = range(0.86, 1.12), w = range(-warm, warm);
    return new THREE.Color(v * (1 + w), v, v * (1 - w));
  };

  const leafy = toon({ instanced: true, fade: true, wind: 0.05, near: true, leaf: true, side: THREE.DoubleSide, rim: 0.3 });
  const tree = toon({ instanced: true, fade: true, wind: 0.09, near: true, leaf: true, side: THREE.DoubleSide, rim: 0.3 });
  const grassy = toon({ instanced: true, fade: true, wind: 0.11, push: true, near: true, leaf: true, side: THREE.DoubleSide, rim: 0.15 });
  const solid = toon({ instanced: true, fade: true, near: true, rim: 0.45 });
  // For whatever mixes volume with loose leaves: moss on the trunks and grass on the burrows.
  const overgrown = toon({ instanced: true, fade: true, near: true, leaf: true, side: THREE.DoubleSide, rim: 0.3 });
  const species: Species[] = [];
  const add = (items: Item[], material: THREE.Material, levels: [THREE.BufferGeometry, number][]) =>
    species.push(new Species(group, items, material, levels.map(([geometry, max]) => ({ geometry, max }))));

  // The scrub is background: muted, without flowers or canes. The real bramble, the one you enter, is only the one in bramble.ts.
  const kermesOaks: Item[] = [], rockroses: Item[] = [], dull = new THREE.Color(0.8, 0.83, 0.76);
  world.scrubs.forEach((s, i) => {
    const it = item(s.x, at(s.x, s.z, 0.08), s.z, s.rot, s.r * 1.03, s.h * 0.95, s.r * 1.03, Math.max(s.r * 1.4, s.h * 1.2), tint(0.05).multiply(dull));
    (i % 5 < 2 ? rockroses : kermesOaks).push(it);
  });
  add(kermesOaks, leafy, [[plants.kermesOak(21, true), 15], [plants.kermesOak(21, false), 36], [plants.farShrub(3, 0x2c3b24, 0x8d8f4a), 75]]);
  add(rockroses, leafy, [[plants.rockrose(31, true), 15], [plants.rockrose(31, false), 36], [plants.farShrub(4, 0x273622, 0x7d8c46), 75]]);

  const trees: Item[][] = [[], []];
  world.obstacles.filter((o) => o.kind === 'holmOak').forEach((o, i) => {
    const s = range(0.92, 1.18);
    // The trunk respects the collision radius; the canopy grows separately.
    trees[i % 2].push(item(o.x, at(o.x, o.z, 0.05), o.z, o.rot, s, s * range(0.92, 1.1), s, 5 * s, tint(0.05)));
  });
  trees.forEach((list, i) => add(list, tree, [[plants.holmOak(41 + i, true), 23], [plants.holmOak(41 + i, false), 120]]));

  // Trees on the hills, outside the play area.
  const far: Item[] = [];
  for (let i = 0; i < 2600 && far.length < 1000; i++) {
    const a = rng() * Math.PI * 2, r = WORLD_RADIUS + 2 + rng() * 24;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (world.streamDistance(x, z) < 7) continue;
    const s = range(0.55, 1.25);
    far.push(item(x, visualAt(x, z) - 0.5, z, rng() * 6, s, s * range(0.8, 1.2), s, 4.5 * s, tint()));
  }
  add(far, solid, [[plants.farTree(5), 170]]);

  const of = (kind: string) => world.obstacles.filter((o) => o.kind === kind);
  const rocks = (kind: string) => of(kind).map((o) => item(o.x, at(o.x, o.z, 0.04), o.z, o.rot, o.r * 1.05, o.h, o.r, o.r * 2, tint(0.04)));
  add(rocks('rock'), solid, [[plants.boulder(3, 3), 20], [plants.boulder(3, 1), 75]]);
  add(rocks('lowRock'), solid, [[plants.stone(3), 60]]);
  add(of('log').map((o) => item(o.x, at(o.x, o.z) + o.r * 0.8, o.z, o.rot, o.halfLen, o.r * 1.1, o.r * 1.1, o.halfLen + 0.5, tint(0.04))), overgrown, [[plants.log(7), 75]]);
  add(world.burrows.map((b) => item(b.x, at(b.x, b.z), b.z, b.rot, 1.05, 1, 1.05, 2, tint(0.04))), overgrown, [[plants.burrow(9), 90]]);

  // Tall grass in tufts: where there are clearings, at the foot of the scrub and on the banks.
  const green: Item[] = [], dry: Item[] = [], tall: Item[] = [], rushes: Item[] = [], ferns: Item[] = [], pebbles: Item[] = [], wetStones: Item[] = [];
  const patch = createNoise(world.seed + 17);
  const clump = (x: number, z: number) => {
    const s = world.streamDistance(x, z);
    if (s < 2.35) return;
    const kind = patch(x / 8 + 3, z / 8 + 3);
    const h = range(0.16, 0.36) * (s < 4.5 ? 1.35 : 1);
    const list = s < 6 || kind < 0.46 ? green : dry;
    list.push(item(x, at(x, z, 0.02), z, rng() * 6, h * 1.15, h, h * 1.15, 0.8, tint(0.1)));
  };
  for (let i = 0; i < 9000; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * (WORLD_RADIUS + 5);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const d = patch(x / 6 + 40, z / 6 + 40);
    if (d < 0.4) continue;
    for (let j = 0; j < 4; j++) clump(x + range(-1.1, 1.1), z + range(-1.1, 1.1));
  }
  for (const s of world.scrubs) for (let j = 0; j < 4; j++) {
    const a = rng() * 6.3, x = s.x + Math.cos(a) * s.r * range(0.85, 1.25), z = s.z + Math.sin(a) * s.r * range(0.85, 1.25);
    clump(x, z);
  }
  for (let i = 0; i < 1400; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * WORLD_RADIUS;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (world.streamDistance(x, z) < 3) continue;
    const h = range(0.3, 0.52);
    tall.push(item(x, at(x, z, 0.02), z, rng() * 6, h, h, h, 1, tint()));
  }
  for (let i = 0; i < 900; i++) {
    const x = range(-WORLD_RADIUS, WORLD_RADIUS), side = rng() < 0.5 ? -1 : 1;
    const z = world.streamZ(x) + side * range(1.9, 3.4);
    const h = range(0.35, 0.75);
    if (patch(x / 4, side * 3) > 0.42) rushes.push(item(x, at(x, z, 0.05), z, rng() * 6, h, h, h, 1.2, tint()));
    const z2 = world.streamZ(x) + side * range(3.2, 7), f = range(0.3, 0.55);
    if (i % 2 === 0) ferns.push(item(x, at(x, z2, 0.03), z2, rng() * 6, f, f, f, 1, tint()));
  }
  for (const o of of('holmOak')) for (let j = 0; j < 5; j++) {
    const a = rng() * 6.3, x = o.x + Math.cos(a) * range(1, 3), z = o.z + Math.sin(a) * range(1, 3), f = range(0.25, 0.48);
    ferns.push(item(x, at(x, z, 0.03), z, rng() * 6, f, f, f, 1, tint()));
  }
  for (let i = 0; i < 7000; i++) {
    let x = range(-WORLD_RADIUS, WORLD_RADIUS), z = range(-WORLD_RADIUS, WORLD_RADIUS), s = range(0.025, 0.09);
    const wet = i % 5 === 0;
    if (wet) { z = world.streamZ(x) + range(-2.6, 2.6); s = range(0.05, 0.22); }
    (wet ? wetStones : pebbles).push(item(x, at(x, z, s * 0.15), z, rng() * 6, s, s * range(0.6, 0.9), s, 0.4, tint(0.05)));
  }
  const tuftLevels = (seed: number, low: number, high: number, spikes: boolean, near: number, max: number): [THREE.BufferGeometry, number][] =>
    [[plants.tuft(seed, true, low, high, spikes), near], [plants.tuft(seed, false, low, high, spikes), max]];
  add(green, grassy, tuftLevels(1, 0x33421f, 0xa9ae52, false, 13, 38));
  add(dry, grassy, tuftLevels(2, 0x6d5a2c, 0xeac877, false, 13, 38));
  add(tall, grassy, tuftLevels(3, 0x5a5228, 0xd9bd72, true, 14, 45));
  add(rushes, grassy, [[plants.rush(4), 50]]);
  add(ferns, grassy, [[plants.fern(6), 40]]);
  add(pebbles, solid, [[plants.stone(8), 26]]);
  add(wetStones, solid, [[plants.stone(12, false), 38]]);

  const frustum = new THREE.Frustum(), matrix = new THREE.Matrix4();
  return {
    group,
    update(camera: THREE.PerspectiveCamera, reach = 1) {
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (const s of species) s.update(camera.position, frustum, reach);
    },
    dispose() {
      group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        if (o instanceof THREE.InstancedMesh) o.dispose();
      });
      shared.uHeight.value?.dispose();
      shared.uLight.value?.dispose();
    },
  };
}
