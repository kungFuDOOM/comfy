// Tiny meadow dressing: grass tufts, clover and little flowers scattered over grass/lawn tiles. Two InstancedMeshes (two draws),
// capped hard (fewer on phones / low-memory devices), swaying in a shared vertex-shader wind. Pure scenery.
import * as THREE from 'three';
import { hash } from '../art/draw';
import type { Season } from '../time';
import { isReservedTile, isSolidTile, MAP_H, MAP_W, T, terrainAt } from '../world';
import { makeToon } from './materials';
import { inZone, type SightZone } from './nature';
import { windUniforms } from './wind';
import { tileHeight } from './terrain';
import { Batch, G } from './util';

const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const lowMem = ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 2 || (navigator.hardwareConcurrency ?? 8) <= 2;
const CAP = lowMem ? { tuft: 0, flower: 0 } : coarse ? { tuft: 650, flower: 160 } : { tuft: 1500, flower: 380 };

const FLOWER_COLS = ['#ffffff', '#fff3a8', '#ffc2d8', '#ffd9ec', '#d9c8ff', '#ffe0b8'];

// Perf: a tuft is ~110 tris (7 four-sided blades + a tiny low dome), a flower ~200; both are capped instance counts above.
function tuftGeo() {
  const b = new Batch();
  // a soft little mound the blades grow out of, so a tuft reads as a fluffy clump rather than loose spikes
  b.add(new THREE.SphereGeometry(0.05, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), '#e9f6e4', { s: [1, 0.55, 1] });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.4, lean = 0.22 + (i % 3) * 0.13, h = 0.13 + (i % 2) * 0.07 + (i % 3) * 0.025;
    b.add(G.cone(0.019, h, 4), i % 2 ? '#ffffff' : '#e9f6e4', { x: Math.cos(a) * 0.03, y: h / 2, z: Math.sin(a) * 0.03, rx: Math.sin(a) * lean, rz: -Math.cos(a) * lean, s: [1, 1, 0.7] });
  }
  return b.geometry();
}
function flowerGeo() {
  const b = new Batch();
  b.add(G.cyl(0.006, 0.008, 0.13, 5), '#9bd69a', { y: 0.065 });
  // two little leaves on the stem
  for (const sx of [-1, 1]) b.add(G.ball(0.022, 5), '#9bd69a', { x: sx * 0.02, y: 0.05 + (sx > 0 ? 0.02 : 0), rz: -sx * 0.9, s: [1.4, 0.45, 0.8] });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    b.add(G.ball(0.028, 6), '#ffffff', { x: Math.cos(a) * 0.031, y: 0.14, z: Math.sin(a) * 0.031, s: [1, 0.55, 1] });
  }
  b.add(G.ball(0.021, 6), '#ffd45e', { y: 0.15 });
  return b.geometry();
}

export function createTufts() {
  const group = new THREE.Group();
  const windMat = () => {
    const m = makeToon('#ffffff', { ground: true });
    m.vertexColors = true;
    const base = m.onBeforeCompile;
    m.onBeforeCompile = (shader, renderer) => {
      base.call(m, shader, renderer);
      shader.uniforms.uTime = windUniforms.uTime;
      shader.uniforms.uGust = windUniforms.uGust;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uGust;\nvarying float vTuftH;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vTuftH = position.y;
          {
            vec3 ip = vec3(instanceMatrix[3].x, 0.0, instanceMatrix[3].z);
            float ph = uTime * 1.5 + ip.x * 0.8 + ip.z * 0.55;
            float gust = sin(uTime * 0.37 + ip.x * 0.12);
            float amt = position.y * (0.35 + 0.25 * sin(ip.x * 0.37 + ip.z * 0.21));
            transformed.x += (sin(ph) * 0.6 + sin(ph * 2.3 + 1.0) * 0.25 + gust * 0.4) * amt * uGust;
            transformed.z += cos(ph * 0.8 + 0.7) * 0.4 * amt * uGust;
          }`);
      // soft root-to-tip gradient (shaded roots, sunlit tips): reads as fluffy blades for free, no extra geometry
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vTuftH;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb *= mix(0.84, 1.07, smoothstep(0.0, 0.2, vTuftH));`);
    };
    return m;
  };

  type Spot = { x: number; z: number; y: number; ry: number; s: number; r: number };
  const tuftSpots: Spot[] = [], flowerSpots: Spot[] = [];
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    const t = terrainAt(x, y);
    if ((t !== T.Grass && t !== T.Lawn) || isReservedTile(x, y) || isSolidTile(x, y)) continue;
    // keep the very edge of beach-adjacent tiles clear: the smooth shore mesh isn't at this height
    let skip = false;
    for (let dy = -1; dy <= 1 && !skip; dy++) for (let dx = -1; dx <= 1; dx++) if (terrainAt(x + dx, y + dy) === T.Sand) { skip = true; break; }
    if (skip) continue;
    const n = t === T.Lawn ? 1 : 2;
    for (let k = 0; k < n; k++) {
      const r = hash(x * 7 + k * 13, y * 11 + k * 5), r2 = hash(x * 3 + k * 29 + 5, y * 17 + k * 3), r3 = hash(x + k * 41, y * 5 + k * 19);
      const sp: Spot = { x: x + 0.12 + r2 * 0.76, z: y + 0.12 + r3 * 0.76, y: tileHeight(x, y), ry: r * 40, s: 0.8 + r2 * 0.6, r };
      if (r < (t === T.Lawn ? 0.2 : 0.5)) tuftSpots.push(sp);
      else if (r > 0.9) flowerSpots.push(sp);
    }
  }

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  const pick = (list: Spot[], cap: number) => {
    const step = Math.max(1, list.length / Math.max(1, cap)), out: Spot[] = [];
    for (let i = 0; i < list.length && out.length < cap; i += step) out.push(list[Math.floor(i)]);
    return out;
  };
  const build = (geo: THREE.BufferGeometry, list: Spot[]) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, windMat(), list.length);
    im.castShadow = false; im.receiveShadow = true;
    list.forEach((sp, i) => {
      im.setMatrixAt(i, m.compose(p.set(sp.x, sp.y, sp.z), q.setFromEuler(e.set(0, sp.ry, 0)), sc.setScalar(sp.s)));
      im.setColorAt(i, new THREE.Color('#ffffff'));
    });
    group.add(im);
    return im;
  };
  const tuftList = pick(tuftSpots, CAP.tuft), flowerList = pick(flowerSpots, CAP.flower);
  const tuft = CAP.tuft ? build(tuftGeo(), tuftList) : null;
  const flower = CAP.flower ? build(flowerGeo(), flowerList) : null;

  const c = new THREE.Color();
  const beds: { im: THREE.InstancedMesh; list: Spot[]; keep: Float32Array | null }[] = [];
  if (tuft) beds.push({ im: tuft, list: tuftList, keep: null });
  if (flower) beds.push({ im: flower, list: flowerList, keep: null });
  return {
    group,
    /** Fold away whatever grows inside the rectangles (a close-up's foreground); null brings it back. */
    clear(zones: readonly SightZone[] | null) {
      for (const b of beds) {
        if (!zones && !b.keep) continue;
        const a = b.im.instanceMatrix.array as Float32Array;
        if (b.keep) a.set(b.keep); else b.keep = a.slice();
        if (zones) b.list.forEach((sp, i) => { if (inZone(zones, sp.x, sp.z)) b.im.setMatrixAt(i, m.makeScale(0, 0, 0)); }); else b.keep = null;
        b.im.instanceMatrix.needsUpdate = true;
      }
    },
    setSeason(s: Season) {
      if (tuft) {
        tuftList.forEach((sp, i) => tuft.setColorAt(i, c.set(s.grass).multiplyScalar(0.8 + sp.r * 0.3).offsetHSL(0, 0.04, -0.02)));
        tuft.instanceColor!.needsUpdate = true;
      }
      if (flower) {
        flowerList.forEach((sp, i) => flower.setColorAt(i, c.set(FLOWER_COLS[Math.floor(sp.r * 977) % FLOWER_COLS.length])));
        flower.instanceColor!.needsUpdate = true;
        flower.visible = s.id !== 'snowfluff';
      }
    },
    update(_t: number) { /* the shared breeze in wind.ts advances the sway */ },
  };
}
