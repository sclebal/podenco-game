import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import url from '../../assets/dog-rig.glb?url';
import type { DogState } from '../../sim/dog';
import { toon } from './style';
import { blob, outline, shadowMaterial } from './mesh';

export type Coat = 'tan' | 'patched';
const COATS: Record<Coat, { tint: number[]; patches: number }> = {
  tan: { tint: [1, 1, 1], patches: 0 },
  patched: { tint: [1.05, 1.02, 0.95], patches: 1 },
};
const SIZE = 1.14;
const HEAD = /^(neck|head|ear_[LR])\./; // how far she lowers when tracking without stopping her walk

let loading: ReturnType<typeof read> | undefined;
async function read() {
  await MeshoptSimplifier.ready;
  const gltf: GLTF = await new GLTFLoader().loadAsync(url);
  const find = (name: string) => gltf.animations.find((c) => c.name === name)!;
  // The jump brings its own rise; here the game provides it. Only the airborne part is used.
  const jump = find('jump'), rise = jump.tracks.find((t) => t.name === 'root.position')!;
  const flying = [...rise.times].filter((_, i) => rise.values[i * 3 + 1] > 0.01);
  jump.tracks = jump.tracks.filter((t) => t !== rise);
  // Tracking at a walk: the legs from the walk and, separately, the neck and head from the sniffing.
  const part = (from: string, name: string, head: boolean) => {
    const c = find(from).clone();
    c.name = name;
    c.tracks = c.tracks.filter((t) => HEAD.test(t.name) === head);
    return c;
  };
  gltf.animations.push(part('trot', 'trot-legs', false), part('gallop', 'gallop-legs', false), part('sniffing', 'nose', true));
  const stride = (name: string) => (find(name).userData.speed as number) * find(name).duration * SIZE;
  return { gltf, takeoff: flying[0], landing: flying[flying.length - 1], gallop: stride('gallop'), trot: stride('trot') };
}

/** The same mesh with fewer triangles. */
function lighter(g: THREE.BufferGeometry, keep: number) {
  const index = Uint32Array.from(g.index!.array), position = Float32Array.from(g.attributes.position.array);
  const [fewer] = MeshoptSimplifier.simplify(index, position, 3, Math.floor((index.length * keep) / 3) * 3, 0.02);
  const copy = new THREE.BufferGeometry();
  for (const name in g.attributes) copy.setAttribute(name, g.attributes[name]);
  return copy.setIndex(new THREE.BufferAttribute(fewer, 1));
}

/** The dog with a skeleton, painted like the scrubland: flat patches, outline and shadow. */
export class PaintedDog {
  readonly root = new THREE.Group();
  readonly shadow = blob(0.34);
  private body = new THREE.Group();
  private actions = new Map<string, { action: THREE.AnimationAction; weight: number; length: number }>();
  private phase = { gallop: 0, trot: 0, still: 0 };
  private launch = 0; // vertical speed she took off with
  private roll = 0;
  private placed = false;

  private constructor(private mixer: THREE.AnimationMixer, private clips: Awaited<ReturnType<typeof read>>) {
    this.root.add(this.body);
    // Somewhat larger than life, to read her on a phone, and wider: in play she is seen mostly from behind.
    this.root.scale.set(1.32, SIZE, SIZE);
  }

  static async load(coatName: Coat) {
    const clips = await (loading ??= read()), { gltf } = clips;
    const model = clone(gltf.scene), dog = new PaintedDog(new THREE.AnimationMixer(model), clips);
    dog.body.add(model);
    const hero = coatName === 'tan', coat = COATS[coatName], shade = shadowMaterial();
    const meshes: THREE.SkinnedMesh[] = [];
    model.traverse((o) => { if (o instanceof THREE.SkinnedMesh) meshes.push(o); });
    for (const mesh of meshes) {
      // The loose hairs belong in a photo: with an outline they would look like wires.
      if (mesh.name === 'whiskers') { mesh.removeFromParent(); continue; }
      const map = (mesh.material as THREE.MeshStandardMaterial).map!, whole = mesh.geometry;
      map.colorSpace = THREE.NoColorSpace; // here the colours are already for the screen
      const simple = lighter(whole, hero ? 0.4 : 0.25);
      mesh.geometry = hero ? lighter(whole, 0.65) : simple;
      mesh.material = toon({ skinned: true, map, rim: 1, fill: hero ? 0.55 : 0.35, tint: coat.tint, patches: coat.patches });
      mesh.frustumCulled = false;
      const layers: [THREE.BufferGeometry, THREE.Material][] = [[simple, outline(mesh.name.startsWith('ear') ? 0.0042 : 0.0055)], [lighter(whole, 0.08), shade]];
      for (const [geometry, material] of layers) {
        const extra = new THREE.SkinnedMesh(geometry, material);
        extra.bind(mesh.skeleton, mesh.bindMatrix);
        extra.frustumCulled = false;
        if (material === shade) extra.renderOrder = 2;
        mesh.parent!.add(extra);
      }
    }
    for (const clip of gltf.animations) {
      const action = dog.mixer.clipAction(clip);
      action.play().setEffectiveWeight(0);
      dog.actions.set(clip.name, { action, weight: 0, length: clip.duration });
    }
    return dog;
  }

  update(d: DogState, x: number, y: number, z: number, heading: number, pitch: number, ground: number, dt: number, nose = false) {
    this.root.position.set(x, y, z);
    this.root.rotation.set(pitch, heading, 0, 'YXZ');
    // The stride advances with the distance covered, so the paws do not skate.
    this.phase.gallop += (Math.max(d.speed, 4) * dt) / this.clips.gallop;
    this.phase.trot += Math.min(5.5, d.speed / this.clips.trot) * dt;
    this.phase.still += dt;

    const run = THREE.MathUtils.smoothstep(d.speed, 2.4, 3.8), move = THREE.MathUtils.smoothstep(d.speed, 0.15, 0.7);
    const goals: Record<string, number> = {};
    if (d.airborne) goals.jump = 1;
    else {
      const tail = nose ? '-legs' : '';
      goals[`gallop${tail}`] = run;
      goals[`trot${tail}`] = move * (1 - run);
      goals[nose ? 'sniffing' : 'still'] = (1 - move) * (1 - run);
      if (nose) goals.nose = Math.max(run, move);
    }
    const blend = this.placed ? 1 - Math.exp(-16 * dt) : 1;
    this.placed = true;
    for (const [name, a] of this.actions) {
      a.weight += ((goals[name] ?? 0) - a.weight) * blend;
      if (a.weight < 0.01) a.weight = 0;
      a.action.setEffectiveWeight(a.weight);
      if (name.startsWith('gallop')) a.action.time = (this.phase.gallop % 1) * a.length;
      else if (name.startsWith('trot')) a.action.time = (this.phase.trot % 1) * a.length;
      else if (name !== 'jump') a.action.time = this.phase.still % a.length;
    }
    if (d.airborne) {
      this.launch = Math.max(this.launch, d.vy, 0.1);
      const flight = THREE.MathUtils.clamp(0.5 - d.vy / (2 * this.launch), 0, 1); // 0 at take-off, 1 on landing
      this.actions.get('jump')!.action.time = this.clips.takeoff + flight * (this.clips.landing - this.clips.takeoff);
    } else this.launch = 0;
    this.mixer.update(0);

    this.roll += ((d.airborne ? 0 : THREE.MathUtils.clamp(d.turnRate * 0.07 * run, -0.24, 0.24)) - this.roll) * Math.min(1, dt * 12);
    this.body.rotation.z = this.roll;
    this.shadow.position.set(x, ground + 0.03, z);
    this.shadow.scale.setScalar(1 - Math.min(0.5, (y - ground) * 0.4));
  }
}
