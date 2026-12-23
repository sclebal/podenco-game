import * as THREE from 'three';
import { createNoise } from '../../sim/rng';

/** Accumulates triangles with colour, painted normal and sway per vertex. */
export class Builder {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private sway: number[] = [];

  get triangles() { return this.pos.length / 9; }

  vert(p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color, sway = 0) {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.col.push(c.r, c.g, c.b);
    this.sway.push(sway);
  }

  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, n: THREE.Vector3, color: THREE.Color, sway = 0) {
    this.vert(a, n, color, sway);
    this.vert(b, n, color, sway);
    this.vert(c, n, color, sway);
  }

  /** Diamond leaf: four points, two triangles. */
  leaf(at: THREE.Vector3, dir: THREE.Vector3, facing: THREE.Vector3, len: number, width: number, color: THREE.Color, normal: THREE.Vector3, sway = 0) {
    const side = new THREE.Vector3().crossVectors(dir, facing).normalize().multiplyScalar(width / 2);
    const mid = at.clone().addScaledVector(dir, len * 0.45);
    const tip = at.clone().addScaledVector(dir, len);
    const l = mid.clone().add(side), r = mid.clone().sub(side);
    this.tri(at, r, l, normal, color, sway);
    this.tri(l, r, tip, normal, color, sway);
  }

  /** Dented volume; the normal points out from the centre so the light reads it as one mass. */
  blob(rng: () => number, c: THREE.Vector3, rx: number, ry: number, rz: number, color: (p: THREE.Vector3, up: number) => THREE.Color, detail = 1, rough = 0.4, sway = 0) {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const p = g.getAttribute('position');
    const bump = createNoise(Math.floor(rng() * 1e6));
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      n.fromBufferAttribute(p, i);
      const k = 1 - rough / 2 + rough * bump(n.x * 2.3 + n.y * 1.7 + 20, n.z * 2.3 - n.y * 1.1 + 20);
      v.set(c.x + n.x * rx * k, c.y + n.y * ry * k, c.z + n.z * rz * k);
      n.set(n.x / rx, n.y / ry, n.z / rz).normalize();
      this.vert(v, n, color(v, n.y), sway);
    }
    g.dispose();
  }

  /** A tapering tube that follows some points: trunks, branches and stems. */
  tube(points: THREE.Vector3[], radii: number[], sides: number, color: (p: THREE.Vector3, n: THREE.Vector3) => THREE.Color, sway: number[] = []) {
    const rings = points.map((p, i) => {
      const dir = points[Math.min(points.length - 1, i + 1)].clone().sub(points[Math.max(0, i - 1)]).normalize();
      const a = new THREE.Vector3(0.31, 0.02, 0.95).cross(dir).normalize(), b = new THREE.Vector3().crossVectors(dir, a);
      return Array.from({ length: sides }, (_, k) => {
        const t = (k / sides) * Math.PI * 2;
        const n = a.clone().multiplyScalar(Math.cos(t)).addScaledVector(b, Math.sin(t));
        return { p: p.clone().addScaledVector(n, radii[i]), n, s: sway[i] ?? 0 };
      });
    });
    for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < sides; k++) {
      const a = rings[i][k], b = rings[i][(k + 1) % sides], c = rings[i + 1][k], d = rings[i + 1][(k + 1) % sides];
      for (const q of [a, b, c, c, b, d]) this.vert(q.p, q.n, color(q.p, q.n), q.s);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('sway', new THREE.Float32BufferAttribute(this.sway, 1));
    return g;
  }
}
