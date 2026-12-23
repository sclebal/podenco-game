import * as THREE from 'three';
import type { Config } from '../config';
import { type World } from '../sim/world';
import { hole, nearFade } from './scenery';

export interface CameraTarget { x: number; y: number; z: number; heading: number; speed: number; effort: number; airborne: boolean }

/** The two cameras to compare. It only looks at the dog: it never changes the rules. */
export class ChaseCamera {
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.08, 400);
  private yaw = 0;
  private smoothY = 0;
  private stride = 0;
  private sprint = 0;
  private started = false;
  private room = 0; // free distance behind the dog
  private look = new THREE.Vector3();
  private lead = { x: 0, z: 0 };

  reset() { this.started = false; }

  /** Heading that ends up pointing up on screen. */
  get facing() { return this.yaw; }

  update(t: CameraTarget, world: World, cfg: Config, dt: number, prey: { x: number; z: number } | null = null) {
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    const calm = cfg.camera.calm && cfg.camera.mode === 'third';
    if (!this.started) { this.yaw = cfg.camera.mode === 'fixed' ? world.spawn.heading : t.heading; this.lead.x = this.lead.z = 0; this.smoothY = t.y; this.room = (calm ? cfg.camera.calmThird : cfg.camera.third).distance; this.started = true; }
    hole.value.set(0, 0, 0, 0);
    if (cfg.camera.mode === 'fixed') { this.above(t, world, cfg.camera.fixed, ease, prey); return; }
    this.sprint += (t.effort - this.sprint) * ease(5);
    this.stride += dt * (5 + t.speed * 1.35);
    const mode = cfg.camera.mode, c = calm ? cfg.camera.calmThird : cfg.camera[mode];
    const bob = t.airborne ? 0 : Math.sin(this.stride) * c.bob * Math.min(1, t.speed / 6);
    const cam = this.camera;

    if (mode === 'first') {
      const f = cfg.camera.first;
      // Limits how fast the view turns: rounding a rock must not cause a whiplash.
      const most = 4.5 * dt;
      this.yaw += Math.max(-most, Math.min(most, t.heading - this.yaw));
      this.smoothY += (t.y - this.smoothY) * ease(t.airborne ? 60 : 18); // filters out the bumps, not the jump
      const x = t.x - Math.sin(t.heading) * f.forward, z = t.z - Math.cos(t.heading) * f.forward;
      cam.position.set(x, Math.max(this.smoothY + f.height, world.heightAt(x, z) + 0.25) + bob, z); // never underground
      cam.rotation.set(THREE.MathUtils.degToRad(f.pitch), this.yaw, 0, 'YXZ');
      nearFade.value = 0.55;
    } else {
      const f = calm ? cfg.camera.calmThird : cfg.camera.third;
      this.yaw += (t.heading - this.yaw) * ease(f.lag);
      this.smoothY += (t.y - this.smoothY) * ease(calm ? 5 : 12);
      const sx = Math.sin(this.yaw), sz = Math.cos(this.yaw);
      let free = f.distance;
      for (; free > 0.9; free -= 0.1) if (!blocked(t.x + sx * free, t.z + sz * free, world)) break;
      // It moves in fast and out slowly, without jumps from one frame to the next.
      this.room += (free - this.room) * ease(free < this.room ? (calm ? 8 : 14) : calm ? 1.5 : 3);
      const dist = this.room;
      const x = t.x + sx * dist, z = t.z + sz * dist;
      cam.position.set(x, Math.max(this.smoothY + f.height, world.heightAt(x, z) + 0.45) + bob, z);
      cam.lookAt(this.look.set(t.x - sx * f.lookAhead, this.smoothY + 0.35, t.z - sz * f.lookAhead));
      nearFade.value = dist;
    }
    const fov = c.fov + (calm ? 0 : this.sprint * cfg.camera.sprintFov);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }

  /** High view, with the thumb pointing on screen. It never turns. */
  private above(t: CameraTarget, world: World, f: Config['camera']['fixed'], ease: (rate: number) => number, prey: { x: number; z: number } | null) {
    const cam = this.camera, tilt = THREE.MathUtils.degToRad(f.tilt);
    let lx = 0, lz = 0;
    if (prey) {
      const dx = prey.x - t.x, dz = prey.z - t.z, far = Math.hypot(dx, dz), k = Math.min(f.lead, f.leadMax / Math.max(far, 0.01));
      lx = dx * k; lz = dz * k;
    }
    this.lead.x += (lx - this.lead.x) * ease(f.leadEase);
    this.lead.z += (lz - this.lead.z) * ease(f.leadEase);
    this.smoothY += (t.y - this.smoothY) * ease(3);
    const yaw = this.yaw, back = Math.cos(tilt) * f.distance;
    const x = t.x + this.lead.x, z = t.z + this.lead.z;
    const cx = x + Math.sin(yaw) * back, cz = z + Math.cos(yaw) * back;
    cam.position.set(cx, Math.max(this.smoothY + 0.3 + Math.sin(tilt) * f.distance, world.heightAt(cx, cz) + 1.5), cz);
    cam.rotation.set(-tilt, yaw, 0, 'YXZ');
    if (Math.abs(cam.fov - f.fov) > 0.01) { cam.fov = f.fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    // Canopies and bushes between the camera and the dog dissolve around it.
    this.look.set(t.x, t.y + 0.35, t.z).applyMatrix4(cam.matrixWorldInverse);
    const depth = -this.look.z;
    this.look.applyMatrix4(cam.projectionMatrix);
    hole.value.set(this.look.x, this.look.y, 1.5 / (depth * Math.tan(THREE.MathUtils.degToRad(f.fov / 2))), depth - 0.7);
    nearFade.value = 1;
  }
}

function blocked(x: number, z: number, world: World) {
  return world.obstaclesNear(x, z).some((o) => o.kind === 'rock' && Math.hypot(o.x - x, o.z - z) < o.r + 0.25);
}
