// Framing solver for cutscenes that must read on any screen. A shot is a direction, a lens and a hull of points that have
// to stay visible; the distance is solved so the hull fits the part of the screen the overlays leave free, and the picture
// is slid there with a lens shift (camera.setViewOffset) so nothing leans. Overlay space is measured from the live DOM
// BEFORE a card or bubble fades in, so the camera is already out of the way when it does.
import * as THREE from 'three';

/** A screen rectangle in fractions of the viewport (y grows downward). */
export interface Box { x0: number; y0: number; x1: number; y1: number }
export interface FrameShot {
  /** Degrees the camera swings east of due south. */
  az: number;
  /** Degrees the camera looks down (negative = up). */
  pitch: number;
  /** Vertical lens angle, degrees. */
  fov: number;
  hull: THREE.Vector3[];
  box: Box;
  /** Extra distance on top of the fit (0.06 = 6% further away): shots drift from some to none. */
  push?: number;
  /** Where the hull sits in the box when there is room to spare: 0.5 centred, 1 = resting on its bottom edge. */
  rest?: number;
}
export interface Pose { pos: THREE.Vector3; quat: THREE.Quaternion; fov: number; sx: number; sy: number }
export const newPose = (): Pose => ({ pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 36, sx: 0, sy: 0 });

const R = new THREE.Vector3(), U = new THREE.Vector3(), F = new THREE.Vector3(), C = new THREE.Vector3(), q = new THREE.Vector3(), e = new THREE.Euler();
const RAD = Math.PI / 180;

export function solve(s: FrameShot, aspect: number, out: Pose): Pose {
  out.quat.setFromEuler(e.set(-s.pitch * RAD, s.az * RAD, 0, 'YXZ'));
  R.set(1, 0, 0).applyQuaternion(out.quat); U.set(0, 1, 0).applyQuaternion(out.quat); F.set(0, 0, -1).applyQuaternion(out.quat);
  const lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = lo.clone().negate();
  for (const p of s.hull) { lo.min(p); hi.max(p); }
  C.addVectors(lo, hi).multiplyScalar(0.5);
  const t = Math.tan((s.fov / 2) * RAD), bw = s.box.x1 - s.box.x0, bh = s.box.y1 - s.box.y0;
  let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
  const measure = (d: number) => {
    x0 = y0 = Infinity; x1 = y1 = -Infinity;
    for (const p of s.hull) {
      q.subVectors(p, C);
      const z = Math.max(0.05, d + q.dot(F)), px = q.dot(R) / (z * t * aspect), py = q.dot(U) / (z * t);
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    return (x1 - x0) / 2 <= bw && (y1 - y0) / 2 <= bh;
  };
  let a = 1.5, b = 120;
  for (let i = 0; i < 26; i++) { const m = (a + b) / 2; if (measure(m)) b = m; else a = m; }
  const d = b * (1 + (s.push ?? 0));
  measure(d);
  out.pos.copy(C).addScaledVector(F, -d);
  out.fov = s.fov;
  const slack = bh - (y1 - y0) / 2, bottom = 0.5 - y0 / 2;
  out.sx = 0.5 + (x0 + x1) / 4 - (s.box.x0 + s.box.x1) / 2;
  out.sy = bottom - (s.box.y1 - slack * (1 - (s.rest ?? 0.5)));
  return out;
}
export function blendPose(a: Pose, b: Pose, k: number, out: Pose): Pose {
  out.pos.lerpVectors(a.pos, b.pos, k); out.quat.slerpQuaternions(a.quat, b.quat, k);
  out.fov = a.fov + (b.fov - a.fov) * k; out.sx = a.sx + (b.sx - a.sx) * k; out.sy = a.sy + (b.sy - a.sy) * k;
  return out;
}
export const copyPose = (a: Pose, out: Pose) => blendPose(a, a, 0, out);
export function applyPose(cam: THREE.PerspectiveCamera, p: Pose) {
  const w = window.innerWidth, h = window.innerHeight;
  cam.position.copy(p.pos); cam.quaternion.copy(p.quat); cam.fov = p.fov; cam.aspect = w / h;
  cam.setViewOffset(w, h, p.sx * w, p.sy * h, w, h); // also refreshes the projection matrix
  cam.updateMatrixWorld();
}
/** The world point seen at screen (u, v) on the vertical plane z = `z`, and how many world units one screen height spans there. */
export function pointAt(p: Pose, aspect: number, u: number, v: number, z: number, out: THREE.Vector3): number {
  const t = Math.tan((p.fov / 2) * RAD);
  R.set(1, 0, 0).applyQuaternion(p.quat); U.set(0, 1, 0).applyQuaternion(p.quat); F.set(0, 0, -1).applyQuaternion(p.quat);
  q.copy(F).addScaledVector(R, (u + p.sx - 0.5) * 2 * t * aspect).addScaledVector(U, (0.5 - v - p.sy) * 2 * t);
  const k = (z - p.pos.z) / q.z;
  out.copy(p.pos).addScaledVector(q, k);
  return k * 2 * t;
}
/** Screen position (fractions) of a world point. */
export function project(p: Pose, aspect: number, w: THREE.Vector3): { u: number; v: number } {
  const t = Math.tan((p.fov / 2) * RAD);
  R.set(1, 0, 0).applyQuaternion(p.quat); U.set(0, 1, 0).applyQuaternion(p.quat); F.set(0, 0, -1).applyQuaternion(p.quat);
  q.subVectors(w, p.pos);
  const z = Math.max(0.05, q.dot(F));
  return { u: 0.5 + q.dot(R) / (z * t * aspect) / 2 - p.sx, v: 0.5 - q.dot(U) / (z * t) / 2 - p.sy };
}

// ---------- hull helpers ----------
/** A standing friend, ears and a little hop included. */
export const personHull = (x: number, z: number, y = 0.1, h = 2.05, w = 0.62): THREE.Vector3[] =>
  [y - 0.05, y + h].flatMap((py) => [-w, w].map((dx) => new THREE.Vector3(x + dx, py, z)));
export const boxHull = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): THREE.Vector3[] =>
  [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].map((z) => new THREE.Vector3(x, y, z))));

// ---------- the space the overlays need ----------
export interface UiSpace {
  portrait: boolean;
  /** Letterbox only (and, on tall screens, the Skip pill). */
  clear: Box;
  title: Box;
  dialogue: Box;
  /** Left edge of the Skip pill (lettering in the sky keeps clear of it on wide screens). */
  skipX: number;
}
/**
 * Measure the cutscene overlay: letterbox bars, title card, Skip pill and the tallest bubble any of `lines` needs. Works
 * while everything is still invisible (layout exists at opacity 0). On wide screens the title takes the left half when
 * `sideTitle` is set (see `.cs-side` in scenes.css).
 */
export function measureUi(lines: readonly string[], sideTitle = false): UiSpace {
  const W = window.innerWidth, H = window.innerHeight, portrait = H > W;
  const root = document.querySelector<HTMLElement>('.cs');
  const px = (sel: string) => root?.querySelector<HTMLElement>(sel) ?? null;
  const top = px('.cs-bar.top')?.offsetHeight ?? H * 0.075, bot = px('.cs-bar.bottom')?.offsetHeight ?? H * 0.075;
  const skip = px('.cs-skip'), skipB = skip ? skip.offsetTop + skip.offsetHeight : top + 50;
  const card = px('.cs-title'), titleB = card ? card.offsetTop + card.offsetHeight : H * 0.4;
  let bubble = 80;
  const dlg = px('.cs-dlg');
  if (root && dlg) {
    const probe = dlg.cloneNode(true) as HTMLElement;
    probe.classList.remove('on'); probe.style.visibility = 'hidden';
    root.append(probe);
    const text = probe.querySelector<HTMLElement>('.cs-text');
    for (const l of lines) { if (text) text.textContent = l; bubble = Math.max(bubble, probe.offsetHeight); }
    probe.remove();
  }
  const pad = Math.max(10, H * 0.022), side = Math.max(14, W * 0.022);
  const y0 = (top + pad) / H, y1 = 1 - (bot + pad) / H, x0 = side / W, x1 = 1 - side / W;
  const clearTop = portrait ? (skipB + pad) / H : y0;
  return {
    portrait, skipX: skip ? skip.getBoundingClientRect().left / W : 0.86,
    clear: { x0, x1, y0: clearTop, y1 },
    title: portrait || !sideTitle ? { x0, x1, y0: (titleB + pad) / H, y1 } : { x0: 0.52, x1, y0, y1 },
    dialogue: { x0, x1, y0: clearTop, y1: 1 - (bot + 14 + bubble + 20 + pad) / H }, // 20 = the name tag riding on the bubble
  };
}
