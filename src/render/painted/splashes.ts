import * as THREE from 'three';
import { createRng } from '../../sim/rng';
import type { DogState } from '../../sim/dog';
import { col } from './style';

const PER = 46;

/** What the dogs kick up when running: water in the stream; earth and leaves elsewhere. It depends only on time. */
export class Spray {
  readonly mesh: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private seeds: number[][];
  private water = col(0xe8efe4);
  private dirt = col(0x7a5434);
  private leaf = col(0xb58a3e);

  constructor(dogs: number) {
    const rng = createRng(8), g = new THREE.BufferGeometry();
    this.seeds = Array.from({ length: PER }, () => [rng() - 0.5, rng(), rng(), rng()]);
    for (const [name, size] of [['position', 3], ['color', 3], ['size', 1]] as const) {
      g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(PER * dogs * size), size).setUsage(THREE.DynamicDrawUsage));
    }
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexColors: true, uniforms: { uScale: { value: 400 } },
      vertexShader: /* glsl */ `
        attribute float size;
        uniform float uScale;
        varying vec3 vColor;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(size * uScale / -mv.z, 0.0, 14.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          if (length(gl_PointCoord - 0.5) > 0.5) discard;
          gl_FragColor = vec4(vColor, 1.0);
        }`,
    }));
    this.mesh.frustumCulled = false;
  }

  /** `scale`: pixels one metre takes up at one metre from the camera. */
  update(dog: number, d: DogState, at: THREE.Vector3, t: number, scale: number) {
    const { position, color, size } = this.mesh.geometry.attributes;
    this.mesh.material.uniforms.uScale.value = scale;
    const bx = Math.sin(d.heading), bz = Math.cos(d.heading), wet = d.inStream;
    this.seeds.forEach(([side, up, age, k], i) => {
      const n = dog * PER + i, life = (t * (1.8 + k) + age) % 1, on = !d.airborne && d.speed > 3 && (wet || i < 16);
      const back = 0.15 + life * (wet ? 1.1 : 0.8), out = side * (0.25 + life * (wet ? 1 : 0.4));
      const rise = wet ? (0.5 + up * 0.9) * life * (1 - life) * 2.2 : up * life * (1 - life) * 0.9;
      position.setXYZ(n, at.x + bx * back + bz * out, at.y + 0.03 + rise, at.z + bz * back - bx * out);
      const c = wet ? this.water : k < 0.5 ? this.dirt : this.leaf;
      color.setXYZ(n, c.r, c.g, c.b);
      size.setX(n, on ? (wet ? 0.03 : 0.022) * (1 - life * 0.7) * (0.5 + k) : 0);
    });
    position.needsUpdate = color.needsUpdate = size.needsUpdate = true;
  }
}
