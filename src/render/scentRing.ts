import * as THREE from 'three';
import type { Scent } from '../sim/scent';
import { STREAM_HALF_WIDTH, type World } from '../sim/world';

const SEGS = 96, ROWS = 4; // edge, inner, outer, edge: the dark edges separate it from the ground
const EASE = 9; // per second: responds at once, without jumps
const FAINT = new THREE.Color(0xcdbfe0), WARM = new THREE.Color(0xf04fd0), HOT = new THREE.Color(0xff5a1f);

/** The scent ring: a hoop on the terrain that lights up on the side the scent comes from. */
export class ScentRing {
  readonly mesh: THREE.Mesh;
  private pos = new THREE.BufferAttribute(new Float32Array((SEGS + 1) * ROWS * 3), 3);
  private tint = new THREE.BufferAttribute(new Float32Array((SEGS + 1) * ROWS * 4), 4);
  private c = new THREE.Color();
  // Smoothed as a vector: a sudden change of side fades out and lights up again, it does not sweep round the ring.
  private vx = 0;
  private vz = 0;
  private power = 0;
  private aim = 1;

  constructor() {
    const g = new THREE.BufferGeometry(), index: number[] = [];
    for (let i = 0; i < SEGS; i++) for (let r = 0; r < ROWS - 1; r++) {
      const a = i * ROWS + r;
      index.push(a, a + 1, a + ROWS, a + 1, a + ROWS + 1, a + ROWS);
    }
    g.setIndex(index).setAttribute('position', this.pos).setAttribute('color', this.tint);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1; // after the water, which is transparent too
  }

  reset() { this.vx = this.vz = this.power = 0; }

  update(scent: Scent, x: number, z: number, radius: number, world: World, dt: number) {
    const k = 1 - Math.exp(-EASE * dt);
    this.vx += (-Math.sin(scent.heading) * scent.strength - this.vx) * k;
    this.vz += (-Math.cos(scent.heading) * scent.strength - this.vz) * k;
    this.power += (scent.strength - this.power) * k;
    this.aim += (scent.aim - this.aim) * k;
    const aim = this.aim, s = Math.min(1, Math.hypot(this.vx, this.vz) * aim + this.power * (1 - aim)), heading = Math.atan2(-this.vx, -this.vz);
    const wet = world.streamDistance(x, z) < radius + 4;
    const half = 1.25 - 0.85 * s; // radians: with strong scent, narrow and precise
    if (s < 0.5) this.c.lerpColors(FAINT, WARM, s * 2); else this.c.lerpColors(WARM, HOT, s * 2 - 1);
    for (let i = 0; i <= SEGS; i++) {
      const a = (i / SEGS) * Math.PI * 2, off = Math.atan2(Math.sin(a - heading), Math.cos(a - heading));
      // A core that points and a wide tail: from any side you can see which way it grows.
      const side = 0.72 * Math.exp(-((off / half) ** 2) * 1.5) + 0.28 * (0.5 + 0.5 * Math.cos(off));
      const lit = s * (side * aim + 0.55 * s * (1 - aim)); // no side: the whole of it brightens and thickens
      const wide = radius * (0.014 + 0.17 * lit), edge = radius * 0.018, alpha = 0.16 + 0.84 * Math.min(1, lit * 1.5);
      const sin = -Math.sin(a), cos = -Math.cos(a);
      for (let r = 0; r < ROWS; r++) {
        const at = radius + (r < 2 ? -wide : wide) + (r === 0 ? -edge : r === 3 ? edge : 0), px = x + sin * at, pz = z + cos * at, v = i * ROWS + r;
        const inner = r === 1 || r === 2;
        let y = world.heightAt(px, pz) + 0.05;
        // Over the stream it floats: the sheet of water would cover the ring.
        if (wet && world.streamDistance(px, pz) < STREAM_HALF_WIDTH + 0.4) y = Math.max(y, world.heightAt(px, world.streamZ(px)) + 0.2);
        this.pos.setXYZ(v, px, y, pz);
        if (inner) this.tint.setXYZW(v, this.c.r, this.c.g, this.c.b, alpha); else this.tint.setXYZW(v, 0.03, 0.01, 0.03, alpha * 0.5);
      }
    }
    this.pos.needsUpdate = this.tint.needsUpdate = true;
  }
}
