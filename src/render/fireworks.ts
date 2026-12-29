// Fireworks: a pooled, GPU-animated point cloud. A whole shell (rising comet, burst, trails, crackle) is written once into
// a ring buffer with future birth times and the vertex shader flies every spark from there, so the CPU does nothing per
// frame and one draw call covers the entire show. Each burst also throws its colour over the island (skyGlow in
// lighting.ts) and onto the snow (one soft additive disc). Everything runs on this module's own clock, so a cutscene
// preview can step it ahead.
import * as THREE from 'three';
import { graphicsQuality } from './quality';
import { skyGlow } from './lighting';

const tier = graphicsQuality();
const CAP = tier === 'high' ? 6400 : tier === 'medium' ? 4600 : 3400;
/** Sparks per burst, relative to the desktop count. */
const DENSITY = tier === 'high' ? 1 : tier === 'medium' ? 0.72 : 0.56;
export const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export type ShellKind = 'peony' | 'chrys' | 'ring' | 'star' | 'heart' | 'willow' | 'crackle' | 'cross' | 'text';
export const SHELL_KINDS: ShellKind[] = ['chrys', 'ring', 'star', 'heart', 'willow', 'crackle', 'cross', 'peony'];

export interface Shell {
  kind: ShellKind;
  /** Where it opens. */
  at: THREE.Vector3;
  /** Radius when fully open (world units). */
  size: number;
  color: string;
  /** Second colour (inner ring, tips); defaults to a soft white gold. */
  color2?: string;
  /** Launch point; omitted = it just opens. */
  from?: THREE.Vector3;
  /** Seconds the comet climbs (default 1.1). */
  rise?: number;
  /** Seconds before the comet leaves (or the shell opens). */
  delay?: number;
  /** How strongly it lights the island (default 1). */
  light?: number;
  /** For `text`: what it spells. */
  text?: string;
}

const VERT = /* glsl */ `
attribute vec3 aVel; attribute vec3 aColor; attribute vec3 aColor2;
attribute vec4 aLife; // birth, life, drag, gravity
attribute vec4 aLook; // size, lag behind the head (s), twinkle (0 calm, 1 glitter, 2 crackle), seed
uniform float uTime; uniform float uScale; uniform float uGain;
varying vec4 vC;
void main() {
  float age = uTime - aLife.x, p = age / aLife.y;
  if (p < 0.0 || p >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vC = vec4(0.0); return; }
  float lag = aLook.y, a = max(0.0, age - lag), k = max(0.02, aLife.z);
  float e = (1.0 - exp(-k * a)) / k;
  vec3 q = position + aVel * e;
  q.y -= aLife.w * (a - e) / k;
  vec4 mv = modelViewMatrix * vec4(q, 1.0);
  gl_Position = projectionMatrix * mv;
  float fade = pow(1.0 - p, 0.85) * smoothstep(0.0, 0.03, age - lag * 0.5);
  float tw = 1.0;
  if (aLook.z > 1.5) tw = step(0.62, fract(sin(floor(uTime * 17.0 + aLook.w * 90.0) * 12.9898 + aLook.w * 78.233) * 43758.5453)) * 1.7;
  else if (aLook.z > 0.5) tw = 0.45 + 0.85 * pow(abs(sin(uTime * 8.0 + aLook.w * 40.0)), 3.0);
  float open = 0.75 + 0.6 * exp(-age * 7.0); // a bright pop as it opens
  gl_PointSize = clamp(aLook.x * open * uScale / max(0.1, -mv.z), 1.5, 220.0);
  vec3 c = mix(aColor, aColor2, smoothstep(0.35, 0.9, p));
  vC = vec4(c * uGain * open, fade * tw);
}`;
const FRAG = /* glsl */ `
varying vec4 vC;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float core = smoothstep(0.46, 0.06, d), halo = pow(max(0.0, 1.0 - d), 2.2);
  float a = (core + halo * 0.7) * vC.a;
  if (a < 0.006) discard;
  // jewel tones: only the very heart of a spark goes pale, the rest keeps its colour
  gl_FragColor = vec4(mix(vC.rgb, vC.rgb + vec3(0.45), core * core * 0.35) * a, 1.0);
}`;

const FONT: Record<string, string[]> = {
  '0': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'], '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'], '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'], '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'], '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'], '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
};
/** Width / height of a lit `text` shell, for fitting it on screen. `size` is half its width. */
export const textAspect = (s: string) => (s.length * 6 - 1) / 7;

function createFireworks() {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(CAP * 3), vel = new Float32Array(CAP * 3), col = new Float32Array(CAP * 3), col2 = new Float32Array(CAP * 3);
  const life = new Float32Array(CAP * 4), look = new Float32Array(CAP * 4);
  for (let i = 0; i < CAP; i++) { life[i * 4] = -1e6; life[i * 4 + 1] = 1; }
  const attrs = ([['position', pos, 3], ['aVel', vel, 3], ['aColor', col, 3], ['aColor2', col2, 3], ['aLife', life, 4], ['aLook', look, 4]] as [string, Float32Array, number][])
    .map(([name, a, n]) => { const at = new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, at); return at; });
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uScale: { value: 500 }, uGain: { value: tier === 'low' ? 1.5 : 1.75 } },
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false; pts.renderOrder = 7; pts.visible = false;

  // the coloured light on the snow under the show
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g2 = cv.getContext('2d')!, gr = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, '#fff'); gr.addColorStop(0.5, '#6a6a6a'); gr.addColorStop(1, '#000');
  g2.fillStyle = gr; g2.fillRect(0, 0, 64, 64);
  const poolMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), poolMat);
  pool.scale.set(30, 1, 22); pool.renderOrder = 2; pool.visible = false;

  const group = new THREE.Group();
  group.add(pts, pool);

  let now = 0, next = 0, busyUntil = -1, from = -1, count = 0;
  const flashes: { at: number; c: THREE.Color; k: number; len: number; x: number; z: number }[] = [];
  const A = new THREE.Color(), B = new THREE.Color(), v = new THREE.Vector3();
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);

  interface Spark { x: number; y: number; z: number; vx: number; vy: number; vz: number; birth: number; life: number; drag: number; grav: number; size: number; lag?: number; tw?: number }
  function put(s: Spark, a: THREE.Color, b: THREE.Color, dim = 1) {
    const i = next; next = (next + 1) % CAP;
    if (from < 0) { from = i; count = 0; }
    count++;
    pos[i * 3] = s.x; pos[i * 3 + 1] = s.y; pos[i * 3 + 2] = s.z;
    vel[i * 3] = s.vx; vel[i * 3 + 1] = s.vy; vel[i * 3 + 2] = s.vz;
    col[i * 3] = a.r * dim; col[i * 3 + 1] = a.g * dim; col[i * 3 + 2] = a.b * dim;
    col2[i * 3] = b.r * dim; col2[i * 3 + 1] = b.g * dim; col2[i * 3 + 2] = b.b * dim;
    life[i * 4] = s.birth; life[i * 4 + 1] = s.life; life[i * 4 + 2] = s.drag; life[i * 4 + 3] = s.grav;
    look[i * 4] = s.size; look[i * 4 + 1] = s.lag ?? 0; look[i * 4 + 2] = s.tw ?? 0; look[i * 4 + 3] = Math.random();
    busyUntil = Math.max(busyUntil, s.birth + s.life);
  }
  /** One spark plus a comet tail of fainter copies running a moment behind it. */
  function tailed(s: Spark, a: THREE.Color, b: THREE.Color, tail: number, gap: number) {
    put(s, a, b);
    for (let j = 1; j <= tail; j++) put({ ...s, size: s.size * (1 - (j / (tail + 1)) * 0.6), lag: j * gap }, a, b, 0.75 * (1 - j / (tail + 1)));
  }
  const n = (base: number) => Math.max(6, Math.round(base * DENSITY));
  /** Evenly spread directions on a sphere. */
  const dir = (i: number, total: number, spin: number) => {
    const y = 1 - ((i + 0.5) / total) * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996 + spin;
    return v.set(Math.cos(a) * r, y, Math.sin(a) * r);
  };

  function open(s: Shell, t: number) {
    const { x, y, z } = s.at, R = s.size, sz = 0.29 * Math.sqrt(R) + 0.06;
    A.set(s.color); B.set(s.color2 ?? '#ffe2a0');
    const a = A.clone(), b = B.clone(), spin = Math.random() * 6.28;
    const fly = (d: { x: number; y: number; z: number }, r: number, o: Partial<Spark>, tail: number, gap: number, ca = a, cb = b) => {
      const drag = o.drag ?? 2.6;
      tailed({ x, y, z, vx: d.x * r * drag, vy: d.y * r * drag, vz: d.z * r * drag, birth: t, life: 1.8, drag, grav: 0.55, size: sz, ...o }, ca, cb, tail, gap);
    };
    const sphere = (total: number, r: number, o: Partial<Spark>, tail: number, gap: number, ca = a, cb = b) => { for (let i = 0; i < total; i++) fly(dir(i, total, spin), r * rnd(0.94, 1.03), o, tail, gap, ca, cb); };
    /** A flat outline facing the square (south), held open by heavy drag so the shape reads. */
    const outline = (pts2: [number, number][], ca = a, cb = b) => { for (const [px, py] of pts2) fly(v.set(px, py, rnd(-0.04, 0.04)), R, { drag: 4.2, life: 2.3, grav: 0.32 }, 2, 0.05, ca, cb); };

    switch (s.kind) {
      case 'chrys': sphere(n(96), R, { life: 2.1, tw: 0 }, tier === 'high' ? 6 : 4, 0.045); sphere(n(34), R * 0.45, { life: 1.5, tw: 1 }, 1, 0.05, b, a); break;
      case 'peony': sphere(n(110), R, { life: 1.7 }, 1, 0.04); sphere(n(46), R * 0.52, { life: 1.4 }, 1, 0.04, b, b); break;
      case 'ring': {
        const m = n(64), tilt = rnd(0.25, 0.5) * (Math.random() < 0.5 ? -1 : 1);
        for (let i = 0; i < m; i++) { const q = (i / m) * Math.PI * 2, c = Math.cos(q), w = Math.sin(q); fly(v.set(c, w * Math.cos(1.05) + c * tilt, w * Math.sin(1.05)), R, { drag: 3.2, life: 2, grav: 0.4 }, 3, 0.05); }
        sphere(n(40), R * 0.42, { life: 1.6, tw: 1 }, 1, 0.05, b, b); break;
      }
      case 'star': {
        const p: [number, number][] = [], per = Math.max(4, Math.round(9 * Math.sqrt(DENSITY)));
        const cor = Array.from({ length: 10 }, (_, i) => { const q = Math.PI / 2 + (i / 10) * Math.PI * 2, r = i % 2 ? 0.44 : 1; return [Math.cos(q) * r, Math.sin(q) * r] as [number, number]; });
        cor.forEach((c, i) => { const d = cor[(i + 1) % 10]; for (let j = 0; j < per; j++) p.push([c[0] + (d[0] - c[0]) * (j / per), c[1] + (d[1] - c[1]) * (j / per)]); });
        outline(p); sphere(n(22), R * 0.3, { life: 1.5, tw: 1 }, 0, 0.05, b, b); break;
      }
      case 'heart': {
        const m = Math.round(74 * Math.sqrt(DENSITY)), p: [number, number][] = [];
        for (let i = 0; i < m; i++) { const q = (i / m) * Math.PI * 2, w = Math.sin(q); p.push([(16 * w * w * w) / 17, (13 * Math.cos(q) - 5 * Math.cos(2 * q) - 2 * Math.cos(3 * q) - Math.cos(4 * q) + 2.5) / 17]); }
        outline(p); outline(p.filter((_, i) => i % 2 === 0).map(([q, w]) => [q * 0.55, w * 0.55] as [number, number]), b, a); break;
      }
      case 'willow': sphere(n(58), R, { drag: 1.5, life: 3.6, grav: 1.15, tw: 1, size: sz * 0.85 }, tier === 'high' ? 11 : 7, 0.085); break;
      case 'crackle': {
        const m = n(60);
        sphere(m, R, { life: 1.3 }, 2, 0.045);
        for (let i = 0; i < m; i++) { // the tips burst again, one after another
          const d = dir(i, m, spin), r = R * 0.95, bt = t + rnd(0.75, 1.5);
          for (let j = 0; j < 4; j++) put({ x: x + d.x * r, y: y + d.y * r - 0.3, z: z + d.z * r, vx: rnd(-1, 1) * R * 0.5, vy: rnd(-1, 1) * R * 0.5, vz: rnd(-1, 1), birth: bt, life: rnd(0.5, 0.95), drag: 3, grav: 0.5, size: sz * 0.9, tw: 2 }, b, a);
        }
        break;
      }
      case 'cross': { // stars that each split into a little cross
        const m = 10, split = 0.62;
        for (let i = 0; i < m; i++) {
          const q = (i / m) * Math.PI * 2 + spin, d = { x: Math.cos(q), y: Math.sin(q) * 0.92, z: Math.sin(q * 2) * 0.25 }, r = R * 0.62;
          fly(d, r * 1.25, { life: split + 0.12, grav: 0.2 }, 5, 0.04);
          const q2 = Math.exp(-2.6 * split), ex = x + d.x * r * 1.25 * (1 - q2), ey = y + d.y * r * 1.25 * (1 - q2), ez = z + d.z * r * 1.25 * (1 - q2);
          const arms = Math.max(6, n(12));
          for (let j = 0; j < arms; j++) { const w = (j / arms) * Math.PI * 2; tailed({ x: ex, y: ey, z: ez, vx: Math.cos(w) * R * 0.95, vy: Math.sin(w) * R * 0.95, vz: 0, birth: t + split, life: 1.35, drag: 2.7, grav: 0.5, size: sz * 0.85, tw: 1 }, b, a, 2, 0.045); }
        }
        break;
      }
      case 'text': {
        const word = s.text ?? '', cols = word.length * 6 - 1, cell = (R * 2) / cols;
        [...word].forEach((ch, ci) => (FONT[ch] ?? []).forEach((row, ry) => [...row].forEach((on, rx) => {
          if (on !== '1') return;
          const reps = tier === 'low' ? 1 : 2;
          for (let j = 0; j < reps; j++) {
            const tx = (ci * 6 + rx - (cols - 1) / 2) * cell + (reps > 1 ? (j - 0.5) * cell * 0.42 : 0), ty = (3 - ry) * cell;
            put({ x, y, z, vx: tx * 4, vy: ty * 4, vz: 0, birth: t, life: 3.6, drag: 4, grav: 0.1, size: cell * 1.75, tw: 0 }, ci % 2 ? b : a, ci % 2 ? b : a);
          }
        })));
        break;
      }
    }
  }

  const out = new THREE.Color();
  return {
    group,
    get time() { return now; },
    /** Any spark still flying (or due)? */
    get busy() { return now < busyUntil; },
    /** Send a shell up. Returns the seconds until it opens, so sound can be timed to it. */
    launch(s: Shell): number {
      const start = now + (s.delay ?? 0);
      let t = start;
      if (s.from) {
        const rise = s.rise ?? 1.1, drag = 1.1, e = (1 - Math.exp(-drag * rise)) / drag, f = s.from;
        const vx = (s.at.x - f.x) / e, vy = (s.at.y - f.y) / e, vz = (s.at.z - f.z) / e;
        A.set('#ffd98a'); B.set(s.color);
        const a = A.clone(), b = B.clone(), tail = tier === 'high' ? 16 : 9;
        tailed({ x: f.x, y: f.y, z: f.z, vx, vy, vz, birth: start, life: rise, drag, grav: 0, size: 0.55 }, a, b, tail, 0.022);
        for (let i = 0, m = n(24); i < m; i++) { // embers shaken loose on the way up
          const at = (i / m) * rise * 0.9, q = (1 - Math.exp(-drag * at)) / drag;
          put({ x: f.x + vx * q, y: f.y + vy * q, z: f.z + vz * q, vx: rnd(-0.5, 0.5), vy: rnd(-0.6, 0.2), vz: rnd(-0.3, 0.3), birth: start + at, life: rnd(0.4, 0.85), drag: 1.5, grav: 1.4, size: 0.24, tw: 1 }, a, a, 0.8);
        }
        t = start + rise;
      }
      open(s, t);
      flashes.push({ at: t, c: new THREE.Color(s.kind === 'willow' ? '#ffb84d' : s.color), k: (s.light ?? 1) * (reducedMotion ? 0.25 : 1), len: s.kind === 'willow' || s.kind === 'text' ? 2.4 : 1.15, x: s.at.x, z: s.at.z });
      pts.visible = true;
      return t - now;
    },
    /** A ground fountain of glitter (stage jets): `sec` long, `h` units tall. */
    jet(at: THREE.Vector3, h: number, sec: number, color: string, color2: string, delay = 0) {
      A.set(color); B.set(color2);
      const m = n(Math.round(56 * sec)), vy = Math.sqrt(2 * 3.4 * h) * 1.18;
      for (let i = 0; i < m; i++) {
        const q = Math.random() * 6.28, sp = rnd(0, 0.34);
        put({ x: at.x, y: at.y, z: at.z, vx: Math.cos(q) * sp, vy: vy * rnd(0.72, 1.02), vz: Math.sin(q) * sp, birth: now + delay + (i / m) * sec, life: rnd(0.9, 1.45), drag: 0.35, grav: 3.4, size: rnd(0.16, 0.3), tw: 1 }, i % 3 ? A : B, B);
      }
      pts.visible = true;
    },
    /** Stop everything at once (a skipped scene). */
    clear() {
      for (let i = 0; i < CAP; i++) life[i * 4] = -1e6;
      for (const a of attrs) a.clearUpdateRanges();
      attrs[4].needsUpdate = true;
      flashes.length = 0; busyUntil = -1; from = -1; count = 0;
      pts.visible = pool.visible = false; skyGlow.k = 0;
    },
    /** Re-send everything on the next draw (after stepping several frames without drawing). */
    resend() { for (const a of attrs) { a.clearUpdateRanges(); a.needsUpdate = true; } },
    /** Where the coloured pool of light lies. */
    poolAt(x: number, y: number, z: number) { pool.position.set(x, y, z); },
    update(dt: number, pxScale: number) {
      if (from < 0 && !pts.visible && !flashes.length) { if (skyGlow.k) skyGlow.k = 0; return; }
      now += dt;
      mat.uniforms.uTime.value = now; mat.uniforms.uScale.value = pxScale;
      if (from >= 0) {
        const m = Math.min(count, CAP), wrap = from + m - CAP;
        for (const a of attrs) {
          if (m >= CAP) { a.clearUpdateRanges(); }
          else if (wrap > 0) { a.addUpdateRange(from * a.itemSize, (CAP - from) * a.itemSize); a.addUpdateRange(0, wrap * a.itemSize); }
          else a.addUpdateRange(from * a.itemSize, m * a.itemSize);
          a.needsUpdate = true;
        }
        from = -1; count = 0;
      }
      // the light: each burst swells quickly and softly dies; several at once blend instead of adding up to white
      let sum = 0; out.setRGB(0, 0, 0);
      for (let i = flashes.length - 1; i >= 0; i--) {
        const f = flashes[i], age = now - f.at;
        if (age > f.len * 2.4) { flashes.splice(i, 1); continue; }
        if (age < 0) continue;
        const k = f.k * Math.min(1, age / 0.14) * Math.exp(-Math.max(0, age - 0.14) * (1.9 / f.len));
        sum += k; out.r += f.c.r * k; out.g += f.c.g * k; out.b += f.c.b * k;
      }
      const lit = 1 - Math.exp(-sum * 0.85);
      skyGlow.k = lit;
      if (sum > 0.001) { out.multiplyScalar(1 / sum); skyGlow.color.copy(out); poolMat.color.copy(out); }
      poolMat.opacity = lit * 0.3; pool.visible = lit > 0.01;
      if (now > busyUntil && !flashes.length) { pts.visible = false; pool.visible = false; skyGlow.k = 0; }
    },
  };
}

/** The one fireworks sky (one per page, like the renderer). */
export const fireworks = createFireworks();
