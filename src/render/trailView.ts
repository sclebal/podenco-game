import * as THREE from 'three';
import type { Hunt } from '../sim/hunt';

const MAX = 320;

/** The scent wake: it shrinks with age, instead of becoming transparent. */
export class TrailView {
  readonly mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX);
  private o = new THREE.Object3D();
  private fresh = new THREE.Color(0xc58bff);
  private old = new THREE.Color(0x6d5590);
  private c = new THREE.Color();

  constructor() {
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, this.c); // reserves the colours before the first draw
  }

  update(h: Hunt, life: number, eye: THREE.Vector3) {
    const from = Math.max(0, h.trail.length - MAX);
    let n = 0;
    for (let i = from; i < h.trail.length; i++) {
      const p = h.trail[i], age = (h.time - p.t) / life;
      if (age >= 1) continue;
      const wave = Math.sin(h.time * 3 + i * 0.9);
      // It grows with distance: discreet at your feet and still visible far away.
      const far = Math.hypot(p.x - eye.x, p.z - eye.z);
      const size = Math.min(0.32, 0.045 + far * 0.013) * (1 - age) ** 0.6;
      this.o.position.set(p.x + Math.sin(i * 2.4) * 0.12, h.world.heightAt(p.x, p.z) + 0.14 + age * 0.2 + wave * 0.03, p.z + Math.cos(i * 1.7) * 0.12);
      this.o.rotation.y = i + h.time;
      this.o.scale.set(size, size * 0.7, size);
      this.o.updateMatrix();
      this.mesh.setMatrixAt(n, this.o.matrix);
      this.mesh.setColorAt(n, this.c.lerpColors(this.fresh, this.old, age));
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
