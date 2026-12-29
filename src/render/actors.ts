// Player + villagers: soft original toy characters. Big round head, small flared outfit, stubby limbs,
// see-through blush cheeks, big glossy eyes with unlit catchlights, and cheetah print somewhere on everyone.
// Perf: there are only ~10 actors on screen, so heads use 40-segment spheres and limbs 18-segment capsules
// (a few thousand triangles per character). The rig numbers below (HEAD_Y, head radii, pivots) are what
// clothes3d.ts / playerActs.ts attach to, so the shapes got smoother without moving any of them.
// The rest of the game only uses the ActorMesh interface below.
import * as THREE from 'three';
import type { Facing } from '../art/characters';
import type { VillagerDef } from '../data';
import type { Look } from '../clothes/types';
import { lookKey } from '../clothes/types';
import { buildCloth, buildHood, buildShoes, chestR, fabric, headExtraOf, legsOf, sleeveOf } from './clothes3d';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cheetahTexture, cheetahToon, contactShadow, makeToon, PALETTE, registerUnlit, toon, vertexToon, type CheetahKind } from './materials';
import { ball, Batch, G, lerpAngle, mat } from './util';

export interface ActorMesh {
  root: THREE.Group;
  /** Rotates around Y, smoothed. */
  setFacing(f: Facing, dt: number): void;
  /** Idle breathing, and a walk/run cycle whose stride follows how far the actor actually moved. */
  animate(t: number, moving: boolean, run?: boolean): void;
  setAlert?(on: boolean): void;
}

const FACE_ANGLE: Record<Facing, number> = { down: 0, right: Math.PI / 2, up: Math.PI, left: -Math.PI / 2 };

type Kind = 'player' | 'dormouse' | 'hamster' | 'hedgehog' | 'bunny' | 'capybara' | 'moth' | 'axolotl' | 'seal' | 'alpaca';
type Fill = string | CheetahKind; // hex color or a cheetah print
const isPrint = (f: Fill): f is CheetahKind => f === 'classic' || f === 'pink';

// ---- proportions (model space, feet on y = 0) ----
const HEAD_Y = 1.0;
const HA = 0.46, HB = 0.39, HC = 0.41; // head ellipsoid radii
const HIP_Y = 0.2;
const LEG_Y = 0.27;
const STEP = 0.22; // swing radius of the shoe, from the hip pivot
const EYE = '#4f2b40';
const BLUSH = '#ff9dbd';
const DEG = Math.PI / 180;

/**
 * -1..1 stride position. Mostly a straight step, so a planted shoe stays put while the body
 * passes over it, with a little sine so the turnaround stays soft.
 */
function strideShape(phase: number): number {
  const linear = Math.asin(Math.sin(phase)) / (Math.PI / 2);
  return linear * 0.8 + Math.sin(phase) * 0.2;
}

/** 1 open, dipping to ~0.12 and back on a short sine so the lids ease shut instead of snapping. */
function eyeBlink(t: number, off: number): number {
  const p = (t + off * 3) % 3.7;
  const dur = 0.16;
  if (p > dur) return 1;
  const shut = Math.sin((p / dur) * Math.PI);
  return 1 - shut * 0.88;
}

/** Point on the head surface. yaw 0 = face front (+z), pitch up. `out` pushes along the radius. */
function on(yaw: number, pitch: number, out = 1): [number, number, number] {
  const y = yaw * DEG, p = pitch * DEG;
  return [HA * Math.sin(y) * Math.cos(p) * out, HB * Math.sin(p) * out, HC * Math.cos(y) * Math.cos(p) * out];
}
const at = (v: [number, number, number]) => ({ x: v[0], y: v[1], z: v[2] });

/** Flared bell outfit profile, relative to the hip: a rolled, rounded hem and a soft shoulder (same size as before). */
const DRESS: [number, number][] = [[0.001, 0], [0.29, 0], [0.33, 0.01], [0.348, 0.035], [0.352, 0.075], [0.342, 0.13], [0.315, 0.2], [0.27, 0.29], [0.222, 0.375], [0.18, 0.448], [0.142, 0.505], [0.1, 0.54], [0.05, 0.556], [0.001, 0.56]];
const BAND: [number, number][] = [[0.3, -0.012], [0.338, -0.004], [0.36, 0.022], [0.368, 0.06], [0.364, 0.11], [0.348, 0.158], [0.322, 0.19], [0.3, 0.2]];
/** Smooth capsule for limbs and ears (more cap rings + sides than G.capsule's default). */
const softCap = (r: number, len: number) => G.capsule(r, len, 8, 18);
/** Small "w" mouth: two soft arcs side by side. (x, y, z) is its centre. */
function wMouth(b: Batch, x: number, y: number, z: number, k = 1, color = '#c0577d', rx = 0.3) {
  for (const sx of [-1, 1]) b.add(G.torus(0.022 * k, 0.0075 * k, 12, Math.PI), color, { x: x + sx * 0.021 * k, y, z, rz: Math.PI, rx });
}
let dressGeo: THREE.BufferGeometry | null = null, bandGeo: THREE.BufferGeometry | null = null, sleeveGeo: THREE.BufferGeometry | null = null, forearmGeo: THREE.BufferGeometry | null = null, legGeo: THREE.BufferGeometry | null = null;
const scaleUv = (g: THREE.BufferGeometry, su: number, sv: number) => {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return g;
};

function fillMat(f: Fill): THREE.MeshToonMaterial {
  const m = makeToon('#ffffff'); // uncached: outfits recolor it
  setFill(m, f);
  return m;
}
function setFill(m: THREE.MeshToonMaterial, f: Fill) {
  const map = isPrint(f) ? cheetahTexture(f) : null;
  if (m.map !== map) { m.map = map; m.needsUpdate = true; }
  m.color.set(isPrint(f) ? '#ffffff' : f);
}

function buildHead(kind: Kind, skin: string, accent: string): THREE.Mesh {
  const b = new Batch();
  b.add(G.ball(1, 40), skin, { s: [HA, HB, HC] });
  // rosy cheeks are soft see-through discs (buildBlush), shared with the player's look
  const earInner = '#ffb3cf';
  switch (kind) {
    case 'player':
      break; // built by buildPlayerHead()
    case 'dormouse':
      for (const sx of [-1, 1]) {
        // big round mouse ears with a soft rim and a pink inner pad
        b.add(G.ball(0.21, 22), skin, { x: sx * 0.36, y: 0.25, z: -0.02, s: [1, 1, 0.5] });
        b.add(G.torus(0.15, 0.022, 22), '#fff4f7', { x: sx * 0.36, y: 0.245, z: 0.07 });
        b.add(G.ball(0.14, 18), earInner, { x: sx * 0.36, y: 0.245, z: 0.06, s: [1, 1, 0.3] });
      }
      b.add(G.ball(0.08, 14), '#ffffff', { ...at(on(0, 66, 1.03)) });
      b.add(G.ball(0.055, 12), '#ffffff', { ...at(on(14, 56, 1.05)) });
      b.add(G.ball(0.04, 12), PALETTE.rose, { ...at(on(0, -6, 1.0)), s: [1.25, 0.9, 0.9] });
      { const m = on(0, -20, 1.0); wMouth(b, m[0], m[1], m[2], 0.9); }
      break;
    case 'hamster': {
      // Dottie Spotwhisk: a round cheetah-spotted hamster. Rosettes are a dark ring with a cream center.
      const rosette = (x: number, y: number, z: number, dir: [number, number, number], k: number) => {
        b.add(G.ball(0.055, 8), accent, { x, y, z, dir, s: [k, 0.28, k * 0.82] });
        const c = 0.012;
        b.add(G.ball(0.024, 6), '#ffe7bf', { x: x + dir[0] * c, y: y + dir[1] * c, z: z + dir[2] * c, dir, s: [k * 0.42, 0.22, k * 0.36] });
      };
      for (const sx of [-1, 1]) {
        b.add(G.ball(0.24, 26), skin, { x: sx * 0.32, y: -0.1, z: 0.08, s: [1.05, 0.92, 0.95] });
        rosette(sx * 0.42, -0.06, 0.22, [sx, 0.1, 0.8], 1);
        rosette(sx * 0.48, -0.16, 0.12, [sx, -0.3, 0.5], 0.75);
      }
      for (const sx of [-1, 1]) {
        b.add(G.ball(0.15, 20), skin, { x: sx * 0.32, y: 0.34, z: -0.02, s: [1.05, 0.95, 0.55] });
        b.add(G.ball(0.09, 16), '#ffb7d2', { x: sx * 0.32, y: 0.33, z: 0.04, s: [0.85, 0.78, 0.35] });
      }
      const spots: [number, number, number][] = [[-16, 58, 1], [20, 60, 0.9], [-46, 48, 0.85], [52, 44, 0.8], [0, 74, 1.05], [-100, 40, 0.7], [108, 42, 0.75], [170, 55, 0.95], [12, 34, 0.6]];
      for (const [yw, pt, k] of spots) {
        const p = on(yw, pt, 1);
        rosette(p[0], p[1], p[2], on(yw, pt), k);
      }
      for (const sx of [-1, 1]) b.add(G.ball(0.03, 6), accent, { ...at(on(sx * 20, -8, 1.02)), s: [0.5, 2.8, 0.45] });
      b.add(G.ball(0.12, 18), '#fff7ea', { ...at(on(0, -18, 0.92)), s: [1.2, 0.78, 0.75] });
      b.add(G.ball(0.038, 12), '#ff8fb0', { ...at(on(0, -12, 1.05)), s: [1.35, 0.9, 0.75] });
      for (const sx of [-1, 1]) {
        const tooth = on(sx * 4, -24, 1.02);
        b.add(G.ball(0.016, 6), '#ffffff', { x: tooth[0], y: tooth[1], z: tooth[2], s: [0.85, 1.35, 0.55] });
      }
      for (const sx of [-1, 1]) {
        for (const tilt of [0.35, 0.05, -0.28]) {
          const dx = sx * 0.9, dy = tilt, dz = 0.55;
          const mag = Math.hypot(dx, dy, dz);
          const len = 0.2;
          b.add(G.capsule(0.006, len), '#fffaf6', {
            x: sx * 0.16 + (dx / mag) * len * 0.55,
            y: -0.12 + (dy / mag) * len * 0.55,
            z: 0.24 + (dz / mag) * len * 0.55,
            dir: [dx / mag, dy / mag, dz / mag],
          });
        }
      }
      break;
    }
    case 'hedgehog': {
      for (const sx of [-1, 1]) {
        b.add(G.ball(0.085, 16), skin, { x: sx * 0.33, y: 0.2, z: 0.08, s: [1, 1, 0.6] });
        b.add(G.ball(0.05, 12), '#ffc4d6', { x: sx * 0.33, y: 0.2, z: 0.12, s: [1, 1, 0.35] });
      }
      // marshmallow quills over the top and back: soft rounded teardrops, not spikes
      for (let ring = 0; ring < 4; ring++) {
        const pitch = 78 - ring * 22, n = ring === 0 ? 4 : 6 + ring * 2;
        for (let i = 0; i < n; i++) {
          const yaw = ring === 0 ? i * 90 + 45 : 62 + (i / (n - 1)) * 236; // skip the face
          const d = on(yaw, pitch);
          b.add(G.ball(0.075, 12), i % 2 ? '#ffd3e2' : '#f7b8cc', { ...at(on(yaw, pitch, 1.06)), dir: [d[0] / HA, d[1] / HB + 0.25, d[2] / HC], s: [1, 1.75, 1] });
        }
      }
      b.add(G.ball(0.1, 18), '#fff7f0', { ...at(on(0, -12, 0.98)), s: [1, 0.8, 0.9] }); // snout
      b.add(G.ball(0.04, 12), EYE, { ...at(on(0, -9, 1.2)), s: [1.2, 0.9, 0.9] });
      b.add(G.ball(0.012, 6), '#ffffff', { ...at(on(-3, -6, 1.25)) }); // a glint on the button nose
      wMouth(b, 0, -0.125, 0.47, 0.65);
      break;
    }
    case 'bunny': {
      // Nimbus: a fog-puff bunny. Long ears (the right one flops), cloudy tufts. The star clip is added in extra().
      const fog = '#f7f4ff', fogDeep = '#e7def8', fogInner = '#ffd0e6';
      for (const sx of [-1, 1]) {
        const floppy = sx === 1;
        const earX = sx * (floppy ? 0.28 : 0.16);
        const earY = floppy ? 0.42 : 0.78;
        const tilt = -sx * (floppy ? 1.05 : 0.12);
        b.add(softCap(0.075, floppy ? 0.34 : 0.42), skin, { x: earX, y: earY, z: floppy ? 0.02 : -0.02, rz: tilt, s: [1, 1, 0.72] });
        b.add(softCap(0.042, floppy ? 0.26 : 0.32), fogInner, { x: earX + sx * 0.01, y: earY, z: floppy ? 0.05 : 0.02, rz: tilt, s: [0.85, 1, 0.4] });
        b.add(G.ball(0.1, 14), fog, { x: sx * 0.18, y: 0.36, z: 0.02, s: [1, 0.8, 0.8] });
      }
      b.add(G.ball(0.14, 18), fog, { ...at(on(0, 62, 1.02)), s: [1.35, 0.7, 0.9] });
      b.add(G.ball(0.1, 16), fogDeep, { ...at(on(-28, 54, 1.04)) });
      b.add(G.ball(0.09, 16), fog, { ...at(on(30, 52, 1.04)) });
      for (const sx of [-1, 1]) b.add(G.ball(0.12, 16), fog, { ...at(on(sx * 70, -8, 1.0)), s: [0.9, 0.85, 0.85] });
      b.add(G.ball(0.11, 16), fog, { ...at(on(0, -16, 0.94)), s: [1.15, 0.72, 0.7] });
      b.add(G.ball(0.032, 12), '#f59ac0', { ...at(on(0, -10, 1.05)), s: [1.3, 0.85, 0.75] });
      const smile = on(0, -26, 1.03);
      b.add(G.torus(0.04, 0.009, 8, Math.PI * 0.85), '#e7a0c0', { x: smile[0], y: smile[1], z: smile[2], rz: Math.PI, rx: 0.3 });
      break;
    }
    case 'alpaca': {
      // Tansy, the traveling merchant: tall banana ears, a big fluffy topknot, woolly cheeks and a soft cream muzzle.
      const wool = '#ffffff';
      for (const sx of [-1, 1]) {
        b.add(softCap(0.07, 0.3), skin, { x: sx * 0.22, y: 0.5, z: -0.04, rz: -sx * 0.32, s: [1, 1, 0.7] });
        b.add(softCap(0.04, 0.2), earInner, { x: sx * 0.22, y: 0.5, z: 0.0, rz: -sx * 0.32, s: [0.85, 1, 0.4] });
        b.add(G.ball(0.12, 16), wool, { ...at(on(sx * 66, -12, 0.99)), s: [0.9, 0.9, 0.85] });
        b.add(G.ball(0.11, 16), wool, { ...at(on(sx * 34, 50, 1.05)) });
        b.add(G.ball(0.085, 14), '#fbf6ff', { ...at(on(sx * 16, 66, 1.1)) }); // extra curls make the topknot read as a cloud
      }
      b.add(G.ball(0.2, 22), wool, { ...at(on(0, 58, 1.0)), s: [1.35, 0.9, 1.1] });
      b.add(G.ball(0.1, 16), '#f6ecfa', { ...at(on(0, 74, 1.12)), s: [1.2, 0.8, 1] });
      b.add(G.ball(0.12, 18), '#fff7ee', { ...at(on(0, -14, 0.98)), s: [1.25, 0.85, 0.9] });
      b.add(G.ball(0.034, 12), '#c0577d', { ...at(on(0, -8, 1.06)), s: [1.4, 0.8, 0.8] });
      const smile = on(0, -26, 1.05);
      b.add(G.torus(0.045, 0.01, 8, Math.PI * 0.9), '#c0577d', { x: smile[0], y: smile[1], z: smile[2], rz: Math.PI, rx: 0.3 });
      break;
    }
    case 'capybara': {
      // Brioche: a boxy, gentle capybara. Tiny ears set back, a big square snout with two nostrils.
      const snout = '#dcb98c';
      for (const sx of [-1, 1]) {
        b.add(G.ball(0.1, 16), skin, { x: sx * 0.31, y: 0.3, z: -0.1, s: [1, 1, 0.6] });
        b.add(G.ball(0.055, 12), '#d99a7d', { x: sx * 0.31, y: 0.3, z: -0.05, s: [1, 1, 0.4] });
      }
      b.add(G.ball(0.2, 26), snout, { ...at(on(0, -12, 0.98)), s: [1.55, 0.98, 1.0] });
      b.add(G.ball(0.07, 16), '#7a4a3a', { ...at(on(0, -2, 1.03)), s: [1.5, 0.8, 0.8] });
      b.add(G.ball(0.018, 8), '#ffffff', { ...at(on(-6, 2, 1.1)) }); // nose glint
      for (const sx of [-1, 1]) b.add(G.ball(0.014, 8), '#5a3328', { ...at(on(sx * 8, -4, 1.12)) });
      const smile = on(0, -26, 1.07);
      b.add(G.torus(0.05, 0.01, 8, Math.PI * 0.9), '#a0714f', { x: smile[0], y: smile[1], z: smile[2], rz: Math.PI, rx: 0.3 });
      // flat-topped fluff
      b.add(G.ball(0.15, 18), skin, { ...at(on(0, 68, 1.0)), s: [1.5, 0.5, 1.0] });
      break;
    }
    case 'moth': {
      // Oolie: a fuzzy pastel moth. Feathery antennae with a curl and a tuft of cheek fluff.
      const fuzz = '#ffffff';
      for (const sx of [-1, 1]) {
        const ax = sx * 0.12;
        b.add(G.capsule(0.018, 0.34, 4, 10), '#c9b8ee', { x: ax + sx * 0.05, y: 0.52, z: 0.0, rz: -sx * 0.5 });
        b.add(G.ball(0.045, 14), accent, { x: ax + sx * 0.2, y: 0.7, z: 0.0 });
        for (let k = 0; k < 4; k++) b.add(G.capsule(0.009, 0.1), '#d9c9f5', { x: ax + sx * (0.08 + k * 0.034), y: 0.55 + k * 0.045, z: 0.0, rz: -sx * 1.0 });
        b.add(G.ball(0.1, 16), fuzz, { x: sx * 0.34, y: -0.08, z: 0.08, s: [1, 1.1, 0.8] });
        b.add(G.ball(0.07, 14), fuzz, { x: sx * 0.38, y: 0.04, z: 0.02, s: [1, 1, 0.8] });
      }
      b.add(G.ball(0.16, 20), fuzz, { ...at(on(0, 58, 1.0)), s: [1.4, 0.62, 0.9] });
      b.add(G.ball(0.045, 14), '#f59ac0', { ...at(on(0, -10, 1.03)), s: [1.3, 0.85, 0.7] });
      { const m = on(0, -22, 1.0); wMouth(b, m[0], m[1], m[2], 0.85); }
      // a pressed flower behind the ear
      for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; b.add(G.ball(0.04, 8), '#ffb3cf', { x: -0.36 + Math.cos(a) * 0.05, y: 0.22 + Math.sin(a) * 0.05, z: 0.1, s: [1, 1, 0.5] }); }
      b.add(G.ball(0.03, 6), '#fff3a8', { x: -0.36, y: 0.22, z: 0.12 });
      break;
    }
    case 'axolotl': {
      // Tuppi: wide head, three feathery gill stalks per side, a giggly grin and a frosting-dipped cap.
      for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) {
        const y = 0.06 + k * 0.12, ang = 0.55 + k * 0.28;
        b.add(G.capsule(0.024, 0.2, 6, 12), accent, { x: sx * (0.5 + k * 0.01), y, z: -0.02, rz: -sx * (1.2 + k * 0.1) });
        b.add(G.ball(0.05, 14), '#ffb3cf', { x: sx * (0.62 + k * 0.03), y: y + 0.08 + k * 0.04, z: -0.02 });
        void ang;
      }
      const smile = on(0, -22, 1.04);
      b.add(G.torus(0.13, 0.014, 12, Math.PI * 0.85), '#c0577d', { x: smile[0], y: smile[1] + 0.02, z: smile[2], rz: Math.PI, rx: 0.3 });
      for (const sx of [-1, 1]) b.add(G.ball(0.014, 6), '#c0577d', { ...at(on(sx * 38, -20, 1.03)) });
      b.add(G.ball(0.14, 20), '#ffffff', { ...at(on(0, 64, 1.0)), s: [1.5, 0.45, 1.1] }); // a baker's cap
      b.add(G.ball(0.12, 18), '#ffffff', { ...at(on(0, 78, 1.0)), s: [1, 0.8, 1] });
      b.add(G.ball(0.035, 8), '#ff6f9c', { ...at(on(10, 84, 1.07)) });
      break;
    }
    case 'seal': {
      // Marlo: a round, sugar-dusted seal. Whisker pad, big dark nose, whiskers, and a lavender keeper's cap.
      const pad = '#fff6fa';
      b.add(G.ball(0.17, 24), pad, { ...at(on(0, -14, 0.98)), s: [1.45, 0.95, 0.95] });
      b.add(G.ball(0.055, 16), '#7a4a6a', { ...at(on(0, -4, 1.04)), s: [1.4, 0.8, 0.8] });
      b.add(G.ball(0.014, 8), '#ffffff', { ...at(on(-5, 0, 1.13)) }); // nose glint
      wMouth(b, 0, -0.15, 0.545, 0.8);
      for (const sx of [-1, 1]) for (const tilt of [0.25, -0.15]) {
        const len = 0.2, ox = sx * 0.1;
        b.add(G.capsule(0.006, len), '#ffffff', { x: ox + sx * len * 0.5, y: -0.14 + tilt * len * 0.5, z: 0.35, rz: -sx * (Math.PI / 2 - tilt) });
      }
      for (const sx of [-1, 1]) b.add(G.ball(0.045, 8), skin, { x: sx * 0.3, y: 0.24, z: -0.04, s: [1, 1, 0.6] });
      const cap = '#a98fd6';
      b.add(G.cyl(0.4, 0.43, 0.05, 20), cap, { y: 0.31, z: 0.0, rx: -0.1 });
      b.add(G.ball(0.3, 22), '#b9a3e6', { y: 0.34, z: -0.02, s: [1, 0.65, 1] });
      b.add(G.torus(0.3, 0.02, 18), PALETTE.gold, { y: 0.34, rx: Math.PI / 2 });
      b.add(G.ball(0.04, 8), PALETTE.gold, { y: 0.54 });
      for (let i = 0; i < 9; i++) b.add(G.ball(0.011, 5), '#ffffff', { ...at(on(((i * 53) % 140) - 70, 10 + ((i * 37) % 50), 1.01)) }); // sugar dust
      break;
    }
  }
  return b.build();
}

/**
 * Villager eyes: big glossy ovals that sit on the head curve. A dark iris fading to a rosy glow at the bottom,
 * a soft upper lid line, and three unlit catchlights so they always sparkle. The geometry is built once and
 * shared by every villager (two meshes each). Blink / expressions scale the whole group around the eye line.
 */
const V_EYE_YAW = 20, V_EYE_PITCH = 4;
let vEyeGeo: { iris: THREE.BufferGeometry; shine: THREE.BufferGeometry } | null = null;
function buildEyes(): THREE.Group {
  const [, ey] = on(V_EYE_YAW, V_EYE_PITCH);
  if (!vEyeGeo) {
    const dark: THREE.BufferGeometry[] = [], shine: THREE.BufferGeometry[] = [];
    const place = new THREE.Matrix4(), q = new THREE.Quaternion(), z = new THREE.Vector3(0, 0, 1), n = new THREE.Vector3(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (const sx of [-1, 1]) {
      const yaw = sx * V_EYE_YAW, p = on(yaw, V_EYE_PITCH, 0.99);
      q.setFromUnitVectors(z, n.set(...nrm(yaw, V_EYE_PITCH)));
      place.compose(pos.set(p[0], p[1] - ey, p[2]), q, one);
      const d = new Batch()
        .add(G.ball(1, 20), EYE, { s: [0.07, 0.088, 0.026] })
        .add(G.ball(1, 16), '#7a3d63', { y: -0.024, z: 0.014, s: [0.054, 0.05, 0.014] })
        .add(G.ball(1, 12), '#e7a0c4', { y: -0.052, z: 0.018, s: [0.034, 0.022, 0.008] })
        .add(G.torus(0.074, 0.01, 16, Math.PI * 0.82), EYE, { y: 0.008, z: 0.014, rz: Math.PI * 0.1, s: [1, 1.14, 0.7] })
        .add(G.torus(0.05, 0.007, 12, Math.PI * 0.7), '#c96b96', { y: -0.05, z: 0.016, rz: Math.PI * 1.05, s: [1.05, 0.7, 0.55] });
      const sh = new Batch()
        .add(G.ball(0.028, 12), '#ffffff', { x: -0.022, y: 0.034, z: 0.028 })
        .add(G.ball(0.012, 8), '#ffffff', { x: 0.026, y: -0.028, z: 0.024 })
        .add(G.ball(0.008, 6), '#fff6fb', { x: 0.006, y: 0.05, z: 0.026 });
      dark.push(d.geometry().applyMatrix4(place));
      shine.push(sh.geometry().applyMatrix4(place));
    }
    vEyeGeo = { iris: mergeGeometries(dark), shine: mergeGeometries(shine) };
  }
  shineMat ??= registerUnlit(new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  const eyes = new THREE.Group();
  eyes.add(new THREE.Mesh(vEyeGeo.iris, vertexToon()), new THREE.Mesh(vEyeGeo.shine, shineMat));
  eyes.position.y = ey;
  return eyes;
}

/** Soft see-through rosy cheeks lying on the head curve (shared material; one small mesh per actor). */
function buildBlush(yaw = 41, pitch = -14): THREE.Mesh {
  const bl = new Batch();
  for (const sx of [-1, 1]) bl.add(G.ball(1, 16), BLUSH, { ...at(on(sx * yaw, pitch, 0.995)), dir: nrm(sx * yaw, pitch), s: [0.09, 0.02, 0.066] });
  blushMat ??= makeToon(BLUSH, { transparent: true, opacity: 0.62 });
  blushMat.depthWrite = false;
  const blush = bl.build(blushMat, false);
  blush.renderOrder = 1;
  return blush;
}

// ---------- the player's face and hair: a soft plush toy look that still reads at a small size ----------
const P_HAIR = '#ffb3d0', P_HAIR_LITE = '#ffd9e8', P_HAIR_TIE = '#f27aa8';
const P_EYE = '#3a1b30', P_EYE_MID = '#71305b', P_EYE_LOW = '#c86c9e', P_LASH = '#2b1322';
const P_EYE_YAW = 22, P_EYE_PITCH = 2;
/** Outward surface normal of the head ellipsoid at a yaw / pitch. */
function nrm(yaw: number, pitch: number): [number, number, number] {
  const p = on(yaw, pitch);
  const n = new THREE.Vector3(p[0] / (HA * HA), p[1] / (HB * HB), p[2] / (HC * HC)).normalize();
  return [n.x, n.y, n.z];
}
let shineMat: THREE.MeshBasicMaterial | null = null;
let blushMat: THREE.MeshToonMaterial | null = null;

/**
 * Player head: skin ball, a sculpted hair cap with a rounded scalloped fringe and a fluffy bob, side locks,
 * little pigtail puffs with ribbon ties, button nose, sweet smile, and see-through rosy cheek discs.
 * `topper` holds the plush ears + sprout that would poke through a hat; the wardrobe hides it under covering hats.
 */
function buildPlayerHead(skin: string): { head: THREE.Mesh; topper: THREE.Mesh; blush: THREE.Mesh } {
  const b = new Batch(), top = new Batch();
  b.add(G.ball(1, 40), skin, { s: [HA, HB, HC] });
  // hair shell: a crown cap all the way round, plus a bob that wraps the back and sides down past the ears
  b.add(new THREE.SphereGeometry(1, 40, 12, 0, Math.PI * 2, 0, 0.98), P_HAIR, { s: [HA * 1.025, HB * 1.035, HC * 1.025] });
  b.add(new THREE.SphereGeometry(1, 36, 18, Math.PI - 0.42, Math.PI + 0.84, 0, 2.0), P_HAIR, { s: [HA * 1.02, HB * 1.03, HC * 1.03] });
  // soft scallops along the back of the bob, a fuller row of seven so the hem reads as one rounded curl
  for (let i = 0; i < 7; i++) b.add(G.ball(0.075, 16), P_HAIR, { ...at(on(122 + i * 19.5, -22 - (i % 2) * 3, 0.98)), s: [1.2, 0.85, 0.8] });
  // rounded fringe: overlapping lobes that melt into one soft scalloped edge, the middle ones a touch higher
  const lobes: [number, number, number, number][] = [[-52, 30, 0.12, 0.1], [-26, 34, 0.13, 0.1], [0, 36, 0.12, 0.09], [26, 34, 0.13, 0.1], [52, 30, 0.12, 0.1]];
  for (const [yaw, pitch, w, h] of lobes) b.add(G.ball(1, 20), P_HAIR, { ...at(on(yaw, pitch, 1.0)), dir: nrm(yaw, pitch), s: [w, 0.06, h] });
  // a soft gloss on the crown, lying on the hair
  for (const sx of [-1, 1]) b.add(G.ball(1, 10), P_HAIR_LITE, { ...at(on(sx * 24, 54, 1.03)), dir: nrm(sx * 24, 54), s: [0.07, 0.012, 0.025] });
  // side locks framing the cheeks
  for (const sx of [-1, 1]) {
    b.add(G.ball(1, 18), P_HAIR, { ...at(on(sx * 66, -6, 0.99)), ry: sx * 66 * DEG, rz: -sx * 0.1, s: [0.065, 0.135, 0.045] });
    // pigtail puffs behind the ears with ribbon ties: a plump puff and a smaller curl tucked under it
    b.add(G.ball(0.095, 18), P_HAIR, { x: sx * 0.465, y: -0.05, z: -0.16, s: [0.8, 1.1, 0.85] });
    b.add(G.ball(0.06, 14), P_HAIR, { x: sx * 0.49, y: -0.14, z: -0.18, s: [0.85, 1, 0.85] });
    b.add(G.ball(0.03, 10), P_HAIR_LITE, { x: sx * 0.495, y: 0.01, z: -0.11 });
    b.add(G.torus(0.05, 0.017, 16), P_HAIR_TIE, { x: sx * 0.42, y: 0.01, z: -0.14, ry: sx * 1.1, rx: 0.3 });
    // little ribbon loops on each tie
    for (const lx of [-1, 1]) b.add(G.ball(0.03, 10), P_HAIR_TIE, { x: sx * 0.415 + lx * 0.028 * Math.cos(sx * 1.1), y: 0.04, z: -0.14 - lx * 0.028 * Math.sin(sx * 1.1), ry: sx * 1.1, rz: lx * 0.5, s: [1.1, 0.7, 0.5] });
  }
  // tiny button nose and a sweet little smile
  b.add(G.ball(0.017, 10), '#ff9cbc', { ...at(on(0, -12, 1.01)), s: [1.35, 0.95, 0.8] });
  const smile = on(0, -23, 1.01);
  b.add(G.torus(0.032, 0.0085, 14, Math.PI * 0.8), '#d65f8f', { x: smile[0], y: smile[1], z: smile[2], rz: Math.PI * 1.1, rx: 0.3 });
  // a tiny sparkle on each cheek
  for (const sx of [-1, 1]) b.add(G.ball(0.011, 8), '#fff4f8', { ...at(on(sx * 36, -7, 1.015)) });
  // plush ears: round outer, a soft contour rim and pink inner padding
  for (const sx of [-1, 1]) {
    const ex = sx * 0.27, ey = 0.29, rz = -sx * 0.35;
    top.add(G.ball(0.135, 22), skin, { x: ex, y: ey, z: -0.04, rz, s: [1, 0.95, 0.62] });
    top.add(G.torus(0.088, 0.02, 22), '#ffd3e4', { x: ex, y: ey - 0.005, z: 0.03, rz });
    top.add(G.ball(0.082, 18), '#ffb0cc', { x: ex, y: ey - 0.005, z: 0.02, rz, s: [1, 0.95, 0.4] });
  }
  // a little sprout on top: a curled stem with two round leaves
  top.add(G.capsule(0.018, 0.08, 6, 12), P_HAIR, { x: 0.03, y: HB * 1.05 + 0.03, z: 0.02, rz: 0.6, rx: -0.25 });
  top.add(G.ball(0.034, 12), P_HAIR_LITE, { x: 0.075, y: HB * 1.05 + 0.08, z: 0.04, s: [1.2, 0.8, 0.9], rz: -0.5 });
  top.add(G.ball(0.026, 10), P_HAIR, { x: 0.02, y: HB * 1.05 + 0.085, z: 0.035, s: [1.2, 0.8, 0.9], rz: 0.6 });
  return { head: b.build(), topper: top.build(), blush: buildBlush() };
}

/**
 * Player eyes: a glossy dark iris with a rosy gradient toward the bottom, a soft upper lash with a wing flick,
 * and two catchlights (big + small, unlit so they always sparkle). Built as one group so blink / expressions
 * scale the whole eye. `closed` is the happy ^^ pair, swapped in for the 'happy' face.
 */
function buildPlayerEyes(): { eyes: THREE.Group; closed: THREE.Mesh } {
  const [, ey] = on(P_EYE_YAW, P_EYE_PITCH);
  const dark: THREE.BufferGeometry[] = [], shine: THREE.BufferGeometry[] = [], shut: THREE.BufferGeometry[] = [];
  const place = new THREE.Matrix4(), q = new THREE.Quaternion(), z = new THREE.Vector3(0, 0, 1), n = new THREE.Vector3(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  for (const sx of [-1, 1]) {
    const yaw = sx * P_EYE_YAW;
    const p = on(yaw, P_EYE_PITCH, 0.99);
    n.set(...nrm(yaw, P_EYE_PITCH));
    q.setFromUnitVectors(z, n);
    place.compose(pos.set(p[0], p[1] - ey, p[2]), q, one);
    // one eye, facing +z with its centre on the head surface
    const d = new Batch()
      .add(G.ball(1, 22), P_EYE, { s: [0.07, 0.09, 0.026] })
      .add(G.ball(1, 18), P_EYE_MID, { y: -0.022, z: 0.014, s: [0.054, 0.054, 0.013] })
      .add(G.ball(1, 14), P_EYE_LOW, { y: -0.05, z: 0.018, s: [0.038, 0.024, 0.008] })
      .add(G.torus(0.076, 0.012, 20, Math.PI * 0.86), P_LASH, { y: 0.006, z: 0.014, rz: Math.PI * 0.08, s: [1, 1.14, 0.7] })
      .add(G.torus(0.052, 0.007, 14, Math.PI * 0.72), '#e7a0c0', { y: -0.052, z: 0.016, rz: Math.PI * 1.04, s: [1.05, 0.72, 0.55] })
      .add(G.capsule(0.011, 0.036, 6, 12), P_LASH, { x: sx * 0.076, y: 0.062, z: 0.01, rz: -sx * 0.95 });
    const s = new Batch()
      .add(G.ball(0.03, 14), '#ffffff', { x: -0.022, y: 0.034, z: 0.028 })
      .add(G.ball(0.013, 10), '#ffffff', { x: 0.026, y: -0.028, z: 0.024 })
      .add(G.ball(0.008, 6), '#fff4f8', { x: 0.004, y: 0.052, z: 0.026 });
    const c = new Batch()
      .add(G.torus(0.056, 0.012, 18, Math.PI * 0.8), P_LASH, { y: -0.02, z: 0.012, rz: Math.PI * 0.1 })
      .add(G.capsule(0.009, 0.026, 6, 12), P_LASH, { x: sx * 0.058, y: -0.004, z: 0.01, rz: -sx * 1.2 });
    dark.push(d.geometry().applyMatrix4(place));
    shine.push(s.geometry().applyMatrix4(place));
    shut.push(c.geometry().applyMatrix4(place));
  }
  shineMat ??= registerUnlit(new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  const eyes = new THREE.Group();
  const iris = new THREE.Mesh(mergeGeometries(dark), vertexToon());
  const glints = new THREE.Mesh(mergeGeometries(shine), shineMat);
  eyes.add(iris, glints);
  eyes.position.y = ey;
  const closed = new THREE.Mesh(mergeGeometries(shut), vertexToon());
  closed.position.y = ey;
  closed.visible = false;
  return { eyes, closed };
}

function bowGeo(b: Batch, color: string, k = 1) {
  for (const sx of [-1, 1]) b.add(G.ball(0.12, 18), color, { x: sx * 0.11 * k, s: [1.05 * k, 0.8 * k, 0.5 * k], rz: sx * 0.25, uv: [0.6, 0.4] });
  b.add(G.ball(0.055, 12), color, { s: k, uv: [0.2, 0.2] });
  return b;
}

interface Spec {
  kind: Kind;
  skin: string;
  accent: string;
  dress: Fill;
  band: Fill;
  shoes: string;
  scale: number;
  bag?: boolean;
  /** Squash the head: x/y/z multipliers (chubby cheeks, etc.). */
  headScale?: [number, number, number];
  /** Nudge the head down so a shorter, rounder body still meets the chin. */
  headDrop?: number;
  /** Widen / shorten the dress (x, y, z). */
  bodyScale?: [number, number, number];
  /** Bigger eyes read younger. 1 is the shared default. */
  eyeScale?: number;
  /** Rounded mitten paws (a thumb nub + pink pad) and button shoes with a cream sole. */
  plush?: boolean;
  /** Add model-level pieces (tail, mist skirt…). May return a per-frame callback (t, walk 0..1). */
  extra?: (parts: { model: THREE.Group; body: THREE.Group; head: THREE.Group }) => ((t: number, walk: number) => void) | void;
}

function build(sp: Spec) {
  const root = new THREE.Group();
  const model = new THREE.Group(); // bobs / turns / squashes

  // shared by every actor: 40 / 36 lathe segments and 18-sided limbs keep silhouettes round, not faceted
  dressGeo ??= scaleUv(G.lathe(DRESS, 40), 2.5, 0.9);
  bandGeo ??= scaleUv(G.lathe(BAND, 36), 2.5, 0.28);
  legGeo ??= softCap(0.075, 0.08).translate(0, -0.1, 0);
  sleeveGeo ??= scaleUv(softCap(0.072, 0.13).translate(0, -0.12, 0), 0.5, 0.4);
  forearmGeo ??= softCap(0.058, 0.12).translate(0, -0.12, 0);

  const dressMat = fillMat(sp.dress), bandMat = fillMat(sp.band);
  const body = new THREE.Group();
  body.position.y = HIP_Y;
  const dress = new THREE.Mesh(dressGeo, dressMat), band = new THREE.Mesh(bandGeo, bandMat);
  dress.castShadow = dress.receiveShadow = band.castShadow = band.receiveShadow = true;
  body.add(dress, band);
  if (sp.bodyScale) body.scale.set(...sp.bodyScale);

  // arms: sleeve in the outfit fabric + round hand
  const arms = [-1, 1].map((sx) => {
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.16, 0.44, 0.01);
    pivot.rotation.z = sx * 0.62;
    const sleeve = new THREE.Mesh(sleeveGeo!, dressMat);
    sleeve.castShadow = true;
    const forearm = new THREE.Mesh(forearmGeo!, toon(sp.skin));
    const hb = new Batch();
    if (sp.plush) {
      // a round mitten paw: soft ball, a little thumb nub to the front and a pink pad on the palm side
      hb.add(G.ball(0.09, 20), sp.skin, { y: -0.27, s: [1, 0.94, 0.95] });
      hb.add(G.ball(0.036, 12), sp.skin, { x: -sx * 0.03, y: -0.255, z: 0.07 });
      hb.add(G.ball(0.034, 12), '#ffc2d6', { x: -sx * 0.072, y: -0.28, z: 0.01, s: [0.45, 1, 1] });
    } else {
      // a soft round paw with a little pink pad on the palm side
      hb.add(G.ball(0.088, 20), sp.skin, { y: -0.27, s: [1, 0.95, 0.96] });
      hb.add(G.ball(0.03, 10), '#ffc2d6', { x: -sx * 0.074, y: -0.282, z: 0.01, s: [0.4, 1, 1] });
    }
    if (sp.bag && sx === 1) {
      // round pink shopping bag with a little heart
      hb.add(G.ball(0.11, 18), PALETTE.pink, { y: -0.48, s: [1.05, 0.95, 0.7] });
      hb.add(G.ball(0.028, 10), '#ff7fa9', { x: -0.02, y: -0.46, z: 0.06 });
      hb.add(G.ball(0.028, 10), '#ff7fa9', { x: 0.02, y: -0.46, z: 0.06 });
      hb.add(G.torus(0.055, 0.012, 14, Math.PI), '#fff6fb', { y: -0.38 });
    }
    const hand = hb.build();
    pivot.add(forearm, sleeve, hand);
    body.add(pivot);
    return { pivot, sx, sleeve };
  });

  // legs: stubby with chunky shoes
  const legs = [-1, 1].map((sx) => {
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.12, LEG_Y, 0);
    const leg = new THREE.Mesh(legGeo!, toon(sp.skin));
    leg.castShadow = true;
    const sb = new Batch().add(G.ball(0.105, 22), sp.shoes, { y: -0.2, z: 0.03, s: [1.05, 0.72, 1.25] });
    // a soft cream sole on everyone; the player's plush shoes also get a round toe button
    sb.add(G.ball(0.108, 22), '#fff4e6', { y: -0.235, z: 0.03, s: [1.06, 0.3, 1.26] });
    if (sp.plush) sb.add(G.ball(0.024, 10), '#fff4e6', { y: -0.17, z: 0.14 });
    const shoe = sb.build();
    pivot.add(leg, shoe);
    return { pivot, leg, shoe };
  });
  const legPivots = legs.map((l) => l.pivot);

  const head = new THREE.Group();
  head.position.y = HEAD_Y + (sp.headDrop ?? 0);
  head.rotation.x = -0.13; // chin up towards the high camera
  const eyeK = sp.eyeScale ?? 1;
  let eyes: THREE.Object3D, closedEyes: THREE.Mesh | null = null, topper: THREE.Mesh | null = null;
  if (sp.kind === 'player') {
    const ph = buildPlayerHead(sp.skin), pe = buildPlayerEyes();
    eyes = pe.eyes; closedEyes = pe.closed; topper = ph.topper;
    head.add(ph.head, ph.topper, ph.blush, eyes, closedEyes);
  } else {
    eyes = buildEyes();
    head.add(buildHead(sp.kind, sp.skin, sp.accent), eyes, buildBlush());
  }
  eyes.scale.set(eyeK, eyeK, 1);

  if (sp.headScale) head.scale.set(...sp.headScale);
  model.add(body, legs[0].pivot, legs[1].pivot, head);
  const tick = sp.extra?.({ model, body, head });
  root.add(contactShadow(1.0 * sp.scale), model);
  const marker = ball(0.09, mat(PALETTE.gold, PALETTE.gold), 0, 2.0 * sp.scale, 0, 8);
  marker.castShadow = false;
  marker.visible = false;
  root.add(marker);

  let expr: Expression = 'sweet';
  let ang = 0, last = -1, walk = 0, phase = 0, runK = 0, hasPrev = false, prevX = 0, prevZ = 0;
  // alert (a villager with something to say today): eases in a happy little hop + wave while they stand idle
  let alert = false, alertK = 0;
  model.rotation.order = 'YXZ'; // yaw first, so the lean tips along the facing direction
  const off = Math.random() * 10;
  const api: ActorMesh & { model: THREE.Group; dressMat: THREE.MeshToonMaterial; bandMat: THREE.MeshToonMaterial; head: THREE.Group; body: THREE.Group; dress: THREE.Mesh; band: THREE.Mesh; arms: typeof arms; legs: typeof legs; topper: THREE.Mesh | null; setExpression(e: Expression): void } = {
    root, model, dressMat, bandMat, head, body, dress, band, arms, legs, topper,
    setFacing(f, dt) { ang = lerpAngle(ang, FACE_ANGLE[f], Math.min(1, dt * 14)); model.rotation.y = ang; },
    animate(t, moving, run = false) {
      const dt = last < 0 ? 0 : Math.min(0.05, Math.max(0, t - last));
      last = t;
      // How far the body actually travelled (tiles). Height ease and teleports don't count as steps.
      let dist = 0;
      if (hasPrev) {
        const d = Math.hypot(root.position.x - prevX, root.position.z - prevZ);
        if (d < 0.75) dist = d;
      }
      prevX = root.position.x; prevZ = root.position.z; hasPrev = true;
      // No travel (a wall, a pause) eases back to idle instead of freezing a stride.
      const travelled = dist > 0.0008;
      const blend = 1 - Math.exp(-dt * 8);
      walk += (((moving && travelled) ? 1 : 0) - walk) * blend;
      // Quicker than the walk blend, still eased, so walk and run melt into each other.
      runK += (((moving && run && travelled) ? 1 : 0) - runK) * (1 - Math.exp(-dt * 16));
      // Run lengthens the step and the arm pump. Stride is the ground one step covers,
      // so a faster run is a quicker cadence and the feet still meet the ground.
      const legAmp = 0.7 + runK * 0.45;
      const armAmp = 0.72 + runK * 0.78;
      const plant = 0.04 + runK * 0.045;
      const stride = Math.max(0.2, 2 * (plant + STEP * Math.sin(legAmp)) * sp.scale);
      if (dist > 0.0004) phase = (phase + (dist / stride) * Math.PI) % (Math.PI * 2);
      const w = walk, idle = 1 - w;
      const s = strideShape(phase);
      const legAngle = Math.asin(Math.max(-1, Math.min(1, s * Math.sin(legAmp)))) * w;
      const hop = Math.abs(Math.cos(phase)); // up as the feet pass, down as one lands
      const br = Math.sin(t * 2.3 + off);
      const lift = (0.034 + runK * 0.07) * w;
      // Both feet tuck up for a short hop at the top of the bounce. Walking leaves this at zero.
      const crest = Math.max(0, (hop - 0.93) / 0.07);
      const air = runK * crest * crest * 0.09 * w;
      const sq = (hop - 0.45) * w * (0.65 + runK * 0.45);
      model.position.y = (hop * (0.045 + runK * 0.11) + air) * w * sp.scale + Math.sin(t * 2.1 + off) * 0.008 * idle;
      model.rotation.x = (0.06 + runK * 0.24) * w; // a little lean on a walk, a clear tip forward while running
      // stretch tall at the top of a step, squash wide as a foot lands
      model.scale.set(sp.scale * (1 - sq * 0.09), sp.scale * (1 + sq * (0.15 + runK * 0.05)), sp.scale * (1 - sq * 0.09));
      // idle: a slow, gentle weight shift from foot to foot under the breathing
      const shift = Math.sin(t * 0.55 + off * 1.3);
      model.rotation.z = s * (0.04 + runK * 0.04) * w + shift * 0.022 * idle;
      body.rotation.y = s * (0.06 + runK * 0.08) * w;
      // breathing fades out as the stride fades in
      body.scale.set(1 - br * 0.018 * idle, 1 + br * 0.046 * idle, 1 - br * 0.018 * idle);
      head.position.y = HEAD_Y + br * 0.016 * idle - (1 - hop) * (0.016 + runK * 0.018) * w;
      head.rotation.y = s * (0.045 + runK * 0.06) * w;
      head.rotation.z = Math.sin(t * 1.1 + off) * 0.035 * idle - shift * 0.02 * idle - s * (0.045 + runK * 0.03) * w;
      // Arms oppose the same-side leg: positive X swings the limb backward. Run carries both arms forward.
      for (const a of arms) {
        a.pivot.rotation.x = -a.sx * s * armAmp * w - runK * 0.3 * w + br * 0.045 * idle;
        a.pivot.rotation.z = a.sx * (0.62 - (0.08 + runK * 0.22) * w);
      }
      // Left foot is forward when s > 0, and lifts while it swings forward (cos > 0).
      // `air` tucks both feet at the crest, a short moment with nothing on the ground.
      const swing = Math.cos(phase);
      legPivots[0].rotation.x = -legAngle;
      legPivots[1].rotation.x = legAngle;
      legPivots[0].position.y = LEG_Y + Math.max(0, swing) * lift + air;
      legPivots[1].position.y = LEG_Y + Math.max(0, -swing) * lift + air;
      legPivots[0].position.z = s * plant * w;
      legPivots[1].position.z = -s * plant * w;
      // the alert greeting: every few seconds a happy bounce and a little wave of the right paw (idle only)
      alertK += ((alert ? 1 : 0) - alertK) * blend;
      const greet = alertK * idle;
      if (greet > 0.01) {
        const gp = ((t + off) % 4.2) / 4.2;
        const up = Math.min(1, gp / 0.08) * (1 - Math.min(1, Math.max(0, (gp - 0.34) / 0.08)));
        const hopG = Math.max(0, Math.sin(Math.min(1, gp / 0.18) * Math.PI)) * (gp < 0.18 ? 1 : 0);
        model.position.y += hopG * 0.07 * sp.scale * greet;
        const sqG = hopG > 0 ? (0.5 - hopG) * 0.06 : 0;
        model.scale.y *= 1 + sqG * greet; model.scale.x *= 1 - sqG * 0.5 * greet; model.scale.z *= 1 - sqG * 0.5 * greet;
        const a = arms[1];
        a.pivot.rotation.z = a.sx * (0.62 + (1.75 + Math.sin(t * 15) * 0.28) * up * greet);
        a.pivot.rotation.x += -0.25 * up * greet;
        head.rotation.z += Math.sin(t * 6) * 0.06 * up * greet;
      }
      // the player's plush ears give a soft springy bounce on each step (scale only: nothing pivots or detaches)
      if (topper) topper.scale.y = 1 + ((1 - hop) * (0.03 + runK * 0.03) * w + br * 0.008 * idle);
      const ex = EXPR[expr];
      eyes.scale.x = eyeK * ex.x;
      eyes.scale.y = Math.min(ex.y, eyeBlink(t, off)) * eyeK;
      if (closedEyes) {
        // the happy face swaps the open eyes for ^^ arcs
        const shut = !!ex.closed;
        closedEyes.visible = shut;
        eyes.visible = !shut;
        closedEyes.scale.set(eyeK * ex.x, eyeK, 1);
      }
      marker.position.y = 2.0 * sp.scale + Math.sin(t * 3) * 0.06;
      tick?.(t, w);
    },
    setAlert(on) { marker.visible = on; alert = on; },
    setExpression(e) { expr = e; },
  };
  api.animate(0, false);
  last = -1;
  hasPrev = false;
  return api;
}

/** Handmade accessories (item ids of kind 'accessory') as tiny props on the player's head. */
function buildAccessories(): Record<string, THREE.Object3D> {
  const pin = (o: THREE.Object3D, yaw: number, pitch: number, tilt = 0) => {
    o.position.set(...on(yaw, pitch, 1.07)); // sits on the hair, clear of the fringe
    o.lookAt(o.position.clone().multiplyScalar(2)); // face straight out from the head (no parent yet: local = world)
    o.rotateZ(tilt);
    o.scale.setScalar(1.45);
    o.visible = false;
    return o;
  };
  // ribbon bow clip: a rosy bow with a white knot, on the right of the bangs
  const bowClip = bowGeo(new Batch(), '#ff7fa9', 0.7).add(G.ball(0.03, 8), '#ffffff', { z: 0.02 }).build();
  // seashell hair clip: a little scalloped fan, left side by the ear
  const shell = new Batch();
  for (let i = -2; i <= 2; i++) shell.add(G.ball(0.045, 8), i % 2 ? '#ffc8b6' : '#ffe2d4', { x: Math.sin(i * 0.36) * 0.05, y: Math.cos(i * 0.36) * 0.05, rz: -i * 0.36, s: [0.55, 1.45, 0.4] });
  shell.add(G.ball(0.03, 8), '#ffb3a0', { y: -0.005, s: [1.3, 0.8, 0.6] });
  // moonpetal pin: five lilac petals around a golden heart
  const petal = new Batch();
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; petal.add(G.ball(0.042, 8), i % 2 ? '#e6cbff' : '#d8b8ff', { x: Math.cos(a) * 0.05, y: Math.sin(a) * 0.05, rz: a, s: [1.25, 0.75, 0.4] }); }
  petal.add(G.ball(0.03, 8), PALETTE.gold, { z: 0.01 });
  // fortune star clip: a chubby gold star with a rosy heart
  const fortune = new Batch();
  for (let i = 0; i < 5; i++) { const a = Math.PI / 2 + (i / 5) * Math.PI * 2; fortune.add(G.cone(0.032, 0.075, 6), '#ffc95c', { x: Math.cos(a) * 0.045, y: Math.sin(a) * 0.045, dir: [Math.cos(a), Math.sin(a), 0], s: [1, 1, 0.55] }); }
  fortune.add(G.ball(0.045, 10), '#ffc95c', { s: [1, 1, 0.55] }).add(G.ball(0.02, 8), '#ff8fb6', { z: 0.026 });
  return {
    fortune_star: pin(fortune.build(vertexToon(PALETTE.gold)), -40, 34, 0.25),
    bow_pin: pin(bowClip, 30, 40, -0.3),
    shell_charm: pin(shell.build(), -52, 14, 0.2),
    petal_pin: pin(petal.build(vertexToon(PALETTE.gold)), 44, 24, 0.4),
  };
}

/** The player's toy rig: the activity animator (playerActs.ts) poses these joints on top of idle / walk. */
/** Photo-mode faces: how the shared eye mesh is stretched (x wide, y tall; a thin y reads as closed, smiling eyes). */
export type Expression = 'sweet' | 'happy' | 'dreamy' | 'wow';
const EXPR: Record<Expression, { x: number; y: number; closed?: boolean }> = {
  sweet: { x: 1, y: 1 }, happy: { x: 1.12, y: 0.26, closed: true }, dreamy: { x: 1.02, y: 0.55 }, wow: { x: 1.16, y: 1.2 },
};

export interface PlayerRig {
  setExpression(e: Expression): void;
  root: THREE.Group; model: THREE.Group; body: THREE.Group; head: THREE.Group;
  arms: { pivot: THREE.Group; sx: number }[];
  legs: { pivot: THREE.Group }[];
}

export function createPlayerMesh(): ActorMesh & PlayerRig & { setLook(l: Look): void; setAccessory(id: string | null): void } {
  const a = build({
    kind: 'player', skin: '#ffe9f4', accent: PALETTE.pink, dress: '#fff1e0', band: 'pink', shoes: '#ff8fb8',
    // chibi: a bigger head over a soft, round little body
    scale: 1, headScale: [1.14, 1.1, 1.12], headDrop: -0.04, bodyScale: [1.08, 0.92, 1.08], eyeScale: 1.06, plush: true,
  });
  // the wardrobe draws the clothes; the stock dress / hem of the shared body stay hidden
  a.dress.visible = a.band.visible = false;
  const accessories = buildAccessories();
  a.head.add(...Object.values(accessories));
  // a soft rounded Peter Pan collar with a little bow, recoloured from whatever top / dress is worn
  const collarGeo = new Batch();
  // built around z = 0 and pushed out to the outfit's chest in setLook
  for (const sx of [-1, 1]) collarGeo.add(G.ball(1, 14), '#ffffff', { x: sx * 0.078, y: 0.415, z: 0, rz: sx * 0.42, rx: -0.42, s: [0.088, 0.058, 0.026] });
  const collar = new THREE.Mesh(collarGeo.geometry(), fabric('#ffffff'));
  const neckBow = bowGeo(new Batch(), '#ffffff', 0.36).build(fabric('#ffffff'));
  neckBow.position.set(0, 0.43, 0.03);
  neckBow.rotation.x = -0.35;
  collar.castShadow = true;
  a.body.add(collar, neckBow);
  const skinLeg = toon('#ffe9f4');
  const worn = new Map<string, THREE.Object3D>(); // slot -> model currently attached
  const attach = (slot: string, obj: THREE.Object3D | null, parent: THREE.Object3D | null) => {
    const cur = worn.get(slot);
    if (cur === obj) return;
    cur?.removeFromParent();
    if (obj && parent) { parent.add(obj); worn.set(slot, obj); } else worn.delete(slot);
  };
  let cur = '', curAcc: string | null = null;
  return Object.assign(a, {
    setAccessory(id: string | null) {
      if (id === curAcc) return;
      curAcc = id;
      for (const [k, o] of Object.entries(accessories)) o.visible = k === id;
    },
    setLook(l: Look) {
      const key = lookKey(l);
      if (cur === key) return;
      cur = key;
      // body: a dress, or a top over a bottom
      attach('dress', l.dress ? buildCloth(l.dress) : null, a.body);
      attach('top', l.dress ? null : buildCloth(l.top), a.body);
      attach('bottom', l.dress ? null : buildCloth(l.bottom), a.body);
      // collar + bow follow the outfit's colours; items with their own neckline keep theirs
      const neckItem = l.dress ?? l.top;
      const ownNeck = !!neckItem.deco?.some((k) => NECKLINE_DECO.has(k));
      collar.visible = neckBow.visible = !ownNeck;
      if (!ownNeck) {
        const z = chestR(l, 0.415) + 0.004;
        collar.position.z = z;
        neckBow.position.z = z + 0.03;
        collar.material = fabric(neckItem.trim, neckItem.trimPattern);
        neckBow.material = fabric(neckItem.color, neckItem.pattern, neckItem.ink);
      }
      // sleeves + legs follow the clothes
      const sl = sleeveOf(l), pants = legsOf(l);
      for (const arm of a.arms) {
        arm.sleeve.visible = !!sl.mat && sl.len > 0;
        if (sl.mat) arm.sleeve.material = sl.mat;
        arm.sleeve.scale.set(sl.len === 3 ? 1.22 : 1, sl.len === 1 || sl.len === 3 ? 0.5 : 1, sl.len === 3 ? 1.22 : 1);
      }
      for (const lg of a.legs) lg.leg.material = pants ?? skinLeg;
      // shoes: hide the stock ones, hang the item's pair on the legs
      const pair = l.shoes ? buildShoes(l.shoes) : null;
      a.legs.forEach((lg, i) => { lg.shoe.visible = !l.shoes; attach('shoe' + i, pair ? pair[i] : null, lg.pivot); });
      // head: hat (hood ears hide under a hat), face piece
      attach('hat', l.hat ? buildCloth(l.hat) : null, a.head);
      const hood = headExtraOf(l);
      attach('hood', hood && !l.hat ? buildHood(hood) : null, a.head);
      // plush ears + sprout tuck away under hats and hoods that cover the crown
      if (a.topper) a.topper.visible = l.hat ? EARS_SHOW.has(l.hat.shape) : !hood;
      attach('face', l.face ? buildCloth(l.face) : null, a.head);
      // bag: hand-held (right hand) or on the back / hip
      const bagObj = l.bag ? buildCloth(l.bag) : null;
      const hand = bagObj?.userData.mount === 'hand';
      if (hand) bagObj!.position.set(0, -0.27, 0);
      attach('bag', bagObj, hand ? a.arms[1].pivot : a.body);
    },
  });
}

/** Hats small enough that the plush ears still peek out. */
const EARS_SHOW = new Set(['bow', 'batbow', 'clips', 'headband', 'tiara', 'flowercrown', 'antennae', 'earmuffs']);
/** Body decos that already dress the neckline (the stock collar steps aside for them). */
const NECKLINE_DECO = new Set(['collar', 'sailor', 'turtle', 'scarf', 'fur', 'hood', 'bow']);

const HEAD_COLORS: Record<string, string> = { dormouse: '#fbe3ea', hamster: '#f6d9a0', hedgehog: '#e8cfc0', bunny: '#ebe3fa', capybara: '#e9c9a0', moth: '#f4ecff', axolotl: '#ffc4d8', seal: '#f4d2e0' };
const VILLAGER_LOOK: Record<string, { dress?: Fill; band: Fill; shoes: string; bow?: Fill }> = {
  dormouse: { band: 'classic', shoes: '#ffffff', bow: 'pink' },
  hamster: { dress: 'classic', band: '#ffffff', shoes: PALETTE.rose, bow: PALETTE.rose },
  hedgehog: { band: 'classic', shoes: '#c9a8e8' },
  bunny: { band: '#ffffff', shoes: '#c9b8ee' },
  capybara: { band: 'classic', shoes: '#c98c5a' },
  moth: { band: '#ffffff', shoes: '#d9c6ff' },
  axolotl: { band: 'pink', shoes: '#ff8fb6' },
  seal: { band: '#ffffff', shoes: '#a98fd6' },
};

/** Five-point gold star, used as Nimbus's ear clip. */
function puffStar(): THREE.Object3D {
  const b = new Batch();
  const len = 0.11;
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    const dx = Math.cos(a), dy = Math.sin(a);
    b.add(G.cone(0.032, len, 4), '#ffd36e', { x: dx * len * 0.28, y: dy * len * 0.28, dir: [dx, dy, 0.08] });
  }
  b.add(G.ball(0.03, 12), '#fff6d2', { z: 0.01 });
  return b.build(vertexToon('#ffe7a0'));
}

/** Tansy's body: round and woolly, with a stuffed travel pack (a striped bedroll and a bell) on her back. */
const ALPACA_SHAPE: Pick<Spec, 'scale' | 'headScale' | 'headDrop' | 'bodyScale' | 'eyeScale' | 'extra'> = {
  scale: 1.04, headScale: [1.0, 1.1, 1.0], headDrop: 0.0, bodyScale: [1.12, 1.0, 1.12], eyeScale: 1.1,
  extra({ model, body }) {
    const pack = new Batch()
      .add(G.ball(0.3, 20), '#ffd0e0', { y: 0.34, z: -0.3, s: [1.05, 1.0, 0.7] })
      .add(G.cyl(0.13, 0.13, 0.6, 14), '#fff3c4', { y: 0.7, z: -0.3, rz: Math.PI / 2 })
      .add(G.torus(0.13, 0.025, 14), '#ff9ec0', { x: -0.2, y: 0.7, z: -0.3, ry: Math.PI / 2 })
      .add(G.torus(0.13, 0.025, 14), '#ff9ec0', { x: 0.2, y: 0.7, z: -0.3, ry: Math.PI / 2 })
      .add(G.ball(0.05, 12), PALETTE.gold, { x: 0.0, y: 0.38, z: -0.5 })
      .build();
    body.add(pack);
    const tail = new Batch().add(G.ball(0.07, 12), '#ffffff', {}).build();
    tail.position.set(0, HIP_Y + 0.12, -0.46);
    model.add(tail);
    const scarf = new Batch().add(G.torus(0.2, 0.05, 28), '#ff9ec0', { rx: Math.PI / 2 }).add(G.ball(0.05, 12), '#ffd36e', { x: 0.07, y: -0.04, z: 0.19 }).build();
    scarf.position.set(0, 0.56, 0.03);
    body.add(scarf);
    return (t, walk) => { pack.rotation.z = Math.sin(t * 1.3) * 0.02; tail.position.y = HIP_Y + 0.12 + Math.abs(Math.sin(t * 9)) * 0.02 * walk; tail.rotation.z = Math.sin(t * 5) * 0.3; };
  },
};

/** Tansy Packlewick, the traveling merchant (merchant.ts): a lilac-cream alpaca in a pink travel smock. */
export function createMerchantMesh(): ActorMesh {
  return build({ kind: 'alpaca', skin: '#f6ecfa', accent: '#ff9ec0', dress: '#ffd0e0', band: '#fff3c4', shoes: '#c9a8e8', ...ALPACA_SHAPE });
}

/** Per-species body tweaks: size, head shape, and extra pieces. Edit here to refine a character without touching build(). */
const VILLAGER_SHAPE: Partial<Record<string, Pick<Spec, 'scale' | 'headScale' | 'headDrop' | 'bodyScale' | 'eyeScale' | 'extra'>>> = {
  hamster: {
    scale: 0.9, headScale: [1.16, 1.02, 1.12], headDrop: -0.03, bodyScale: [1.12, 0.9, 1.12], eyeScale: 1.12,
    extra({ model, body }) {
      const bell = new Batch()
        .add(G.ball(0.055, 16), '#ffd36e', { y: 0.48, z: 0.16 })
        .add(G.ball(0.014, 6), '#a8456f', { y: 0.445, z: 0.2 })
        .build();
      body.add(bell);
      const tail = new Batch()
        .add(G.ball(0.07, 16), '#f6d9a0', {})
        .add(G.ball(0.028, 6), '#7a4a3a', { z: 0.02, s: [1, 0.45, 0.8] })
        .build();
      tail.position.set(0, HIP_Y + 0.2, -0.26);
      model.add(tail);
      return (t, walk) => { tail.rotation.z = Math.sin(t * (4 + walk * 9)) * (0.25 + walk * 0.2); tail.position.y = HIP_Y + 0.2 + Math.abs(Math.sin(t * 9)) * 0.015 * walk; };
    },
  },
  bunny: {
    scale: 1.02, headScale: [1.06, 1.02, 1.04], headDrop: -0.02, bodyScale: [1.04, 0.94, 1.04], eyeScale: 1.14,
    // cloud puffs hiding the hem, a cotton-ball tail, and a gold star on the upright ear
    extra({ model, head }) {
      const puffs = new Batch();
      const cols = ['#f7f4ff', '#efe8ff', '#ffffff'];
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        puffs.add(G.ball(0.18, 12), cols[i % 3], { x: Math.sin(a) * 0.36, y: 0.02 + (i % 2) * 0.04, z: Math.cos(a) * 0.36, s: [1, 0.78, 1] });
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.4;
        puffs.add(G.ball(0.11, 16), cols[(i + 1) % 3], { x: Math.sin(a) * 0.26, y: 0.22, z: Math.cos(a) * 0.26 });
      }
      const mist = puffs.build();
      mist.name = 'bunny-mist';
      mist.position.y = HIP_Y;
      const tail = new Batch()
        .add(G.ball(0.13, 16), '#ffffff', {})
        .add(G.ball(0.08, 12), '#f4f0ff', { x: 0.06, y: 0.04, z: 0.02 })
        .add(G.ball(0.07, 12), '#ffffff', { x: -0.05, y: 0.02 })
        .build();
      tail.name = 'bunny-tail';
      tail.position.set(0, HIP_Y + 0.18, -0.32);
      const star = puffStar();
      star.position.set(-0.2, 0.92, 0.06);
      star.rotation.z = 0.15;
      model.add(mist, tail);
      head.add(star);
      return (t, walk) => {
        mist.scale.set(1 + Math.sin(t * 1.4) * 0.03, 1 + Math.sin(t * 1.9 + 1) * 0.045, 1 + Math.sin(t * 1.4) * 0.03);
        mist.rotation.y = t * 0.12;
        tail.position.y = HIP_Y + 0.18 + Math.abs(Math.sin(t * 11)) * 0.03 * walk;
        const tw = 1 + Math.sin(t * 2.4) * 0.08;
        star.scale.setScalar(tw);
      };
    },
  },
  capybara: {
    scale: 1.04, headScale: [1.14, 1.0, 1.2], headDrop: -0.03, bodyScale: [1.2, 0.95, 1.2], eyeScale: 0.95,
    // a warm croissant balanced on the head, and a stubby tail
    extra({ model, head }) {
      const cr = new Batch();
      for (let i = -2; i <= 2; i++) cr.add(G.ball(0.1 - Math.abs(i) * 0.014, 10), i % 2 ? '#f2b765' : '#e49c5a', { x: i * 0.1, y: -Math.abs(i) * 0.03, z: 0, s: [1, 0.9, 1.1], rz: i * 0.25 });
      const croissant = cr.build();
      croissant.position.set(0.02, 0.47, 0.0);
      head.add(croissant);
      const tail = new Batch().add(G.ball(0.08, 12), '#dcb98c', {}).build();
      tail.position.set(0, HIP_Y + 0.15, -0.34);
      model.add(tail);
      return (t, walk) => { tail.rotation.y = Math.sin(t * (2.5 + walk * 7)) * (0.3 + walk * 0.25); croissant.rotation.z = Math.sin(t * 1.3) * 0.03; };
    },
  },
  moth: {
    scale: 0.96, headScale: [1.05, 1.02, 1.04], headDrop: -0.02, bodyScale: [1.0, 1.0, 1.0], eyeScale: 1.22,
    // four pastel wings that flutter, with pressed-flower speckles
    extra({ model }) {
      const wing = (sx: number, up: boolean) => {
        const b = new Batch();
        b.add(G.ball(0.3, 20), up ? '#e6d4ff' : '#ffd9ea', { s: [up ? 1.2 : 0.95, up ? 1.1 : 0.9, 0.08], y: up ? 0.1 : -0.15 });
        b.add(G.ball(0.1, 16), up ? '#ff9ec0' : '#c9b8ee', { x: sx * 0.14, y: up ? 0.12 : -0.15, z: 0.03, s: [1, 1, 0.3] });
        b.add(G.ball(0.045, 12), '#ffffff', { x: sx * 0.32, y: up ? 0.18 : -0.2, z: 0.04, s: [1, 1, 0.4] });
        const m = b.build();
        const piv = new THREE.Group();
        m.position.x = sx * 0.28;
        piv.add(m);
        piv.position.set(sx * 0.1, HIP_Y + 0.46, -0.2);
        piv.rotation.y = sx * 0.5;
        model.add(piv);
        return piv;
      };
      const wings = [wing(-1, true), wing(1, true), wing(-1, false), wing(1, false)];
      return (t, walk) => {
        const f = Math.sin(t * (4 + walk * 8)) * (0.18 + walk * 0.2);
        wings.forEach((w, i) => { const sx = i % 2 ? 1 : -1; w.rotation.y = sx * (0.5 + f); });
      };
    },
  },
  axolotl: {
    scale: 0.96, headScale: [1.2, 1.0, 1.1], headDrop: -0.03, bodyScale: [1.08, 0.92, 1.08], eyeScale: 1.1,
    // a wiggly fin tail that giggles when it moves
    extra({ model }) {
      const tail = new Batch()
        .add(G.ball(0.16, 16), '#ffc4d8', { s: [0.5, 1.0, 1.4] })
        .add(G.ball(0.1, 12), '#ff9ec0', { y: 0.08, z: -0.18, s: [0.35, 0.9, 1.2] })
        .build();
      tail.position.set(0, HIP_Y + 0.16, -0.36);
      model.add(tail);
      return (t, walk) => { tail.rotation.y = Math.sin(t * (3 + walk * 8)) * (0.35 + walk * 0.25); };
    },
  },
  seal: {
    scale: 1.02, headScale: [1.1, 1.0, 1.1], headDrop: -0.03, bodyScale: [1.18, 0.94, 1.18], eyeScale: 1.05,
    // round flipper tail, and a lavender-and-gold scarf
    extra({ model, body }) {
      const flip = new Batch();
      for (const sx of [-1, 1]) flip.add(G.ball(0.1, 16), '#e8bfd2', { x: sx * 0.1, s: [1.3, 0.35, 1.5], rz: sx * 0.3 });
      const tail = flip.build();
      tail.position.set(0, HIP_Y + 0.1, -0.34);
      model.add(tail);
      const scarf = new Batch().add(G.torus(0.2, 0.05, 28), '#a98fd6', { rx: Math.PI / 2 }).add(G.ball(0.055, 12), PALETTE.gold, { x: 0.06, y: -0.04, z: 0.19 }).build();
      scarf.position.set(0, 0.56, 0.03);
      body.add(scarf);
    },
  },
};

export function createVillagerMesh(def: VillagerDef): ActorMesh {
  const look = VILLAGER_LOOK[def.species] ?? VILLAGER_LOOK.dormouse;
  const shape = VILLAGER_SHAPE[def.species];
  const a = build({
    kind: def.species as Kind, skin: HEAD_COLORS[def.species] ?? '#ffffff', accent: def.accent,
    dress: look.dress ?? def.color, band: look.band, shoes: look.shoes, scale: shape?.scale ?? 1,
    headScale: shape?.headScale, headDrop: shape?.headDrop, bodyScale: shape?.bodyScale, eyeScale: shape?.eyeScale, extra: shape?.extra,
  });
  if (look.bow) {
    const print = isPrint(look.bow);
    const top = def.species === 'hamster'; // Dottie wears hers dead centre on the crown
    const bow = bowGeo(new Batch(), print ? '#ffffff' : look.bow, top ? 1.45 : 1).build(print ? cheetahToon(look.bow as CheetahKind) : undefined);
    bow.position.set(...on(top ? 0 : 40, top ? 78 : 52, 1.12));
    bow.rotation.set(-0.3, 0, top ? 0 : -0.45);
    a.head.add(bow);
  }
  return a;
}
