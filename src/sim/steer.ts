import { distanceTo } from './dog';
import { isLow, type World } from './world';

export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Heading from one point to another, with the same convention as the dog: 0 is -Z. */
export const headingTo = (x: number, z: number, tx: number, tz: number) => Math.atan2(-(tx - x), -(tz - z));

export type Avoid = 'tall' | 'all';

/** Checks for obstacles along a straight stretch. */
export function pathBlocked(world: World, x: number, z: number, heading: number, length: number, radius: number, avoid: Avoid) {
  const dx = -Math.sin(heading), dz = -Math.cos(heading);
  for (let t = 0.5; t <= length; t += 0.5) {
    const px = x + dx * t, pz = z + dz * t;
    for (const o of world.obstaclesNear(px, pz)) {
      if (avoid === 'tall' && isLow(o)) continue;
      if (distanceTo(o, px, pz) < o.r + radius) return true;
    }
  }
  return false;
}

const OFFSETS = [0, 0.3, -0.3, 0.6, -0.6, 0.95, -0.95, 1.4, -1.4];

/** The free heading closest to the desired one. */
export function freeHeading(world: World, x: number, z: number, wanted: number, length: number, radius: number, avoid: Avoid) {
  for (const o of OFFSETS) if (!pathBlocked(world, x, z, wanted + o, length, radius, avoid)) return wanted + o;
  return wanted;
}
