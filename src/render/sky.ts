// A camera-following sky dome: vertical gradient, a soft sun or moon, and a few broad toy clouds.
// One draw, no shadow, fog off so the horizon color stays the fog's job. Output stays <= 1 so
// daytime pixels never cross the lamp bloom threshold.
import * as THREE from 'three';
import { skyDeep, type LightRig } from './lighting';
import { graphicsQuality } from './quality';
import { view } from '../weather';

const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
varying vec3 vDir;
uniform vec3 uZenith, uHorizon, uCloud, uSun, uSunDir;
uniform float uTime, uNight, uCover, uDetail, uDeep;
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 345.45));
  p += dot(p, p + 34.345);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float hash3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
void main() {
  vec3 dir = normalize(vDir);
  float elev = smoothstep(-0.05, 0.62, dir.y);
  vec3 sky = mix(uHorizon, uZenith, elev);
  // a wide soft glow plus a smaller disc, so the sun or moon reads even in a thin band of sky
  vec3 sunDir = normalize(uSunDir);
  float nd = max(dot(dir, sunDir), 0.0);
  float disc = pow(nd, mix(10.0, 48.0, uNight));
  float glow = pow(nd, mix(2.2, 5.0, uNight));
  sky += uSun * (disc * 0.28 + glow * 0.16) * (1.0 - uNight * 0.35);
  // broad drifting blobs that reach down toward the horizon. One octave on low, two otherwise.
  // angle across the horizon, so a thin band of sky still crosses several soft clouds
  vec2 uv = vec2(atan(dir.x, dir.z) * 1.35, dir.y * 4.0);
  uv += vec2(uTime * 0.015, uTime * 0.004);
  float n = vnoise(uv);
  float n2 = uDetail > 0.5 ? vnoise(uv * 2.1 + 4.2) : n;
  if (atan(dir.x, dir.z) * 1.35 > 3.3) { // due north the angle wraps round: ease into the other end's clouds so no seam shows
    vec2 w = vec2(uv.x - 8.4823, uv.y);
    float k = smoothstep(3.3, 4.2412, atan(dir.x, dir.z) * 1.35), m = vnoise(w);
    n = mix(n, m, k); n2 = mix(n2, uDetail > 0.5 ? vnoise(w * 2.1 + 4.2) : m, k);
  }
  float blobs = smoothstep(0.34, 0.66, n * 0.65 + n2 * 0.35);
  float mask = smoothstep(-0.04, 0.16, dir.y);
  float cloud = blobs * mask * mix(0.7, 1.0, uCover);
  vec3 cloudCol = mix(uCloud, vec3(1.0), 0.45 * (1.0 - uDeep));
  cloudCol = mix(cloudCol, cloudCol * vec3(0.78, 0.82, 0.95), uNight);
  sky = mix(sky, cloudCol, cloud * (0.78 + 0.16 * uCover) * (1.0 - uNight * 0.18));
  float star = step(0.9965, hash3(floor(dir * 170.0)));
  star *= mix(1.0, 1.5 * smoothstep(0.52, 0.12, length(fract(dir * 170.0) - 0.5)), uDeep); // scenes that look up get round stars
  star *= smoothstep(0.15, 0.55, dir.y) * smoothstep(0.4, 0.75, uNight) * (1.0 - cloud);
  sky += vec3(0.95, 0.97, 1.0) * star * 0.85;
  gl_FragColor = vec4(min(sky, vec3(1.0)), 1.0);
}`;

export interface SkyDome {
  object: THREE.Mesh;
  update(cam: THREE.Vector3, t: number, rig: LightRig, seasonId: string): void;
}

export function createSky(): SkyDome {
  const detail = graphicsQuality() === 'low' ? 0 : 1;
  const uniforms = {
    uZenith: { value: new THREE.Color('#8fd0f0') },
    uHorizon: { value: new THREE.Color('#c7eaf6') },
    uCloud: { value: new THREE.Color('#fffdfb') },
    uSun: { value: new THREE.Color('#fff0dc') },
    uSunDir: { value: new THREE.Vector3(0.3, 0.9, 0.3) },
    uTime: { value: 0 },
    uNight: { value: 0 },
    uCover: { value: 0.38 },
    uDetail: { value: detail },
    uDeep: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms, side: THREE.BackSide,
    depthWrite: false, fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(190, 24, 16), mat);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = -10;
  const zenith = new THREE.Color(), horizon = new THREE.Color(), cloud = new THREE.Color(), tint = new THREE.Color();
  return {
    object: mesh,
    update(cam, t, rig, seasonId) {
      mesh.position.copy(cam);
      zenith.copy(rig.sky.zenith);
      horizon.copy(rig.sky.horizon);
      cloud.copy(rig.sky.cloud);
      // a whisper of season in the sky itself (the island's own colors already change)
      if (seasonId === 'blossom') zenith.lerp(tint.set('#f6c4da'), 0.16);
      else if (seasonId === 'cocoa') horizon.lerp(tint.set('#ffd0b4'), 0.12);
      else if (seasonId === 'snowfluff') {
        zenith.lerp(tint.set('#d7e7f8'), 0.28);
        horizon.lerp(tint.set('#eef5fb'), 0.18);
        cloud.lerp(tint.set('#f4f8fc'), 0.2);
      }
      if (skyDeep.k > 0) { zenith.lerp(skyDeep.zenith, skyDeep.k); horizon.lerp(skyDeep.horizon, skyDeep.k); cloud.lerp(skyDeep.cloud, skyDeep.k); }
      uniforms.uZenith.value.copy(zenith);
      uniforms.uHorizon.value.copy(horizon);
      uniforms.uCloud.value.copy(cloud);
      uniforms.uSun.value.copy(rig.sky.sun);
      uniforms.uSunDir.value.copy(rig.sky.sunDir);
      // clouds drift with uTime; hold them still when motion is reduced, the same way the breeze does
      if (!reduced) uniforms.uTime.value = t;
      uniforms.uNight.value = rig.skyNight; uniforms.uDeep.value = skyDeep.k;
      const snowy = seasonId === 'snowfluff' ? 0.15 : 0;
      uniforms.uCover.value = Math.min(1, 0.36 + view.over * 0.55 + snowy);
    },
  };
}
