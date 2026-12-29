// The stage both New Year scenes share: where everybody stands on wide and tall screens, a camera that solves its framing
// round the overlays (cutscene/framing.ts), cheers with squash and stretch, a scheduler on scene time (so ?seek= lands
// exactly), and one restore() that puts the square, the sky, the sound and the lens back after a full play or a skip.
import * as THREE from 'three';
import { festival, setMusicDuck } from '../audio';
import { applyPose, blendPose, boxHull, copyPose, measureUi, newPose, personHull, pointAt, project, solve, type Box, type FrameShot, type Pose, type UiSpace } from '../cutscene/framing';
import type { Beat, RunnerCtx } from '../cutscene/runner';
import { presentNpcs } from '../npc';
import type { ActorMesh } from '../render/actors';
import { fireworks, reducedMotion, textAspect, type ShellKind } from '../render/fireworks';
import { setSkyDeep } from '../render/lighting';
import { skyLanterns } from '../render/skyLanterns';
import { TS } from '../world';
import { ground } from './festivalKit';
import { ARCH, archShow, resetArchShow } from './newYearArch';
import { clearSquareFront } from './newyearWorld';

interface Rig extends ActorMesh { model: THREE.Group; arms: { pivot: THREE.Group; sx: number }[] }
export interface Spot { x: number; z: number; front: boolean }
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const ease01 = (x: number) => { const t = clamp01(x); return t * t * t * (t * (t * 6 - 15) + 10); };

/** Lamps, trees, signs, fences and stalls in these rectangles fold away for the scene (the fountain and arch stay). */
const SIGHT = [
  { x0: 39.5, z0: 35.2, x1: 57.5, z1: 38 }, { x0: 44.5, z0: 0, x1: 53.4, z1: 35.2 },
  { x0: 38.5, z0: 40.5, x1: 46.6, z1: 74 }, { x0: 50.4, z0: 40.5, x1: 58.5, z1: 74 }, { x0: 46.6, z0: 44.2, x1: 50.4, z1: 74 },
];
/** Where a friend steps up to say a line: in front of the fountain, framed by the arch, nobody within arm's reach. */
const MARK = { x: ARCH.x, z: 46.1 };
/** The plane the fireworks open on: behind the arch, in front of the town. */
export const SKY_Z = 36;

export type ShotName = string;
export type ShotDef = (s: Stage, u: number) => FrameShot;

export class Stage {
  portrait = window.innerHeight > window.innerWidth;
  ui!: UiSpace;
  aspect = 1;
  readonly spots = new Map<string, Spot>();
  private key = '';
  private shots: Record<ShotName, ShotDef>;
  private lines: string[];
  private cur: { name: ShotName; at: number; dur: number; life: number } | null = null;
  private from = newPose(); private now = newPose(); private to = newPose();
  private queue: { at: number; fn: () => void }[] = [];
  private pulses: number[] = [];
  private cheerFrom = 1e9; private cheerTo = 1e9;
  private yaw = new Map<string, number>(); private armK = new Map<string, number>();
  /** 'cam' = toward the audience, 'sky' = backs to us, watching the show, or a friend's id to look at. */
  gaze: 'cam' | 'sky' | string = 'cam';
  armsUp = 0;
  private fov0 = 36;
  /** Who is on the speaking mark, and which friends would crowd or be sliced by that close-up. */
  private speaker: string | null = null; private crowd = new Set<string>();
  private c!: RunnerCtx;
  /** Rough last scene time, for scheduling from beats. */
  get tt() { return this.c.tt; }

  constructor(o: { cast: string[]; speakers: string[]; lines: string[]; shots: Record<ShotName, ShotDef> }) {
    this.shots = o.shots; this.lines = o.lines;
    const order = [...o.speakers.filter((s) => o.cast.includes(s)), ...o.cast.filter((s) => !o.speakers.includes(s))];
    // Wide: one row either side of the arch, speakers nearest. Tall: three staggered rows (three in front, two at the
    // basin, the rest beside the arch), spaced so every face shows between the heads in front of it.
    const wide = [-2.85, 3.95, -3.95, 5.05, -5.05, 6.15, -6.15, 7.25], tall: [number, number][] = [[-1.45, 48.4], [1.45, 48.4], [-2.15, 45.4], [2.15, 45.4]], flank = [-3.1, 3.1, -4.2, 4.2];
    const put = (id: string, dx: number, front = 0) => this.spots.set(id, { x: ARCH.x + dx, z: front ? front : 41.7 + Math.max(0, Math.abs(dx) - 2.85) * 0.12, front: front > 0 });
    if (this.portrait) { put('player', 0, 48.4); order.forEach((id, i) => (i < 4 ? put(id, ...tall[i]) : put(id, flank[i - 4]))); }
    else { put('player', 2.85); order.forEach((id, i) => put(id, wide[i])); }
  }
  get ids() { return [...this.spots.keys()]; }

  setup(c: RunnerCtx) {
    this.c = c; this.fov0 = c.world.camera.fov;
    document.querySelector('.cs')?.classList.add('cs-side');
    c.world.clearSight(SIGHT); clearSquareFront(true);
    fireworks.clear(); skyLanterns.clear();
    fireworks.poolAt(ARCH.x, ground(ARCH.x, 44) + 0.06, 43.5);
    this.measure();
  }
  /** Put a friend at a point right away (before the first frame). */
  place(id: string, x: number, z: number) {
    this.c.point(id); // registers them, so the runner puts them back afterwards
    const n = presentNpcs().find((m) => m.def.id === id);
    if (n) { n.x = n.tx = x * TS; n.y = n.ty = z * TS; n.moving = false; n.facing = 'down'; }
  }
  private measure() {
    const key = `${window.innerWidth}x${window.innerHeight}`;
    if (key === this.key) return;
    this.key = key; this.aspect = window.innerWidth / window.innerHeight; this.ui = measureUi(this.lines, true);
    if (this.speaker) this.findCrowd(this.speaker);
  }

  // ---------- close-ups ----------
  /** Cut to a friend on the mark. It is a cut, both ways, so nobody is ever seen stepping up, vanishing or popping back. */
  speak(id: string, life = 6) {
    this.endSpeak();
    this.speaker = id; this.place(id, MARK.x, MARK.z); this.yaw.set(id, 0);
    archShow.bell = false;
    this.findCrowd(id);
    this.cutTo(`who:${id}`, life);
  }
  private endSpeak() {
    const id = this.speaker, s = id && this.spots.get(id);
    if (!id || !s) return;
    this.speaker = null; this.crowd.clear(); archShow.bell = true;
    this.place(id, s.x, s.z); this.yaw.delete(id);
  }
  /** Everyone whose place would overlap the speaker or be cut by the screen's edge at either end of the push-in. */
  private findCrowd(id: string) {
    this.crowd.clear();
    for (const u of [0, 1]) {
      const pose = this.pose(`who:${id}`, u);
      const span = (x: number, z: number, w: number) => { const p = personHull(x, z, 0.1, 2.05, w).map((q) => project(pose, this.aspect, q).u); return [Math.min(...p), Math.max(...p)]; };
      const [a, b] = span(MARK.x, MARK.z, 0.95);
      for (const [o, s] of this.spots) { const [x0, x1] = span(s.x, s.z, 0.8); if (o !== id && (x0 < 0.005 || x1 > 0.995 || (x1 > a && x0 < b))) this.crowd.add(o); }
    }
  }

  // ---------- hulls ----------
  /** The arch with its star; `wide` also keeps the bulbs on the shoulders in. */
  archHull() { return boxHull(ARCH.x - 2.5, 0.1, ARCH.z - 0.2, ARCH.x + 2.5, ARCH.tip + 0.1, ARCH.z + 0.3); }
  person(id: string) { const s = this.spots.get(id) ?? this.spots.get('player')!; return personHull(s.x, s.z, 0.1, id === 'nimbus' ? 2.4 : 1.95); }
  castHull(max = 99) { return [...this.spots.values()].filter((s) => s.front || Math.abs(s.x - ARCH.x) < max).flatMap((s) => personHull(s.x, s.z, 0.1, 2.35)); }

  // ---------- camera ----------
  /** Move to a shot over `dur` s; it then keeps drifting gently through its `life`. */
  shot(name: ShotName, dur: number, life = 6) {
    if (this.speaker) { this.endSpeak(); this.cutTo(name, life); return; }
    if (this.cur) copyPose(this.now, this.from);
    this.cur = { name, at: this.tt, dur: this.cur ? dur : 0, life };
  }
  private cutTo(name: ShotName, life: number) { this.cur = { name, at: this.tt, dur: 0, life }; }
  pose(name: ShotName, u = 1): Pose { return solve(this.shots[name](this, u), this.aspect, newPose()); }
  shoot(camera: THREE.PerspectiveCamera, focus: THREE.Vector3) {
    this.measure();
    if (!this.cur) return;
    const age = this.tt - this.cur.at, u = reducedMotion ? 1 : clamp01(age / this.cur.life);
    solve(this.shots[this.cur.name](this, u * (2 - u)), this.aspect, this.to);
    const k = this.cur.dur > 0 ? ease01(age / this.cur.dur) : 1;
    if (k >= 1) copyPose(this.to, this.now); else blendPose(this.from, this.to, k, this.now);
    applyPose(camera, this.now);
    focus.set(ARCH.x, 0, 43.2);
  }

  // ---------- time ----------
  after(sec: number, fn: () => void) { this.queue.push({ at: this.tt + sec, fn }); }
  /** Everybody hops once, together, right now. */
  pulse() { this.pulses.push(this.tt); }
  cheer(sec: number) { this.cheerFrom = this.tt; this.cheerTo = this.tt + sec; }

  /** Per-frame staging: due events, then cheers, looks and arms. */
  stage(dt: number) {
    const tt = this.tt;
    for (const q of [...this.queue]) if (tt >= q.at) { this.queue.splice(this.queue.indexOf(q), 1); q.fn(); }
    let i = 0;
    for (const [id, place] of this.spots) {
      const spot = id === this.speaker ? MARK : place;
      const v = (id === 'player' ? this.c.world.playerMesh : this.c.world.villager(id)) as Rig | undefined;
      const lag = ((i * 0.37) % 1) * 0.42, me = i++;
      if (!v?.model) continue;
      v.root.visible = !this.crowd.has(id);
      const p = this.c.point(id), home = Math.hypot(p.x - spot.x, p.z - spot.z) < 0.25;
      // hops: a crouch, a stretched leap, a soft squash on landing
      let y = 0, sq = 1, up = this.armsUp;
      const hop = (age: number, len: number, h: number) => {
        const q = age / len;
        if (q < 0 || q >= 1) return;
        if (q < 0.14) sq = 1 - 0.13 * Math.sin((q / 0.14) * Math.PI * 0.5);
        else if (q < 0.78) { const f = (q - 0.14) / 0.64; y = 4 * h * f * (1 - f); sq = 1 + 0.13 * Math.pow(Math.abs(1 - 2 * f), 2); }
        else sq = 1 - 0.15 * Math.sin(((q - 0.78) / 0.22) * Math.PI);
      };
      for (const at of this.pulses) hop(tt - at - lag * 0.18, 0.62, 0.2);
      const ch = tt - this.cheerFrom - lag, total = this.cheerTo - this.cheerFrom;
      if (ch >= 0 && ch < total) {
        const len = 0.66 + (me % 3) * 0.05, n = Math.floor(ch / len);
        if ((n + 1) * len <= total + 0.4) { up = Math.max(up, 0.8 + 0.2 * Math.sin(tt * 9 + me)); hop(ch - n * len, len, (n + me) % 3 === 2 ? 0.1 : 0.3); }
      }
      v.root.position.y += y;
      const s = v.root.scale; s.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
      const ak = (this.armK.get(id) ?? 0) + (up - (this.armK.get(id) ?? 0)) * Math.min(1, dt * 9); this.armK.set(id, ak);
      if (ak > 0.01) for (const a of v.arms) { a.pivot.rotation.z += (a.sx * 2.45 - a.pivot.rotation.z) * ak; a.pivot.rotation.x += (-0.3 - a.pivot.rotation.x) * ak; }
      // looks: turned a little inwards, toward the audience, the sky or whoever is speaking
      if (!home) { this.yaw.set(id, v.model.rotation.y); continue; }
      const dx = spot.x - ARCH.x;
      let want = -Math.sign(dx) * Math.min(0.42, Math.abs(dx) * 0.12);
      if (this.gaze === 'sky') want = Math.PI * (dx > 0 ? -1 : 1) * 0.86;
      else if (this.gaze !== 'cam' && this.gaze !== id) { const o = this.gaze === this.speaker ? MARK : this.spots.get(this.gaze); if (o) want = Math.max(-0.85, Math.min(0.85, Math.atan2(o.x - spot.x, Math.max(0.8, o.z - spot.z + 1.2)))); }
      const y0 = this.yaw.get(id) ?? v.model.rotation.y, y1 = y0 + (want - y0) * Math.min(1, dt * 7);
      this.yaw.set(id, y1); v.model.rotation.y = y1;
    }
  }

  // ---------- fireworks, placed by screen position so every burst fits every screen ----------
  /** Free sky of a shot: between the letterbox (or Skip pill) and the tip of the star. */
  sky(name: ShotName): { pose: Pose; box: Box } {
    const pose = this.pose(name), tip = project(pose, this.aspect, new THREE.Vector3(ARCH.x, ARCH.tip, ARCH.z)).v;
    const c = this.ui.clear;
    return { pose, box: { x0: c.x0, x1: c.x1, y0: c.y0, y1: Math.max(c.y0 + 0.16, tip - 0.015) } };
  }
  /**
   * One shell in the free sky of shot `name`. (u, v) = place in that sky, `r` = radius as a share of the largest burst that
   * fits; it is nudged inwards so nothing is ever cut off. It leaves now, opens after `rise` s, with sound.
   */
  shell(name: ShotName, kind: ShellKind, u: number, v: number, r: number, color: string, color2: string, o: { rise?: number; light?: number; text?: string; quiet?: boolean } = {}) {
    const { pose, box } = this.sky(name);
    if (kind === 'text') { // lettering has the sky to itself: clear of the bar, the Skip pill and the star, and centred
      box.y0 += 0.02;
      if (!this.portrait) { box.x1 = Math.min(box.x1, this.ui.skipX - 0.02); box.x0 = 1 - box.x1; }
    } else box.y1 += Math.abs(u - 0.5) > 0.15 ? 0.11 : 0.05; // bursts are big: they may dip behind the star and the roofs
    const w = (box.x1 - box.x0) * this.aspect, h = box.y1 - box.y0; // in screen heights
    const wide = kind === 'text' ? textAspect(o.text ?? '') : 1, max = Math.min(w / 2, (h / 2) * wide) * 0.94, rad = max * r, rv = rad / wide;
    const cu = Math.max(box.x0 + rad / this.aspect, Math.min(box.x1 - rad / this.aspect, box.x0 + (box.x1 - box.x0) * u));
    const cv = Math.max(box.y0 + rv, Math.min(box.y1 - rv, box.y0 + h * v));
    const at = new THREE.Vector3(), span = pointAt(pose, this.aspect, cu, cv, SKY_Z, at), rise = o.rise ?? 1.1;
    fireworks.launch({ kind, at, size: rad * span, color, color2, from: new THREE.Vector3(ARCH.x + (at.x - ARCH.x) * 0.72, 0.4, SKY_Z), rise, light: o.light, text: o.text });
    if (!o.quiet) { festival.whoosh(rise, 0.5 + r * 0.5); festival.boom(0.5 + r, rise, kind === 'crackle' || kind === 'willow'); }
  }

  /** Back to normal: called once when the scene ends, watched or skipped. (The runner itself restores hidden scenery.) */
  restore() {
    resetArchShow(); clearSquareFront(false);
    fireworks.clear(); skyLanterns.clear(); festival.stop(); setMusicDuck(1); setSkyDeep(0);
    this.queue.length = 0; this.speaker = null; this.crowd.clear();
    if (!this.c) return;
    for (const id of this.spots.keys()) { const r = (id === 'player' ? this.c.world.playerMesh : this.c.world.villager(id))?.root; if (r) { r.scale.set(1, 1, 1); r.visible = true; } }
    const cam = this.c.world.camera;
    cam.clearViewOffset(); cam.fov = this.fov0; cam.updateProjectionMatrix();
  }
}

export const call = (fn: (c: RunnerCtx) => void): Beat => ({ type: 'call', fn });
export const wait = (sec: number): Beat => ({ type: 'wait', sec });

// ---------- shots both scenes use ----------
const inset = (b: Box, x: number, y = 0): Box => { const w = (b.x1 - b.x0) * x, h = (b.y1 - b.y0) * y; return { x0: b.x0 + w, x1: b.x1 - w, y0: b.y0 + h, y1: b.y1 - h }; };
/** Title: the arch by itself, beside the card on wide screens and under it on tall ones. */
export const titleShot: ShotDef = (s, u) => ({
  az: s.portrait ? 0 : -8 + 5 * u, pitch: s.portrait ? 12 : -9, fov: s.portrait ? 48 : 40,
  hull: [...s.archHull(), ...(s.portrait ? s.castHull() : boxHull(ARCH.x - 1.2, 0, 43.7, ARCH.x + 1.2, 0.4, 43.7))], box: s.ui.title, push: 0.1 - 0.08 * u, rest: s.portrait ? 0.7 : 1,
});
/** Everyone and the whole arch. */
export const groupShot: ShotDef = (s, u) => ({
  az: 5 - 5 * u, pitch: s.portrait ? 17 : 7, fov: s.portrait ? 50 : 34, hull: [...s.archHull(), ...s.castHull()], box: s.ui.clear, push: 0.07 - 0.06 * u, rest: 0.8,
});
/** One friend on the speaking mark: dead centre above the dialogue box, whole, with the arch round them like a frame. */
export const speakerShot = (id: string): ShotDef => (s, u) => {
  const side = Math.sign((s.spots.get(id)?.x ?? ARCH.x) - ARCH.x) || 1;
  return {
    az: side * 2.5 * (1 - u), pitch: s.portrait ? 2.5 : 3, fov: s.portrait ? 40 : 30,
    hull: personHull(MARK.x, MARK.z, 0.1, id === 'nimbus' ? 2.4 : 2.05, 0.85), box: inset(s.ui.dialogue, s.portrait ? 0.08 : 0, 0.03), push: 0.12 * (1 - u), rest: s.portrait ? 0.7 : 0.9,
  };
};
/** Lots of sky over the arch: the show, or lanterns on their way up. `share` = how much of the height the group may take. */
export const skyShot = (share: number, tallShare: number, drift = 3): ShotDef => (s, u) => {
  const c = s.ui.clear, h = c.y1 - c.y0;
  return { az: drift - 2 * drift * u, pitch: s.portrait ? 11 : 4, fov: s.portrait ? 54 : 40, hull: [...s.archHull(), ...s.castHull()], box: { ...c, y0: c.y1 - h * (s.portrait ? tallShare : share) }, push: 0.08 - 0.07 * u, rest: 1 };
};
