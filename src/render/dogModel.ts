import * as THREE from 'three';
import type { DogState } from '../sim/dog';

/** A podenco made of basic shapes: tan, white chest and large pointed ears. */
export class DogModel {
  readonly root = new THREE.Group();
  readonly shadow: THREE.Mesh;
  private body = new THREE.Group();
  private legs: { pivot: THREE.Group; phase: number }[] = [];
  private tail: THREE.Mesh;
  private head = new THREE.Group();
  private stride = 0;

  constructor(coat = 0xb8733a, chest = 0xeee3cf) {
    const tan = new THREE.MeshLambertMaterial({ color: coat, flatShading: true });
    const white = new THREE.MeshLambertMaterial({ color: chest, flatShading: true });
    const dark = new THREE.MeshLambertMaterial({ color: 0x2c1c14, flatShading: true });
    const box = (parent: THREE.Object3D, m: THREE.Material, w: number, h: number, l: number, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), m);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    this.root.add(this.body);
    this.body.position.y = 0.36;
    box(this.body, tan, 0.17, 0.2, 0.34, 0, 0.02, -0.13);
    box(this.body, tan, 0.14, 0.15, 0.32, 0, 0.04, 0.16);
    box(this.body, white, 0.12, 0.17, 0.05, 0, 0, -0.31);
    box(this.body, tan, 0.1, 0.24, 0.12, 0, 0.16, -0.31).rotation.x = -0.6;

    this.head.position.set(0, 0.29, -0.4);
    this.body.add(this.head);
    box(this.head, tan, 0.12, 0.11, 0.15, 0, 0, 0);
    box(this.head, tan, 0.065, 0.06, 0.15, 0, -0.02, -0.14);
    box(this.head, dark, 0.045, 0.035, 0.02, 0, -0.005, -0.22);
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16, 4), tan);
      ear.position.set(side * 0.045, 0.12, 0.03);
      ear.rotation.z = -side * 0.18;
      this.head.add(ear);
      box(this.head, dark, 0.01, 0.02, 0.02, side * 0.061, 0.015, -0.05);
    }
    this.tail = box(this.body, tan, 0.03, 0.03, 0.3, 0, 0.14, 0.43);

    for (const [x, z, phase] of [[-0.06, -0.24, 0], [0.06, -0.24, 0.5], [-0.055, 0.26, 2.6], [0.055, 0.26, 3.1]]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, -0.02, z);
      box(pivot, tan, 0.05, 0.22, 0.06, 0, -0.1, 0);
      box(pivot, white, 0.04, 0.16, 0.045, 0, -0.26, 0.01);
      this.body.add(pivot);
      this.legs.push({ pivot, phase });
    }

    // Round shadow on the ground: it is what lets you read the height of the jump.
    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.34, 16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x1a140c, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    );
  }

  update(d: DogState, x: number, y: number, z: number, heading: number, pitch: number, ground: number, dt: number, nose = false) {
    this.stride += dt * (5 + d.speed * 1.35);
    this.root.position.set(x, y, z);
    this.root.rotation.set(pitch, heading, 0, 'YXZ');
    const run = d.airborne ? 0 : Math.min(1, d.speed / 6);
    for (const { pivot, phase } of this.legs) {
      const goal = d.airborne ? (pivot.position.z < 0 ? 0.9 : -0.9) : Math.sin(this.stride + phase) * 0.85 * run;
      pivot.rotation.x += (goal - pivot.rotation.x) * Math.min(1, dt * 25);
    }
    this.body.position.y = 0.36 + Math.abs(Math.sin(this.stride)) * 0.05 * run;
    this.body.rotation.x = Math.sin(this.stride + 1) * 0.09 * run;
    this.body.rotation.z = d.turnRate * 0.07;
    this.head.rotation.x = -this.body.rotation.x * 0.8 - (nose ? 0.95 : 0);
    this.head.position.y = nose ? 0.1 : 0.29;
    this.tail.rotation.x = 0.35 + Math.sin(this.stride) * 0.15;
    this.shadow.position.set(x, ground + 0.03, z);
    this.shadow.scale.setScalar(1 - Math.min(0.5, (y - ground) * 0.4));
  }
}
