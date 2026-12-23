import * as THREE from 'three';
import { COMMON, col, shared, SUN } from './style';

/** Volumes of merged capsules turned into a mesh (surface nets), as in the original dog. */
export type V3 = [number, number, number];
export interface Part { a: V3; b: V3; ra: number; rb: number; bone: string; k: number; flat: number }

/** Distance to a capsule of variable radius, narrower sideways if flat > 1. */
export function capsule(p: Part, x: number, y: number, z: number) {
  const { a, b } = p, px = x * p.flat, ax = a[0] * p.flat, bx = b[0] * p.flat;
  const dx = bx - ax, dy = b[1] - a[1], dz = b[2] - a[2];
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz || 1)));
  return (Math.hypot(px - ax - dx * t, y - a[1] - dy * t, z - a[2] - dz * t) - p.ra - (p.rb - p.ra) * t) / p.flat;
}

export function polygonise(parts: Part[], cell: number, min: V3, max: V3) {
  const field = (x: number, y: number, z: number) => {
    let d = 1;
    for (const p of parts) {
      const e = capsule(p, x, y, z), h = Math.max(p.k - Math.abs(d - e), 0) / p.k;
      d = Math.min(d, e) - h * h * p.k * 0.25;
    }
    return d;
  };
  const [nx, ny, nz] = max.map((m, i) => Math.ceil((m - min[i]) / cell) + 1), at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const f = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) f[at(i, j, k)] = field(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
  const id = new Int32Array(f.length).fill(-1), pos: number[] = [], index: number[] = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let n = 0, sx = 0, sy = 0, sz = 0;
    const v = (c: number) => f[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))];
    for (let c = 0; c < 8; c++) for (const axis of [1, 2, 4]) {
      if (c & axis) continue;
      const p = v(c), q = v(c | axis);
      if (p < 0 === q < 0) continue;
      const t = p / (p - q);
      sx += (c & 1) + (axis === 1 ? t : 0); sy += ((c >> 1) & 1) + (axis === 2 ? t : 0); sz += (c >> 2) + (axis === 4 ? t : 0); n++;
    }
    if (!n) continue;
    id[at(i, j, k)] = pos.length / 3;
    pos.push(min[0] + (i + sx / n) * cell, min[1] + (j + sy / n) * cell, min[2] + (k + sz / n) * cell);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => flip ? index.push(a, c, b, b, c, d) : index.push(a, b, c, b, d, c);
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = f[at(i, j, k)] < 0;
    if (s !== f[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j - 1, k)], id[at(i, j, k)], !s);
    if (s !== f[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], s);
    if (s !== f[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i - 1, j, k)], id[at(i, j, k)], !s);
  }
  // One step towards the exact surface removes the grid's stair-stepping.
  const nor: number[] = [], e = 0.002;
  for (let i = 0; i < pos.length; i += 3) {
    const normal = (x: number, y: number, z: number) => new THREE.Vector3(field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e)).normalize();
    let n = normal(pos[i], pos[i + 1], pos[i + 2]);
    const d = field(pos[i], pos[i + 1], pos[i + 2]);
    pos[i] -= n.x * d; pos[i + 1] -= n.y * d; pos[i + 2] -= n.z * d;
    n = normal(pos[i], pos[i + 1], pos[i + 2]);
    nor.push(n.x, n.y, n.z);
  }
  return { pos, nor, index };
}

export const rgb = (hex: number) => col(hex).toArray() as V3;
export const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const ramp = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x: number, y: number, z: number) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
export function noise(x: number, y: number, z: number) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = ramp(0, 1, x - i), v = ramp(0, 1, y - j), w = ramp(0, 1, z - k);
  const l = (a: number, b: number, t: number) => a + (b - a) * t, h = (a: number, b: number, c: number) => hash(i + a, j + b, k + c);
  return l(l(l(h(0, 0, 0), h(1, 0, 0), u), l(h(0, 1, 0), h(1, 1, 0), u), v), l(l(h(0, 0, 1), h(1, 0, 1), u), l(h(0, 1, 1), h(1, 1, 1), u), v), w);
}

/** Outline: the same mesh, inflated and turned inside out. */
export function outline(width: number, color = 0x2a1710) {
  return new THREE.ShaderMaterial({
    uniforms: { uWidth: { value: width }, uColor: { value: col(color) } },
    side: THREE.BackSide,
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      uniform float uWidth;
      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
        // Almost constant thickness on screen: it must not vanish at a run or get fat up close.
        float w = uWidth * clamp(-mv.z / 3.0, 0.45, 2.2);
        mv.xyz += normalize(normalMatrix * objectNormal) * w;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: 'uniform vec3 uColor; void main() { gl_FragColor = vec4(uColor, 1.0); }',
  });
}

/** Paints a three geometry in a flat colour so it can use the same material as the coat. */
export function flat(g: THREE.BufferGeometry, hex: number) {
  const c = col(hex), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** Round patch right underneath: it is what lets you read the height of the jump. */
export const blob = (radius: number) => new THREE.Mesh(
  new THREE.CircleGeometry(radius, 16).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x12201f, transparent: true, opacity: 0.34, fog: false, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
);

/** Cast shadow: the same mesh flattened against the terrain in the direction of the sun. */
export function shadowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      ${COMMON}
      void main() {
        #include <skinbase_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vec4 w = modelMatrix * vec4(transformed, 1.0);
        // The real shadow of such a low sun would be extremely long and come away from the animal.
        w.xz -= uSun.xz / max(uSun.y, 0.52) * max(w.y - groundAt(w.xz), 0.0);
        w.y = groundAt(w.xz) + 0.03;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: 'void main() { gl_FragColor = vec4(0.07, 0.13, 0.17, 0.42); }',
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
    // Each pixel is darkened only once, even if the mesh folds over itself.
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
  });
}

const frustum = new THREE.Frustum(), seen = new THREE.Matrix4(), around = new THREE.Sphere(undefined, 6);
/**
 * Whether a character standing at `at`, or its cast shadow, may be on screen. Skinned meshes and shadows are
 * never culled by three, and drawn three times over they are dear. The sphere leans the way the shadow falls.
 */
export function inView(camera: THREE.Camera, at: { x: number; y: number; z: number }) {
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(seen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  around.center.set(at.x - SUN.x * 2, at.y, at.z - SUN.z * 2);
  return frustum.intersectsSphere(around);
}
