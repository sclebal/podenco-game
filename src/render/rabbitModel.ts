import * as THREE from 'three';
import type { RabbitState } from '../sim/rabbit';
import type { World } from '../sim/world';

/** A wild rabbit made of basic shapes. The white tail is what shows most as it flees. */
export class RabbitModel {
  readonly root = new THREE.Group();
  readonly shadow: THREE.Mesh;
  private body = new THREE.Group();
  private ears: THREE.Mesh[] = [];
  private stride = 0;
  private lift = 0;

  constructor() {
    const fur = new THREE.MeshLambertMaterial({ color: 0x9c8468, flatShading: true });
    const white = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x555555, flatShading: true });
    const dark = new THREE.MeshLambertMaterial({ color: 0x241a14, flatShading: true });
    const ball = (m: THREE.Material, r: number, sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), m);
      mesh.scale.set(sx, sy, sz);
      mesh.position.set(x, y, z);
      this.body.add(mesh);
      return mesh;
    };
    this.root.add(this.body);
    this.root.scale.setScalar(1.5); // larger than a real one, to see it on a phone; it does not change the rules
    ball(fur, 0.13, 0.85, 0.95, 1.25, 0, 0.15, 0.06);
    ball(fur, 0.1, 0.85, 0.9, 1.2, 0, 0.15, -0.1);
    ball(fur, 0.075, 0.9, 0.95, 1.2, 0, 0.24, -0.22);
    ball(white, 0.055, 1, 1.1, 0.8, 0, 0.2, 0.22);
    for (const s of [-1, 1]) {
      ball(dark, 0.013, 1, 1, 1, s * 0.058, 0.26, -0.25);
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.17, 4).translate(0, 0.08, 0), fur);
      ear.position.set(s * 0.032, 0.29, -0.18);
      this.body.add(ear);
      this.ears.push(ear);
    }
    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.2, 12).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x1a140c, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    );
  }

  update(r: RabbitState, x: number, z: number, world: World, dt: number) {
    const ground = world.heightAt(x, z);
    const low = r.running ? world.obstaclesNear(x, z).filter((o) => o.kind === 'lowRock' || o.kind === 'log')
      .reduce((top, o) => (Math.hypot(o.x - x, o.z - z) < o.r + o.halfLen + 0.7 ? Math.max(top, o.h) : top), 0) : 0;
    this.lift += (low - this.lift) * Math.min(1, dt * 14);
    this.stride += dt * r.speed * 1.5;
    const run = Math.min(1, r.speed / 5), hop = Math.abs(Math.sin(this.stride));
    this.root.position.set(x, ground + this.lift, z);
    this.root.rotation.y = r.heading;
    this.body.position.y = hop * 0.16 * run;
    this.body.rotation.x = Math.cos(this.stride) * 0.28 * run;
    this.body.scale.set(1, r.running ? 1 : 0.8, 1 + (hop - 0.5) * 0.25 * run);
    for (const ear of this.ears) ear.rotation.x = r.running ? 0.9 : 1.2;
    this.shadow.position.set(x, ground + 0.03, z);
  }
}
