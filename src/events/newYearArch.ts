// The Midnight Star Arch: the centrepiece of Twinkle New Year. It stands behind the fountain (seen from the south) with one
// leg on each side, a clock and a wishing star at its crown and a bell underneath, and two swags of lights running out to
// lantern posts. The cutscenes drive it through `archShow`; in normal play it glows by itself and its clock shows the hour.
import * as THREE from 'three';
import { makeToon, markOwned, LAMP_HDR } from '../render/materials';
import { graphicsQuality } from '../render/quality';
import { Batch, G, mat } from '../render/util';
import { ground, rng } from './festivalKit';

/** Centre line x, the plane it stands on, half its span, and heights above the plaza. */
export const ARCH = { x: 48.5, z: 40.5, half: 2, spring: 1.75, crown: 3.75, tip: 5.3 };
/** Lantern posts at the far ends of the light swags. */
export const POSTS = [{ x: ARCH.x - 7, z: 40.5 }, { x: ARCH.x + 7, z: 40.5 }];
export const ARCH_TILES = [{ x: 46, y: 40 }, { x: 50, y: 40 }, { x: 41, y: 40 }, { x: 55, y: 40 }];

/** What a cutscene may take over. null = the arch looks after itself. */
export const archShow = {
  /** 0..1: how many of the bulbs are lit, from the feet up to the star. */
  lit: null as number | null,
  /** Minutes to midnight (negative = past). */
  toMidnight: null as number | null,
  /** 0..1 extra blaze (midnight). */
  blaze: 0,
  /** Bell swing amount 0..1. */
  ring: 0,
  /** Paper confetti in the air 0..1 (null = the festival's gentle amount). */
  confetti: null as number | null,
  /** The bell hangs right over a friend on the speaking mark, so close-ups take it down. */
  bell: true,
  /** Seconds, for swinging and twinkling in step with a scene (null = the world clock). */
  clock: null as number | null,
};
export const resetArchShow = () => Object.assign(archShow, { lit: null, toMidnight: null, blaze: 0, ring: 0, confetti: null, clock: null, bell: true });

const tier = graphicsQuality();
/** Brightest a bulb gets at night: over the bloom threshold where there is bloom, plain and saturated where there is not. */
export const BULB_HDR = tier === 'low' ? 1.25 : 2.5;
export const GOLD = '#ffc95c', ROSE = '#ff7fae', PEARL = '#fff1e2', VIOLET = '#a98bff';

/**
 * A window in everything strung overhead, so no cable or bulb ever crosses the player: screen centre (x, y) and radius in
 * pixels, and her depth (only what hangs nearer to the lens opens up). Radius 0 = closed. newyearWorld.ts moves it.
 */
export const overhead = { value: new THREE.Vector4(0, 0, 0, 0) };
function opensUp<M extends THREE.Material>(m: M): M {
  m.onBeforeCompile = (s) => {
    s.uniforms.uOverhead = overhead;
    s.fragmentShader = s.fragmentShader.replace('void main() {', `uniform vec4 uOverhead;
void main() {
  if (uOverhead.z > 0.0 && gl_FragCoord.z < uOverhead.w) {
    float grain = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
    if (length(gl_FragCoord.xy - uOverhead.xy) < uOverhead.z * (0.82 + 0.18 * grain)) discard;
  }`);
  };
  return m;
}
/** Lights that ignore the lamp curve, so a scene can bring them up one by one. */
export const bulbMaterial = () => opensUp(markOwned(new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false })));
/** Cables and pennants: plain vertex colours, dimmed by hand at night. */
export const cableMaterial = () => opensUp(markOwned(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
export const cableTone = (m: THREE.MeshBasicMaterial, night: number) => m.color.setScalar(0.95 - 0.5 * night);
const nightRef = mat('#ffffff', '#ffffff', 'lamp');
/** 0 by day .. 1 at night, as the street lamps see it. */
export const lampNight = () => Math.min(1, nightRef.emissiveIntensity / LAMP_HDR);

export function starShape(r: number, inner = 0.46, n = 5): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i < n * 2; i++) { const a = Math.PI / 2 + (i / (n * 2)) * Math.PI * 2, k = i % 2 ? r * inner : r; if (i) s.lineTo(Math.cos(a) * k, Math.sin(a) * k); else s.moveTo(Math.cos(a) * k, Math.sin(a) * k); }
  s.closePath();
  return s;
}
export const starGeo = (r: number, d = 0.1) => new THREE.ExtrudeGeometry(starShape(r), { depth: d, bevelEnabled: true, bevelThickness: r * 0.12, bevelSize: r * 0.1, bevelSegments: 2, steps: 1 }).translate(0, 0, -d / 2);

/** Colour + position of one bulb, and where it sits in the lighting-up order (0..1). */
export interface Bulb { x: number; y: number; z: number; r: number; color: string; order: number }
/** Many bulbs, one draw. `update(t, lit, night, blaze)` twinkles them. */
export function bulbString(bulbs: Bulb[]) {
  const m = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), bulbMaterial(), Math.max(1, bulbs.length));
  const d = new THREE.Object3D(), cols = bulbs.map((b) => new THREE.Color(b.color)), c = new THREE.Color();
  bulbs.forEach((b, i) => { d.position.set(b.x, b.y, b.z); d.scale.set(b.r, b.r * 1.15, b.r); d.updateMatrix(); m.setMatrixAt(i, d.matrix); m.setColorAt(i, cols[i]); });
  m.castShadow = m.receiveShadow = false; m.frustumCulled = false; m.renderOrder = 4;
  return {
    mesh: m,
    update(t: number, lit: number, night: number, blaze: number) {
      bulbs.forEach((b, i) => {
        const on = Math.max(0, Math.min(1, (lit - b.order) * 9 + (lit >= 1 ? 1 : 0)));
        const tw = 0.72 + 0.28 * Math.sin(t * 2.6 - i * 0.9) + blaze * 0.35 * Math.max(0, Math.sin(t * 9 - i * 0.55));
        const day = 0.92, dark = 0.2;
        m.setColorAt(i, c.copy(cols[i]).multiplyScalar(day + ((dark + (BULB_HDR * tw * (1 + blaze * 0.25) - dark) * on) - day) * night));
      });
      m.instanceColor!.needsUpdate = true;
    },
  };
}

/** A sagging cable from a to b with bulbs along it. */
export function swag(wire: Batch, out: Bulb[], a: THREE.Vector3, b: THREE.Vector3, sag: number, n: number, colors: readonly string[], order: (k: number) => number, r = 0.075) {
  const at = (k: number) => new THREE.Vector3().lerpVectors(a, b, k).setY(a.y + (b.y - a.y) * k - sag * 4 * k * (1 - k));
  wire.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => at(i / 8))), 20, 0.013, 4), '#8d6f9e');
  for (let i = 1; i < n; i++) { const p = at(i / n); out.push({ x: p.x, y: p.y - 0.085, z: p.z, r: r * (i % 3 ? 0.85 : 1.15), color: colors[i % colors.length], order: order(i / n) }); }
}

/** Glitter fountains and drifting paper, both flown by the vertex shader (one draw each, nothing on the CPU). */
function sprayPoints(count: number, mode: 'spark' | 'paper', bases: THREE.Vector3[], colors: readonly string[], seed: number) {
  const r = rng(seed), geo = new THREE.BufferGeometry(), c = new THREE.Color();
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), sd = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const b = bases[i % bases.length];
    pos.set(mode === 'spark' ? [b.x, b.y, b.z] : [b.x + (r() - 0.5) * 11, b.y, b.z + (r() - 0.5) * 5.5], i * 3);
    c.set(colors[Math.floor(r() * colors.length)]); col.set([c.r, c.g, c.b], i * 3);
    sd.set([r(), r(), r(), r()], i * 4);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('aSeed', new THREE.BufferAttribute(sd, 4));
  const spark = mode === 'spark';
  const m = markOwned(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: spark ? THREE.AdditiveBlending : THREE.NormalBlending, vertexColors: true,
    uniforms: { uTime: { value: 0 }, uScale: { value: 500 }, uAmount: { value: 1 } },
    vertexShader: /* glsl */ `attribute vec4 aSeed; uniform float uTime, uScale, uAmount; varying vec4 vC; varying float vSpin;
      void main() { vec3 q = position; ${spark
        ? `float p = fract(uTime * (0.9 + aSeed.x * 0.8) + aSeed.y), a = aSeed.z * 6.283, v = 0.25 + aSeed.w * 0.75;
           q += vec3(cos(a) * v * 0.55, 0.35 + v * 0.55, sin(a) * v * 0.55) * p; q.y -= 0.75 * p * p; float size = 0.075 * (1.0 - p * 0.6), al = (1.0 - p) * step(aSeed.x, uAmount) * (0.6 + 0.6 * fract(aSeed.w * 13.0 + uTime * 7.0));`
        : `float p = fract(uTime * (0.055 + aSeed.x * 0.045) + aSeed.y); q.y += 5.2 * (1.0 - p); q.x += sin(uTime * 0.9 + aSeed.z * 6.3) * 0.45; q.z += cos(uTime * 0.7 + aSeed.w * 6.3) * 0.3;
           float size = 0.085 + aSeed.w * 0.05, al = smoothstep(0.0, 0.06, p) * smoothstep(1.0, 0.93, p) * step(aSeed.z, uAmount);`}
        vec4 mv = modelViewMatrix * vec4(q, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = al <= 0.0 ? 0.0 : clamp(size * uScale / max(0.1, -mv.z), 1.0, 40.0);
        vC = vec4(color, al); vSpin = uTime * (1.5 + aSeed.x * 3.0) + aSeed.y * 6.3; }`,
    fragmentShader: spark
      ? /* glsl */ `varying vec4 vC; varying float vSpin; void main() { float d = max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0); gl_FragColor = vec4(vC.rgb * vC.a * d * d * ${tier === 'low' ? '1.6' : '2.6'}, 1.0); }`
      : /* glsl */ `varying vec4 vC; varying float vSpin; void main() { vec2 p = gl_PointCoord - 0.5; float c = cos(vSpin * 0.4), s = sin(vSpin * 0.4); p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
          if (abs(p.x) > 0.34 || abs(p.y) > 0.06 + 0.26 * abs(cos(vSpin))) discard; gl_FragColor = vec4(vC.rgb * 0.92, vC.a); }`,
  }));
  const pts = new THREE.Points(geo, m);
  pts.frustumCulled = false; pts.renderOrder = 5;
  const size = new THREE.Vector2();
  pts.onBeforeRender = (gl, _s, cam) => { m.uniforms.uScale.value = gl.getDrawingBufferSize(size).y / (2 * Math.tan(((cam as THREE.PerspectiveCamera).fov * Math.PI) / 360)); };
  return { pts, u: m.uniforms };
}
export const sparkFountains = (bases: THREE.Vector3[]) => sprayPoints(bases.length * (tier === 'high' ? 34 : tier === 'medium' ? 22 : 14), 'spark', bases, [GOLD, '#ffe9b0', ROSE], 771);
export const paperDrift = (x: number, z: number) => sprayPoints(tier === 'high' ? 150 : tier === 'medium' ? 100 : 60, 'paper', [new THREE.Vector3(x, 0.15, z)], [GOLD, ROSE, PEARL, VIOLET, '#ffb3cf'], 772);

/** Build the arch, its posts and swags. `update` keeps it alive. */
export function createArch() {
  const g = new THREE.Group();
  g.name = 'ny-arch';
  const y0 = ground(ARCH.x, 42), { x: cx, z: cz, half: R, spring: S } = ARCH;
  g.position.set(cx, y0, cz);
  const VI = '#5f4aa6', VD = '#4a3a8c', GD = '#f2b94e', PL = '#fff4ea', RS = '#ff9ec0';

  // legs: stepped pearl feet, violet pillars with gold rings, a rose banner on each
  const b = new Batch();
  for (const s of [-1, 1]) {
    const x = s * R;
    b.add(G.rbox(0.92, 0.2, 0.8, 0.07), PL, { x, y: 0.1 }).add(G.rbox(0.74, 0.16, 0.64, 0.06), GD, { x, y: 0.27 }).add(G.rbox(0.62, 0.2, 0.54, 0.06), PL, { x, y: 0.43 });
    b.add(G.cyl(0.2, 0.23, S - 0.5, 18), VI, { x, y: 0.5 + (S - 0.5) / 2 });
    for (const y of [0.6, 1.62]) b.add(G.torus(0.225, 0.035, 20), GD, { x, y, rx: Math.PI / 2 });
    b.add(G.rbox(0.6, 0.16, 0.52, 0.06), PL, { x, y: S }).add(G.ball(0.12, 12), GD, { x: x + s * 0.36, y: S + 0.02 });
    b.add(G.rbox(0.34, 0.78, 0.03, 0.012), RS, { x, y: 1.17, z: 0.25 }).add(G.rbox(0.38, 0.05, 0.05, 0.02), GD, { x, y: 1.57, z: 0.25 });
    b.add(G.cone(0.17, 0.16, 3), RS, { x, y: 0.72, z: 0.25, rx: Math.PI, s: [1.1, 1, 0.12] }).add(starGeo(0.11, 0.02), '#fff0b8', { x, y: 1.2, z: 0.275 });
    // the bow over each shoulder
    for (const t of [-1, 1]) b.add(G.ball(0.13, 10), RS, { x: x + t * 0.12, y: S + 0.2, z: 0.2, s: [1.2, 0.8, 0.6], rz: t * 0.35 });
    b.add(G.ball(0.06, 8), GD, { x, y: S + 0.2, z: 0.27 });
  }
  // the band: violet with gold piping and pearl studs
  b.add(new THREE.TorusGeometry(R, 0.18, 12, 44, Math.PI), VI, { y: S });
  b.add(new THREE.TorusGeometry(R + 0.17, 0.05, 8, 44, Math.PI), GD, { y: S }).add(new THREE.TorusGeometry(R - 0.17, 0.045, 8, 44, Math.PI), GD, { y: S });
  b.add(new THREE.TorusGeometry(R, 0.05, 6, 44, Math.PI), VD, { y: S, z: -0.17 });
  const body = b.build();
  g.add(body);

  // the crown (clock + star + bell) can turn see-through when the player walks behind it
  const crownMat = markOwned(makeToon('#ffffff', { transparent: true }));
  crownMat.vertexColors = true;
  const crown = new THREE.Group(); crown.position.set(0, S + R, 0.06);
  const k = new Batch();
  k.add(G.cyl(0.66, 0.66, 0.2, 36), GD, { rx: Math.PI / 2 }).add(new THREE.TorusGeometry(0.62, 0.075, 10, 36), GD, { z: 0.1 });
  k.add(G.cyl(0.57, 0.57, 0.05, 36), '#fff8f0', { rx: Math.PI / 2, z: 0.1 });
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, big = i % 3 === 0; k.add(G.ball(big ? 0.055 : 0.032, 8), big ? '#e0658f' : VI, { x: Math.sin(a) * 0.46, y: Math.cos(a) * 0.46, z: 0.13, s: [1, 1, 0.5] }); }
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) k.add(G.ball(0.15 - i * 0.03, 10), i % 2 ? PL : RS, { x: s * (0.74 + i * 0.2), y: -0.16 - i * 0.14, z: 0.06, s: [1.2, 0.85, 0.8] }); // ribbon curls
  k.add(G.cyl(0.05, 0.07, 0.24, 10), GD, { y: 0.74 });
  const face = k.build(crownMat, false); crown.add(face);
  const hand = (len: number, w: number) => { const h = new Batch().add(G.rbox(w, len, 0.03, 0.014), VD, { y: len / 2 - 0.05 }).add(G.ball(w * 0.95, 8), VD, { y: len - 0.05, s: [1, 1, 0.4] }).build(crownMat, false); h.position.z = 0.17; crown.add(h); return h; };
  const hour = hand(0.29, 0.065), minute = hand(0.42, 0.045); minute.position.z = 0.19;
  { const pin = new Batch().add(G.ball(0.05, 8), '#e0658f').build(crownMat, false); pin.position.z = 0.21; crown.add(pin); }
  const starMat = markOwned(new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, fog: false }));
  const star = new THREE.Mesh(starGeo(0.47, 0.16), starMat); star.position.y = 1.16; star.renderOrder = 4; crown.add(star);
  g.add(crown);
  const bell = new THREE.Group(); bell.position.set(0, S + R - 0.22, 0);
  {
    const q = new Batch();
    q.add(G.cyl(0.014, 0.014, 0.6, 6), GD, { y: -0.3 }).add(G.torus(0.05, 0.02, 12), GD, { y: -0.62 });
    q.add(G.lathe([[0.001, 0], [0.1, -0.01], [0.17, -0.07], [0.2, -0.2], [0.24, -0.34], [0.33, -0.43], [0.34, -0.48], [0.28, -0.48], [0.001, -0.44]], 22), '#ffcf66', { y: -0.65 });
    q.add(G.torus(0.33, 0.028, 22), '#fff0b8', { y: -1.12, rx: Math.PI / 2 }).add(G.ball(0.08, 10), '#e0658f', { y: -1.17 });
    for (const s of [-1, 1]) q.add(G.ball(0.07, 8), RS, { x: s * 0.075, y: -0.64, z: 0.05, s: [1.2, 0.8, 0.6], rz: s * 0.4 });
    bell.add(q.build(undefined, false));
  }
  g.add(bell);

  // lights: two rows along the band, collars on the pillars, and the swags out to the posts
  const bulbs: Bulb[] = [], wire = new Batch(), cable = new Batch(), cableMat = cableMaterial();
  const M = 27;
  for (let i = 0; i <= M; i++) {
    const a = (i / M) * Math.PI, up = Math.sin(a);
    if (Math.abs(a - Math.PI / 2) < 0.34) continue; // the clock sits here
    bulbs.push({ x: Math.cos(a) * R, y: S + Math.sin(a) * R, z: 0.2, r: 0.085, color: i % 2 ? GOLD : i % 4 ? ROSE : PEARL, order: 0.34 + 0.5 * up });
  }
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; for (const [y, o] of [[0.52, 0.02], [S - 0.12, 0.26]] as const) bulbs.push({ x: s * R + Math.cos(a) * 0.27, y, z: Math.sin(a) * 0.27, r: 0.05, color: i % 2 ? GOLD : PEARL, order: o }); }
  for (let i = 0; i < 12; i++) { const a = ((i + 0.5) / 12) * Math.PI * 2; bulbs.push({ x: Math.cos(a) * 0.66, y: S + R + Math.sin(a) * 0.66, z: 0.2, r: 0.045, color: i % 2 ? PEARL : ROSE, order: 0.88 }); }
  const mixed = [GOLD, ROSE, PEARL, VIOLET];
  for (const s of [-1, 1]) {
    const end = new THREE.Vector3(s * 7, 2.62, 0);
    swag(cable, bulbs, new THREE.Vector3(s * (R + 0.1), S + 0.35, 0), end, 0.42, 15, mixed, (t) => 0.1 + t * 0.4);
    swag(cable, bulbs, new THREE.Vector3(s * 1.5, S + 1.5, -0.1), end.clone().setY(2.86), 0.5, 17, [PEARL, VIOLET, GOLD], (t) => 0.3 + t * 0.4, 0.06);
  }
  // lantern posts
  const lampGlow: Bulb[] = [];
  for (const s of [-1, 1]) {
    const x = s * 7;
    wire.add(G.cyl(0.17, 0.22, 0.16, 12), PL, { x, y: 0.02 }).add(G.cyl(0.05, 0.07, 2.8, 10), VI, { x, y: 1.4 }).add(G.torus(0.075, 0.025, 12), GD, { x, y: 1.0, rx: Math.PI / 2 }).add(G.ball(0.11, 12), GD, { x, y: 2.9 });
    wire.add(G.cyl(0.02, 0.02, 0.5, 6), GD, { x: x - s * 0.24, y: 2.4, rz: Math.PI / 2 }).add(G.cyl(0.16, 0.12, 0.07, 12), GD, { x: x - s * 0.46, y: 2.28 }).add(G.cyl(0.11, 0.15, 0.06, 12), GD, { x: x - s * 0.46, y: 1.84 });
    lampGlow.push({ x: x - s * 0.46, y: 2.06, z: 0, r: 0.19, color: s < 0 ? '#ffb45e' : '#ff94b8', order: 0.05 });
  }
  g.add(wire.build(undefined, false), cable.build(cableMat, false));
  const lights = bulbString([...bulbs, ...lampGlow]);
  g.add(lights.mesh);

  const c = new THREE.Color();
  let fade = 1;
  return {
    group: g,
    update(t: number, hourNow: number, behind: boolean, dt: number) {
      const w = archShow.clock ?? t, night = lampNight(), lit = archShow.lit ?? 1, blaze = archShow.blaze;
      lights.update(w, lit, archShow.lit === null ? night : Math.max(night, 0.6), blaze);
      const on = Math.max(0, Math.min(1, (lit - 0.92) * 14)), n = archShow.lit === null ? night : 1;
      starMat.color.copy(c.set(GOLD)).multiplyScalar(0.95 + (0.42 + on * (BULB_HDR * (0.92 + 0.08 * Math.sin(w * 3)) - 0.42) + blaze * 0.5 - 0.95) * n);
      star.rotation.y = Math.sin(w * 0.8) * 0.22; star.scale.setScalar(1 + blaze * 0.1 * (1 + Math.sin(w * 7)) * 0.5);
      const m = archShow.toMidnight ?? 60 * (24 - hourNow); // minutes to twelve
      minute.rotation.z = (m / 60) * Math.PI * 2; hour.rotation.z = (m / 720) * Math.PI * 2;
      bell.rotation.z = Math.sin(w * 4.6) * (0.03 + 0.42 * archShow.ring);
      fade += ((behind ? 0.3 : 1) - fade) * Math.min(1, dt * 6);
      crownMat.opacity = starMat.opacity = fade;
      crownMat.depthWrite = starMat.depthWrite = fade > 0.9;
      bell.visible = fade > 0.6 && archShow.bell;
      cableTone(cableMat, night);
    },
  };
}
