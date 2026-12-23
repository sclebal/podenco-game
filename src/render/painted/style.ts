import * as THREE from 'three';
import { GRID_SEGS, GRID_SIZE } from '../../sim/world';

export const col = (hex: number) => new THREE.Color(hex);

/** Dawn sun: low and across the line of the run. */
export const SUN = new THREE.Vector3(-0.8, 0.29, -0.53).normalize();

export const PALETTE = {
  sunLight: col(0xffc884).multiplyScalar(1.6),
  shade: col(0x55727f),
  skyLight: col(0x6f93a0),
  zenith: col(0x567a92),
  horizon: col(0xf6cf98),
  fogCool: col(0x9db3ae),
  fogWarm: col(0xf1c896),
};

export const shared = {
  uTime: { value: 0 },
  uSun: { value: SUN },
  uSunLight: { value: PALETTE.sunLight },
  uShade: { value: PALETTE.shade },
  uSkyLight: { value: PALETTE.skyLight },
  uFogCool: { value: PALETTE.fogCool },
  uFogWarm: { value: PALETTE.fogWarm },
  uHeight: { value: null as THREE.Texture | null },
  uLight: { value: null as THREE.Texture | null },
  uNear: { value: 1 },
  uGap: { value: 0.55 }, // m of clear gap around the line between the camera and the dog
  uFocus: { value: new THREE.Vector3(0, -100, 0) },
  uDogs: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(1e4, 0, 1e4)) },
};

/** Ground height as a texture: the shaders know how high each point is. */
export function heightTexture(heights: Float32Array) {
  const w = GRID_SEGS + 1, data = new Uint16Array(w * w);
  for (let i = 0; i < data.length; i++) data[i] = THREE.DataUtils.toHalfFloat(heights[i]);
  const t = new THREE.DataTexture(data, w, w, THREE.RedFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Light, haze and colour of the air: shared by every material. */
export const COMMON = /* glsl */ `
uniform float uTime, uNear, uGap;
uniform vec3 uFocus;
uniform vec3 uSun, uSunLight, uShade, uSkyLight, uFogCool, uFogWarm;
uniform sampler2D uHeight, uLight;

float hash21(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}
float groundAt(vec2 xz) { return texture2D(uHeight, ((xz + ${(GRID_SIZE / 2).toFixed(1)}) / ${(GRID_SIZE / GRID_SEGS).toFixed(4)} + 0.5) / ${(GRID_SEGS + 1).toFixed(1)}).r; }
vec2 lightMap(vec2 xz) { return texture2D(uLight, (xz + ${(GRID_SIZE / 2).toFixed(1)}) / ${GRID_SIZE.toFixed(1)}).rg; }

// 1 in the sun, 0 in the shade. The long shadows are baked and fade with height.
float sunAt(vec3 w, float h) { return mix(lightMap(w.xz).r, 1.0, smoothstep(0.35, 3.2, h)); }

vec3 airColor(vec3 dir) {
  float s = max(dot(normalize(vec3(dir.x, 0.0, dir.z)), normalize(vec3(uSun.x, 0.0, uSun.z))), 0.0);
  return mix(uFogCool, uFogWarm, pow(s, 2.5));
}

// Layered haze: the one in the air grows with distance and another, low one settles in the hollows and the stream.
vec3 applyFog(vec3 c, vec3 w) {
  vec3 v = w - cameraPosition;
  float d = length(v);
  float h = w.y - groundAt(w.xz);
  float air = 1.0 - exp(-max(d - 9.0, 0.0) * 0.019);
  float pool = lightMap(w.xz).g;
  float drift = vnoise(w.xz * 0.09 + vec2(uTime * 0.16, uTime * 0.05)) * 0.7 + vnoise(w.xz * 0.27 - vec2(uTime * 0.11, 0.0)) * 0.3;
  float low = pool * smoothstep(2.1, 0.1, h) * smoothstep(4.0, 24.0, d) * smoothstep(0.2, 0.75, drift);
  vec3 fog = airColor(v / d);
  c = mix(c, fog * 1.06, clamp(low * 0.85, 0.0, 1.0));
  return mix(c, fog, clamp(air, 0.0, 0.96));
}
`;

export interface ToonOptions {
  instanced?: boolean;
  skinned?: boolean;
  wind?: number; // m of sway at the tips
  fade?: boolean; // each copy carries in `melt` how much of it shows: that way one model blends into the next
  push?: boolean; // the grass parts as the dogs go by
  near?: boolean; // dissolves in a dither pattern as the camera gets close
  leaf?: boolean; // thin leaves: they let light through
  rim?: number;
  fill?: number; // warm fill light, so the animals do not go dull against the light
  side?: THREE.Side;
  map?: THREE.Texture; // colour from a texture instead of per vertex
  tint?: number[]; // with a texture: colour it is multiplied by
  patches?: number; // with a texture: 1 = patches on white
}

/**
 * Illustration material: warm light in two soft tones, bluish shade, golden rim light
 * and haze. Colour is per vertex; the \`sway\` attribute says how much the wind moves each point.
 */
export function toon(o: ToonOptions = {}) {
  const defines: Record<string, string> = {};
  if (o.wind) defines.WIND = o.wind.toFixed(3);
  if (o.push) defines.PUSH = '';
  if (o.near) defines.NEARFADE = '';
  if (o.fade) defines.MELT = '';
  if (o.leaf) defines.LEAF = '';
  if (o.map) defines.PAINTED = '';
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uRim: { value: o.rim ?? 0.5 }, uFill: { value: o.fill ?? 0 }, uMap: { value: o.map ?? null }, uTint: { value: new THREE.Vector3(...(o.tint ?? [1, 1, 1])) }, uPatches: { value: o.patches ?? 0 } },
    defines,
    vertexColors: !o.map,
    side: o.side ?? THREE.FrontSide,
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      uniform float uTime;
      uniform vec3 uDogs[4];
      attribute float sway;
      varying vec3 vWorld, vNormalW, vColor;
      #ifdef MELT
        attribute float melt;
        varying float vMelt;
      #endif
      varying float vSway;
      varying vec2 vPaint;
      varying vec3 vRest;
      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        mat4 m = modelMatrix;
        vPaint = uv;
        vRest = position;
        #ifdef PAINTED
          vColor = vec3(1.0);
        #else
          vColor = color;
        #endif
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
          #ifdef USE_INSTANCING_COLOR
            vColor *= instanceColor;
          #endif
        #endif
        vec4 w = m * vec4(transformed, 1.0);
        mat3 m3 = mat3(m);
        vNormalW = m3 * (objectNormal / vec3(dot(m3[0], m3[0]), dot(m3[1], m3[1]), dot(m3[2], m3[2])));
        vSway = sway;
        #ifdef MELT
          vMelt = melt;
        #endif
        #ifdef WIND
          float phase = uTime * 1.9 + w.x * 0.55 + w.z * 0.4;
          float gust = 0.6 + 0.4 * sin(uTime * 0.7 + w.x * 0.11 - w.z * 0.09);
          w.xz += sway * gust * vec2(sin(phase) + 0.3 * sin(phase * 2.7), cos(phase * 0.8)) * float(WIND);
        #endif
        #ifdef PUSH
          for (int i = 0; i < 4; i++) {
            vec2 away = w.xz - uDogs[i].xz;
            float k = smoothstep(0.75, 0.1, length(away)) * sway;
            w.xz += normalize(away + 1e-4) * k * 0.3;
            w.y -= k * 0.1;
          }
        #endif
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform float uRim, uFill;
      uniform sampler2D uMap;
      uniform vec3 uTint;
      uniform float uPatches;
      varying vec2 vPaint;
      varying vec3 vRest;
      varying vec3 vWorld, vNormalW, vColor;
      varying float vSway;
      #ifdef MELT
        varying float vMelt;
      #endif
      void main() {
        #if defined(NEARFADE) || defined(MELT)
          float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
        #endif
        #ifdef MELT
          // Up to 1, it is leaving; above 1, it arrives exactly through the points the other leaves free.
          if (vMelt < 1.0 ? grain >= vMelt : grain < 2.0 - vMelt && vMelt > 1.0) discard;
        #endif
        #ifdef NEARFADE
          float depth = distance(vWorld, cameraPosition);
          float keep = smoothstep(uNear * 0.85, uNear * 1.12, depth);
          // A clear gap between the camera and the main character: nothing covers it.
          vec3 sight = uFocus - cameraPosition;
          float along = dot(vWorld - cameraPosition, sight) / dot(sight, sight);
          if (along < 0.93) keep = min(keep, smoothstep(uGap * 0.9, uGap * 1.12, distance(vWorld, cameraPosition + sight * clamp(along, 0.0, 1.0))));
          if (grain >= keep) discard;
        #endif
        vec3 n = normalize(vNormalW);
        #if !defined(LEAF) && defined(DOUBLE_SIDED)
          n *= gl_FrontFacing ? 1.0 : -1.0;
        #endif
        vec3 v = normalize(cameraPosition - vWorld);
        float h = vWorld.y - groundAt(vWorld.xz);
        float sun = sunAt(vWorld, h);
        float nl = dot(n, uSun);
        float lit = smoothstep(-0.12, 0.62, nl) * sun;
        vec3 base = vColor;
        #ifdef PAINTED
          // Flat patches instead of fur: it is read blurred, and sharp only where it is very dark (eyes, mouth, nose).
          vec3 wash = textureLod(uMap, vPaint, 2.3).rgb, fine = textureLod(uMap, vPaint, 0.0).rgb; // the map comes halved: tools/slim_dog.py
          float ink = smoothstep(0.42, 0.72, 1.0 - dot(fine, vec3(0.3333)) / max(dot(wash, vec3(0.3333)), 0.02) + smoothstep(0.24, 0.1, dot(fine, vec3(0.3333))) * 0.6);
          base = mix(wash, fine, ink);
          float grey = dot(base, vec3(0.3, 0.59, 0.11));
          base = max(mix(vec3(grey), base, 1.12), 0.0) * uTint;
          // Patched coat: white with large patches; head and ears stay coloured except for the blaze.
          float blot = vnoise(vRest.zy * vec2(7.0, 5.0) + vec2(sign(vRest.x) * 3.7 + 9.0, 4.0)) + smoothstep(-0.2, -0.3, vRest.z) * smoothstep(0.5, 0.56, vRest.y) - smoothstep(0.012, 0.004, abs(vRest.x)) * smoothstep(-0.3, -0.36, vRest.z);
          base = mix(base, vec3(0.86, 0.83, 0.76), uPatches * smoothstep(0.6, 0.55, blot) * (1.0 - ink));
          // Liver-coloured nose, at the tip of the muzzle (measured in the rest pose).
          float nose = smoothstep(1.12, 0.92, length((vRest - vec3(0.0, 0.548, -0.452)) / vec3(0.0185, 0.0145, 0.0185)));
          base = mix(base, vec3(0.30, 0.16, 0.14) * (1.0 - 0.6 * ink), nose);
        #endif
        vec3 light = mix(uShade, uSunLight, lit);
        light += uSkyLight * max(n.y, 0.0) * 0.2;
        light += vec3(1.0, 0.8, 0.62) * uFill * (1.0 - lit);
        vec3 c = base * light;
        float back = max(dot(-v, uSun), 0.0);
        #ifdef LEAF
          c += base * vec3(1.35, 1.05, 0.42) * pow(back, 3.0) * sun * (0.35 + vSway * 0.9);
        #endif
        float fres = 1.0 - abs(dot(n, v));
        float rim = smoothstep(0.55, 0.95, fres) * smoothstep(-0.25, 0.4, nl) * (0.35 + 0.65 * back);
        c += uSunLight * mix(base, vec3(0.5, 0.36, 0.2), 0.55) * rim * sun * uRim;
        gl_FragColor = vec4(applyFog(c, vWorld), 1.0);
      }
    `,
  });
}
