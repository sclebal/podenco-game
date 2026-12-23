import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toon } from './style';
import { bramble } from './plants';

/** The bramble you can enter: taller than anything around it, bright green, with dark openings, blackberries and flowers. */
export function paintedDen(marks: THREE.BufferGeometry[]) {
  for (const g of marks) g.setAttribute('sway', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count), 1));
  const build = (detail: boolean) => mergeGeometries([bramble(51, detail).scale(1.02, 1.6, 1.02), bramble(57, false).scale(0.85, 1.95, 0.85), ...marks]);
  return { near: build(true), far: build(false), material: toon({ instanced: true, wind: 0.05, near: true, leaf: true, side: THREE.DoubleSide, rim: 0.5, fill: 0.55 }) };
}
