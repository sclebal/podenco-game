import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Config } from '../config';
import { createRng } from '../sim/rng';
import { fringed, fringeOf, smell, type Mote, type Scent } from '../sim/scent';
import { aimedSite, enterable, OLD, searching } from '../sim/search';
import type { Hunt } from '../sim/hunt';
import { HUNTER, type Thicket } from '../stage';
import { HunterModel, type HunterPose } from './painted/hunter';
import { paintedDen } from './painted/bramble';
import { inView } from './painted/mesh';
import { ScentRing } from './scentRing';
import { blob, fadingMaterial, paint } from './scenery';
import { painted } from './style';

const PRINTS = 420, FRINGE = 800;
/** From the dog's eyes, a small ring would be below the screen; from high up it would look tiny. */
const RING_SCALE = { first: 1.8, third: 1, fixed: 1.2 };
const BEHIND = 2.5; // m at which what has already been walked is visible
const DEN_NEAR = 28; // m at which the painted bramble switches to its simple version
const HUNTER_WALK = 40, HUNTER_SPEED = 0.7;

/** A bramble cane that rises and bends over at the tip, with light leaves. */
function cane(angle: number, reach: number, high: number) {
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0.45, 0.6, 0), new THREE.Vector3(reach * 0.8, high * 1.15, 0), new THREE.Vector3(reach, high * 0.9, 0));
  const stem = new THREE.TubeGeometry(curve, 3, 0.045, 3).toNonIndexed();
  const leaves = [0.6, 1].map((t) => {
    const at = curve.getPoint(t);
    return new THREE.OctahedronGeometry(0.14, 0).scale(1, 0.45, 1).translate(at.x, at.y, at.z);
  });
  return mergeGeometries([stem, ...leaves].map((g) => g.rotateY(angle)));
}

/** A bramble to enter, of radius 1: taller and greener than the scrub, with a dark gap at the bottom. */
function den() {
  const rng = createRng(12);
  const leaves = mergeGeometries([
    ...[0, 1, 2, 3, 4].map((i) => {
      const a = (i / 5) * Math.PI * 2;
      return blob(rng, 0.55, Math.cos(a) * 0.55, 0.55 + (i % 2) * 0.15, Math.sin(a) * 0.55, 1.05, 0, 0.4);
    }),
    blob(rng, 0.68, 0, 1.05, 0, 0.95, 1, 0.45),
  ]);
  const canes = mergeGeometries([0, 1, 2, 3, 4, 5, 6].map((i) => cane(i * 0.9, 0.95 + (i % 3) * 0.15, 1.5 + (i % 4) * 0.16)));
  return mergeGeometries([paint(leaves, 0x1e3d16, 0x79a83a, 0, 1.6), mouths(), paint(canes, 0x55602a, 0x9cc04c, 0.5, 1.8), fruit()]);
}

/** Dark openings at ground level: that is the way in. */
function mouths() {
  return paint(mergeGeometries([0, 1, 2, 3].map((i) => new THREE.IcosahedronGeometry(0.34, 0).scale(1.1, 0.9, 0.3).translate(0, 0.22, 0.9).rotateY(i * Math.PI / 2 + 0.6))), 0x0c1208, 0x1a2410, 0, 0.6);
}

/** Blackberries and white flowers on top. */
function fruit(count = 24, size = 1, high = 1.2) {
  const rng = createRng(5);
  const parts = Array.from({ length: count }, (_, i) => {
    const a = i * 2.4, up = rng(), r = 1.02 - up * up * 0.7, y = 0.45 + up * high;
    const g = new THREE.OctahedronGeometry((i % 3 ? 0.095 : 0.12) * size, 0).translate(Math.cos(a) * r, y, Math.sin(a) * r);
    return i % 3 ? paint(g, 0x8e1546, 0xe0356e, y - 0.1, y + 0.4) : paint(g, 0xf4efe0, 0xffffff, y - 0.1, y + 0.1);
  });
  return mergeGeometries(parts);
}

function hunterGeometry() {
  const part = (w: number, h: number, l: number, x: number, y: number, z: number, color: number) =>
    paint(new THREE.BoxGeometry(w, h, l).translate(x, y, z).toNonIndexed(), color, color, 0, 1);
  return mergeGeometries([
    part(0.2, 0.8, 0.22, -0.14, 0.4, 0, 0x4a3b28), part(0.2, 0.8, 0.22, 0.14, 0.4, 0, 0x4a3b28),
    part(0.56, 0.7, 0.32, 0, 1.15, 0, 0x55603a), part(0.5, 0.12, 0.34, 0, 1.38, 0, 0xc8642c), // orange vest
    part(0.28, 0.28, 0.28, 0, 1.66, 0, 0xc99a74), part(0.52, 0.06, 0.52, 0, 1.82, 0, 0x6b4a2c), part(0.3, 0.18, 0.3, 0, 1.92, 0, 0x6b4a2c),
    part(0.06, 1.6, 0.06, 0.42, 0.8, -0.1, 0x7a5a38),
  ]);
}

/** Symbol that floats over the rabbit's bramble when the trail reaches it. */
function sign() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#ffe04a'; g.strokeStyle = '#21180b'; g.lineWidth = 6; g.lineJoin = 'round';
  g.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, r = i % 2 ? 30 : 45;
    g.lineTo(48 + Math.cos(a) * r, 48 + Math.sin(a) * r);
  }
  g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#21180b'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 50px system-ui, sans-serif';
  g.fillText('!', 48, 51);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map, depthTest: false, fog: false });
}

/** Rabbit track: two long feet in front and two short ones behind, facing -Z. */
function printGeometry() {
  const pad = (x: number, z: number, w: number, l: number) => new THREE.CircleGeometry(1, 7).rotateX(-Math.PI / 2).scale(w, 1, l).translate(x, 0, z);
  return mergeGeometries([pad(-0.17, -0.2, 0.1, 0.24), pad(0.17, -0.2, 0.1, 0.24), pad(-0.04, 0.2, 0.08, 0.1), pad(0.05, 0.42, 0.08, 0.1)]);
}

/** A flat arrow pointing to -Z: it says which way the rabbit went even if you go by fast. */
function arrowGeometry(grow: number) {
  const w = 0.36 + grow, tip = -0.42 - grow * 1.5, back = 0.2 + grow, thick = 0.28 + grow * 2.2;
  const shape = [[0, tip], [w, back - thick * 0.3], [w, back + thick * 0.7], [0, tip + thick], [-w, back + thick * 0.7], [-w, back - thick * 0.3]];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(shape.flatMap(([x, z]) => [x, 0, z]), 3));
  g.setIndex([0, 3, 1, 1, 3, 2, 0, 5, 3, 5, 4, 3]);
  return g;
}

/** From dull to vivid: mauve grey, violet, magenta and fiery orange. */
const HEAT = [0x9a93a3, 0xb07cf0, 0xf04fd0, 0xff8a2a].map((c) => new THREE.Color(c));

/** Everything that only exists while searching. It decides nothing: it draws what the player knows. */
export class SearchView {
  readonly root = new THREE.Group();
  private dens: THREE.InstancedMesh; // up close
  private farDens: THREE.InstancedMesh; // from afar: only in the painted style
  private prints = new THREE.InstancedMesh(printGeometry(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }), PRINTS);
  private arrows = new THREE.InstancedMesh(arrowGeometry(0), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }), PRINTS);
  /** The dark edge of each arrow, so it stands out on any ground. */
  private arrowEdge = new THREE.InstancedMesh(arrowGeometry(0.07), new THREE.MeshBasicMaterial({ color: 0x2a1230, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }), PRINTS);
  private motes = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial(), PRINTS);
  private aim = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.45, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0xffd35a, depthTest: false }));
  private hunter = painted ? new HunterModel() : null;
  private plainHunter = new THREE.Mesh(hunterGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  /** On the title screen and in the introduction: where the hunter is. Meanwhile no trails or signals are drawn. */
  staged: HunterPose | null = null;
  /** The brambles of the title screen, which are not part of the game. */
  thickets: readonly Thicket[] = [];
  /** Where the hunter's mouth is, so their voice comes from there. */
  readonly mouth = { x: 0, y: 0, z: 0 };
  private ring = new ScentRing();
  private scent: Scent = { heading: 0, strength: 0, aim: 1 };
  private fringe = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial(), FRINGE);
  /** Dark edge of the specks: on the painted ground, without it they are lost in the grass. */
  private edge = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1.45, 0), new THREE.MeshBasicMaterial({ color: 0x2a1230, side: THREE.BackSide }), FRINGE);
  private fringes: (Mote[] | undefined)[] = [];
  private sign = new THREE.Sprite(sign());
  private shown: number[] = []; // when each stretch was discovered, so it appears as if running
  private of: Hunt | null = null;
  private normal = new THREE.Vector3();
  private turn = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  private o = new THREE.Object3D();
  private c = new THREE.Color();
  private stride = 0;
  private frustum = new THREE.Frustum();
  private sphere = new THREE.Sphere();
  private matrix = new THREE.Matrix4();
  /** A jump now would go into a bramble. */
  get aiming() { return this.aim.visible; }

  constructor() {
    const look = painted ? paintedDen([mouths(), fruit(40, 1.35, 1.7)]) : null, plain = look ? null : den();
    const material = look?.material ?? fadingMaterial();
    this.dens = new THREE.InstancedMesh(look?.near ?? plain!, material, 200);
    this.farDens = new THREE.InstancedMesh(look?.far ?? plain!, material, 200);
    for (const mesh of [this.dens, this.farDens, this.prints, this.arrows, this.motes, this.fringe]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.setColorAt(0, this.c); // reserves the colours before the first draw
      this.root.add(mesh);
    }
    this.edge.instanceMatrix = this.fringe.instanceMatrix; // always in the same place as its speck
    this.arrowEdge.instanceMatrix = this.arrows.instanceMatrix;
    this.arrowEdge.frustumCulled = this.edge.frustumCulled = false;
    this.edge.visible = painted;
    this.sign.renderOrder = 2;
    this.aim.renderOrder = 2;
    this.root.add(this.edge, this.arrowEdge, this.ring.mesh, this.sign, this.aim);
    if (this.hunter) this.root.add(this.hunter.root, this.hunter.shadow); else this.root.add(this.plainHunter);
  }

  /** `body` is where the player is drawn, between two steps. */
  update(h: Hunt, body: THREE.Vector3, camera: THREE.PerspectiveCamera, cfg: Config, now: number, dt: number) {
    const eye = camera.position;
    const s = h.search;
    this.root.visible = !!s;
    if (!s) return;
    const world = h.world, looking = searching(h) && !h.outcome && !this.staged, me = h.dogs[0];
    this.drawDens(h, camera, cfg);

    this.drawPrints(h, looking, now, body, eye, cfg);
    this.drawFringe(h, looking && cfg.search.guide === 'fringe', now, body, cfg);
    this.drawRing(h, looking, body.x, body.z, camera, cfg, dt);
    const at = s.stretches[s.at[0].stretch], den = s.sites[s.rabbitSite];
    this.sign.visible = looking && enterable(s, s.rabbitSite) && ((at.last && s.at[0].i > at.prints.length - 8) || s.mark !== null);
    if (this.sign.visible) {
      this.sign.position.set(den.x, world.heightAt(den.x, den.z) + 3 + Math.sin(now * 3) * 0.08, den.z);
      this.sign.scale.setScalar(1.25 * Math.max(0.75, Math.hypot(den.x - eye.x, den.z - eye.z) * 0.07));
    }

    const target = looking && !s.inside[0] && !me.airborne ? aimedSite(s, me, cfg) : -1;
    this.aim.visible = target >= 0;
    if (target >= 0) {
      const p = s.sites[target];
      this.aim.position.set(p.x, world.heightAt(p.x, p.z) + 1.75 + Math.abs(Math.sin(now * 5)) * 0.2, p.z);
    }

    this.drawHunter(h, camera, dt);
  }

  private drawDens(h: Hunt, camera: THREE.PerspectiveCamera, cfg: Config) {
    const s = h.search!, fog = cfg.render.fogFar * 0.8, eye = camera.position;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let n = 0, m = 0;
    const draw = (p: { x: number; z: number; r: number; rot: number; tall?: number }, done: boolean, shaking: () => number) => {
      // Only the visible ones: they are loose copies and the graphics card does not discard them by itself.
      this.sphere.center.set(p.x, h.world.heightAt(p.x, p.z) + 0.8, p.z);
      this.sphere.radius = p.r * 2;
      const away = Math.hypot(p.x - eye.x, p.z - eye.z);
      if (away > fog || !this.frustum.intersectsSphere(this.sphere)) return;
      // Searched: it is left flattened and dull. With a dog inside, it shakes.
      const shake = shaking();
      this.o.position.set(p.x, h.world.heightAt(p.x, p.z) - 0.05, p.z);
      this.o.rotation.set(shake * 0.5, p.rot, shake);
      this.o.scale.set(p.r * (done ? 1.1 : 1), done ? 0.4 : 1.15 * (p.tall ?? 1), p.r * (done ? 1.1 : 1));
      this.o.updateMatrix();
      const near = !painted || away < DEN_NEAR, mesh = near ? this.dens : this.farDens, k = near ? n++ : m++;
      mesh.setMatrixAt(k, this.o.matrix);
      mesh.setColorAt(k, painted && !done ? this.c.setRGB(1.45, 1.6, 1.05) : this.c.setScalar(done ? 0.45 : 1));
    };
    s.sites.forEach((p, i) => draw(p, s.searched[i], () => s.inside.some((e) => e?.site === i && e.t > cfg.jump.airTime * 0.6) || (s.mark && i === s.rabbitSite && searching(h) && Math.sin(h.time * 5) > 0.3) ? Math.sin(h.time * 38) * 0.09 : 0));
    for (const t of this.thickets) draw(t, false, () => t.shake);
    this.dens.count = n;
    this.farDens.count = m;
    flag(this.dens); flag(this.farDens);
  }

  /**
   * The trail the player has found, more vivid the more recent it is: tracks and, every other one,
   * an arrow towards where the rabbit went. A wave of light runs along it in that direction. Ahead it is visible
   * from afar, to give time to turn at a run; what has already been walked fades quickly.
   */
  private drawPrints(h: Hunt, looking: boolean, now: number, body: THREE.Vector3, eye: THREE.Vector3, cfg: Config) {
    const s = h.search!, world = h.world, sight = cfg.search.printsFar;
    if (this.of !== h) { this.of = h; this.shown = []; this.fringes = []; this.ring.reset(); }
    const at = s.at[0];
    let n = 0, m = 0, a = 0;
    if (looking) s.stretches.forEach((p, k) => {
      if (!s.known[0][k]) return;
      this.shown[k] ??= p.order === 0 && p.trail !== OLD ? now - 9 : now;
      const since = now - this.shown[k];
      p.prints.forEach((q, i) => {
        const seen = cfg.search.prints ? Math.min(1, (1 - Math.hypot(q.x - body.x, q.z - body.z) / (k !== at.stretch ? sight : i >= at.i ? cfg.search.printsAhead : BEHIND)) * 2.5) : 0;
        const pop = Math.min(1, since * 6 - i * 0.05) * seen; // they appear one after another
        if (seen <= 0 || pop <= 0 || n >= PRINTS || a >= PRINTS || m >= PRINTS) return;
        const far = Math.hypot(q.x - eye.x, q.z - eye.z), y = world.heightAt(q.x, q.z);
        const wave = Math.max(0, Math.sin(now * 7 - i * 0.55)) ** 6 * (0.25 + 0.75 * q.fresh);
        const heat = q.fresh * (HEAT.length - 1), low = Math.min(HEAT.length - 2, Math.floor(heat));
        this.c.lerpColors(HEAT[low], HEAT[low + 1], heat - low).multiplyScalar(0.75 + 0.35 * q.fresh + 0.7 * wave);
        // Lying flat on the slope; it grows a little with distance so the trail can be read on a phone.
        this.normal.set(world.heightAt(q.x - 0.4, q.z) - world.heightAt(q.x + 0.4, q.z), 0.8, world.heightAt(q.x, q.z - 0.4) - world.heightAt(q.x, q.z + 0.4)).normalize();
        this.o.position.set(q.x, y + 0.07, q.z);
        this.o.quaternion.setFromUnitVectors(this.up, this.normal).multiply(this.turn.setFromAxisAngle(this.up, q.heading));
        const arrow = i % 2 === 1, mesh = arrow ? this.arrows : this.prints, slot = arrow ? a++ : n++;
        this.o.scale.setScalar(pop * (1.15 + 0.25 * q.fresh) * Math.min(1.9, 1 + far * (arrow ? 0.04 : 0.022)));
        this.o.updateMatrix();
        mesh.setMatrixAt(slot, this.o.matrix);
        mesh.setColorAt(slot, this.c);
        if (Math.hypot(q.x - body.x, q.z - body.z) > sight) return; // the thread of scent, only up close

        const rise = (now * (0.35 + 0.4 * q.fresh) + i * 0.37) % 1, close = Math.min(1, Math.max(0, (far - 1.5) / 4));
        const size = pop * close * Math.min(0.3, 0.05 + far * 0.007) * (0.55 + 0.65 * q.fresh) * Math.sin(Math.PI * rise);
        this.o.position.set(q.x + Math.sin(now * 1.7 + i) * 0.12, y + 0.15 + rise * (0.4 + 0.9 * q.fresh), q.z + Math.cos(now * 1.3 + i) * 0.12);
        this.o.quaternion.identity();
        this.o.scale.set(size, size * 1.7, size);
        this.o.updateMatrix();
        this.motes.setMatrixAt(m, this.o.matrix);
        this.motes.setColorAt(m++, this.c);
      });
    });
    this.prints.count = n; this.motes.count = m;
    this.arrows.count = this.arrowEdge.count = a;
    flag(this.prints); flag(this.arrows); flag(this.motes);
  }

  /**
   * Still scent specks near the ground, around where the trail continues. They are only visible when passing
   * close by, so you have to cross them at a run; on finding the trail they fade and the tracks appear.
   */
  private drawFringe(h: Hunt, looking: boolean, now: number, body: THREE.Vector3, cfg: Config) {
    const s = h.search!, { fringe, fringeSee } = cfg.search;
    let n = 0;
    if (looking) s.stretches.forEach((p, k) => {
      const left = fringed(s, 0, k) ? 1 : this.fringes[k] && this.shown[k] !== undefined ? 1 - (now - this.shown[k]) / 0.6 : 0;
      if (left <= 0) return;
      (this.fringes[k] ??= fringeOf(p, h.seed, fringe)).forEach((m, i) => {
        const seen = Math.min(1, (1 - Math.hypot(m.x - body.x, m.z - body.z) / fringeSee) * 3) * left;
        if (seen <= 0 || n >= FRINGE) return;
        const fresh = p.prints[0].fresh, heat = (p.trail === OLD ? 0 : 0.35 + 0.65 * m.near) * (HEAT.length - 1), low = Math.min(HEAT.length - 2, Math.floor(heat));
        this.c.lerpColors(HEAT[low], HEAT[low + 1], heat - low);
        const size = (painted ? 1.2 : 1) * seen * (0.065 + 0.08 * m.near) * (p.trail === OLD ? 0.6 + 0.4 * fresh : 1);
        this.o.position.set(m.x, h.world.heightAt(m.x, m.z) + 0.16 + 0.05 * Math.sin(now * 2 + i), m.z);
        this.o.quaternion.identity();
        this.o.scale.set(size, size * 1.5, size);
        this.o.updateMatrix();
        this.fringe.setMatrixAt(n, this.o.matrix);
        this.fringe.setColorAt(n++, this.c);
      });
    });
    this.fringe.count = this.edge.count = n;
    flag(this.fringe);
  }

  /** The ring goes with the dog as drawn, not with the one from the last step: that way it does not shake. */
  private drawRing(h: Hunt, looking: boolean, x: number, z: number, camera: THREE.PerspectiveCamera, cfg: Config, dt: number) {
    this.ring.mesh.visible = looking && !h.search!.inside[0] && cfg.search.ring > 0;
    if (!this.ring.mesh.visible) { this.ring.reset(); return; }
    // From the dog's eyes any stone would cover the ring; there is no dog to cover there.
    (this.ring.mesh.material as THREE.Material).depthTest = cfg.camera.mode !== 'first';
    let radius = cfg.search.ring * RING_SCALE[cfg.camera.mode];
    // On an upright phone it did not fit, and the sides were lost: exactly what you need to see when turning.
    const { distance, height, fov } = cfg.camera.calmThird;
    if (cfg.camera.mode === 'third') radius = Math.min(radius, Math.hypot(distance, height) * Math.tan(THREE.MathUtils.degToRad(fov / 2)) * camera.aspect * 0.76);
    this.ring.update(smell(h.search!, 0, h.dogs[0], h.time, cfg, this.scent), x, z, radius, h.world, dt);
  }

  /** The hunter lets you both loose and walks a little way behind. Scenery only. */
  private drawHunter(h: Hunt, camera: THREE.Camera, dt: number) {
    const gone = Math.min(HUNTER_WALK, h.time * HUNTER_SPEED), at = h.world.fromSpawn(HUNTER.x, HUNTER.z - gone);
    if (dt > 0) this.stride += dt;
    const p = this.staged ?? { ...at, y: h.world.heightAt(at.x, at.z), heading: h.world.spawn.heading, walked: gone, walking: gone > 0 && gone < HUNTER_WALK ? 0.6 : 0, pointing: 0 };
    this.mouth.x = p.x; this.mouth.y = p.y + 1.6; this.mouth.z = p.z;
    if (this.hunter) { this.hunter.root.visible = inView(camera, p); this.hunter.update(p, this.stride); return; }
    this.plainHunter.position.set(p.x, p.y + Math.abs(Math.sin(p.walked * 4)) * 0.05, p.z);
    this.plainHunter.rotation.set(0, p.heading, Math.sin(p.walked * 4) * 0.04);
  }
}

function flag(mesh: THREE.InstancedMesh) {
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}
