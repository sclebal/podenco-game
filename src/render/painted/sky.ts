import * as THREE from 'three';
import { col, COMMON, PALETTE, shared } from './style';

/** Dawn sky with three painted mountain ranges and haze between them. It goes behind everything. */
export function buildSky() {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uZenith: { value: PALETTE.zenith }, uHorizon: { value: PALETTE.horizon }, uFar: { value: col(0x8ea1ae) }, uMid: { value: col(0x6f877f) }, uNearHill: { value: col(0x4f6a55) } },
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform vec3 uZenith, uHorizon, uFar, uMid, uNearHill;
      varying vec3 vDir;
      float fbm(float a, float f, float seed) {
        // The noise is sampled on a circle so the range closes without a seam.
        vec2 p = vec2(cos(a), sin(a)) * f + seed;
        return vnoise(p) * 0.62 + vnoise(p * 2.7) * 0.27 + vnoise(p * 7.1) * 0.11;
      }
      void main() {
        vec3 d = normalize(vDir);
        float a = atan(d.z, d.x), y = d.y;
        float s = max(dot(d, uSun), 0.0);
        float toward = max(dot(normalize(d.xz), normalize(uSun.xz)), 0.0);
        vec3 horizon = mix(vec3(0.80, 0.82, 0.78), uHorizon, 0.35 + 0.65 * toward);
        vec3 c = mix(horizon, mix(uZenith, vec3(0.78, 0.66, 0.66), 0.25 * toward), smoothstep(0.02, 0.42, y));
        c = mix(vec3(0.95, 0.80, 0.68), c, smoothstep(0.0, 0.16, y + 0.05 * (1.0 - toward)));
        // Wisps of cloud lit from below.
        if (y > 0.09 && y < 0.55) {
          vec2 ring = vec2(cos(a + uTime * 0.001), sin(a + uTime * 0.001));
          float band = vnoise(ring * 3.0 + vec2(y * 26.0)) * 0.65 + vnoise(ring * 9.0 + vec2(y * 70.0)) * 0.35;
          float cloud = smoothstep(0.52, 0.8, band) * smoothstep(0.09, 0.17, y) * smoothstep(0.55, 0.25, y);
          c = mix(c, mix(vec3(0.62, 0.66, 0.74), vec3(1.0, 0.76, 0.6), toward), cloud * 0.75);
        }
        c += vec3(1.0, 0.72, 0.42) * (pow(s, 8.0) * 0.34 + pow(s, 90.0) * 0.55);
        c = mix(c, vec3(1.0, 0.95, 0.78), smoothstep(0.99935, 0.9996, s));

        vec3 air = airColor(d);
        float px = 0.0035;
        // Each range is only worked out below the highest it can reach: the noise is dear.
        if (y < 0.179) {
          float r1 = 0.045 + 0.13 * fbm(a, 2.6, 3.0);
          c = mix(c, mix(mix(uFar, air, 0.3), horizon, smoothstep(r1 - 0.07, r1 - 0.14, y)), smoothstep(r1 + px, r1 - px, y));
        }
        if (y < 0.14) {
          float r2 = 0.015 + 0.115 * fbm(a, 4.2, 17.0) + 0.006 * vnoise(vec2(a * 190.0, 1.0));
          c = mix(c, mix(uMid, air, 0.32 + 0.6 * smoothstep(r2 - 0.005, r2 - 0.07, y)), smoothstep(r2 + px, r2 - px, y));
        }
        if (y < 0.085) {
          float r3 = -0.012 + 0.085 * fbm(a, 6.0, 41.0) + 0.008 * vnoise(vec2(a * 120.0, 4.0));
          c = mix(c, mix(uNearHill, air, 0.34 + 0.66 * smoothstep(r3 - 0.004, r3 - 0.055, y)), smoothstep(r3 + px, r3 - px, y));
        }
        // Below the horizon there is only haze: the distant terrain blends into it.
        c = mix(c, air, smoothstep(-0.02, -0.07, y));
        gl_FragColor = vec4(c + (hash21(gl_FragCoord.xy) - 0.5) / 180.0, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(150, 24, 12), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1; // after the opaque objects: it only paints the gaps
  return mesh;
}
