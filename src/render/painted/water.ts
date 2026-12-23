import * as THREE from 'three';
import { GRID_SIZE, type World } from '../../sim/world';
import { col, COMMON, shared } from './style';

/** The stream: a bed that shows through at the banks, reflected sky, current, foam and glints. */
export function buildStream(world: World) {
  const position: number[] = [], uv: number[] = [], depth: number[] = [], index: number[] = [];
  const across = 8, half = 2.7, step = 0.6;
  let n = 0;
  for (let x = -GRID_SIZE / 2 + 1, along = 0; x < GRID_SIZE / 2 - 1; x += step, n++) {
    const z = world.streamZ(x), slope = world.streamZ(x + 0.5) - world.streamZ(x - 0.5), len = Math.hypot(1, slope);
    along += step * len;
    const level = world.heightAt(x, z) + 0.085;
    for (let k = 0; k <= across; k++) {
      const s = (k / across) * 2 - 1, px = x - (slope / len) * half * s, pz = z + (half * s) / len;
      position.push(px, level, pz);
      uv.push(s * half, along);
      depth.push(level - world.heightAt(px, pz));
    }
    if (n > 0) for (let k = 0; k < across; k++) {
      const a = (n - 1) * (across + 1) + k, b = a + 1, c = a + across + 1, d = c + 1;
      index.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('depth', new THREE.Float32BufferAttribute(depth, 1));
  g.setIndex(index);
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uDeep: { value: col(0x12302f) }, uShallow: { value: col(0x4f5436) } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float depth;
      varying vec3 vWorld;
      varying vec2 vUv;
      varying float vDepth;
      void main() {
        vWorld = position; vUv = uv; vDepth = depth;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform vec3 uDeep, uShallow, uDogs[4];
      varying vec3 vWorld;
      varying vec2 vUv;
      varying float vDepth;
      float wave(vec2 p) { return vnoise(p) + 0.5 * vnoise(p * 2.3 + 7.0); }
      void main() {
        float edge = vDepth + (vnoise(vWorld.xz * 2.2) - 0.5) * 0.09;
        if (edge < 0.0) discard;
        vec2 p = vec2(vUv.x * 2.1, vUv.y * 0.9 - uTime * 1.25);
        vec2 q = vec2(vUv.x * 3.4 + 4.0, vUv.y * 1.7 - uTime * 2.1);
        float h = wave(p) * 0.7 + wave(q) * 0.3;
        vec2 slope = vec2(wave(p + vec2(0.18, 0.0)) - wave(p), wave(p + vec2(0.0, 0.18)) - wave(p)) + 0.5 * vec2(wave(q + vec2(0.2, 0.0)) - wave(q), wave(q + vec2(0.0, 0.2)) - wave(q));
        // Ripples the dogs make as they cross.
        float splash = 0.0;
        for (int i = 0; i < 4; i++) {
          float r = distance(vWorld.xz, uDogs[i].xz);
          float ring = sin(r * 16.0 - uTime * 13.0) * smoothstep(1.5, 0.1, r);
          splash += ring;
          slope += normalize(vWorld.xz - uDogs[i].xz + 1e-4) * ring * 0.35;
        }
        vec3 n = normalize(vec3(-slope.x * 0.55, 1.0, -slope.y * 0.55));
        vec3 v = normalize(cameraPosition - vWorld);
        vec3 r = reflect(-v, n);
        float fres = 0.08 + 0.8 * pow(1.0 - max(dot(v, n), 0.0), 3.0);
        float toward = max(dot(normalize(r.xz), normalize(uSun.xz)), 0.0);
        vec3 sky = mix(vec3(0.30, 0.49, 0.56), vec3(0.98, 0.78, 0.54), pow(toward, 3.0) * (1.0 - clamp(r.y, 0.0, 1.0)));
        float sun = lightMap(vWorld.xz).r;
        vec3 body = mix(uShallow, uDeep, smoothstep(0.05, 0.42, vDepth)) * (0.8 + 0.3 * sun);
        // Elongated reflections of the bank and the sky: bands broken up by the current.
        float streak = smoothstep(0.55, 0.9, vnoise(vec2(vUv.x * 2.8 + slope.x * 2.0, vUv.y * 0.35 - uTime * 0.3)));
        vec3 c = mix(body, sky, clamp(fres + streak * 0.28, 0.0, 0.85));
        float spec = pow(max(dot(r, uSun), 0.0), 60.0);
        c += uSunLight * spec * 1.5 * (0.35 + sun);
        float glint = step(0.93, vnoise(vWorld.xz * 11.0 + vec2(uTime * 1.7, -uTime * 2.3))) * pow(max(dot(r, uSun), 0.0), 5.0);
        c += vec3(1.0, 0.93, 0.72) * glint * 1.6;
        // Foam: a thread along the bank and short streaks that go down with the current.
        float foam = smoothstep(0.022, 0.004, edge - 0.008 * sin(uTime * 2.0 + vUv.y * 3.0)) * smoothstep(0.35, 0.75, vnoise(vWorld.xz * 3.5 + uTime * 0.3)) * 0.7;
        float vein = vnoise(vec2(vUv.x * 5.0 + slope.x * 1.5, vUv.y * 0.8 - uTime * 1.1));
        foam += smoothstep(0.035, 0.0, abs(vein - 0.5)) * smoothstep(0.62, 0.85, vnoise(vec2(vUv.x * 1.6, vUv.y * 0.5 - uTime * 0.7))) * 0.75;
        foam += smoothstep(0.65, 1.2, splash) * 0.5;
        c = mix(c, vec3(0.93, 0.91, 0.82), clamp(foam, 0.0, 0.8));
        float alpha = clamp(smoothstep(0.0, 0.2, edge) * 0.55 + 0.4 + foam, 0.0, 0.97);
        gl_FragColor = vec4(applyFog(c, vWorld), alpha);
      }`,
  });
  const mesh = new THREE.Mesh(g, material);
  g.computeBoundingSphere();
  return mesh;
}
