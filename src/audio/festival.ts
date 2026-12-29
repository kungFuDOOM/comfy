// The Twinkle New Year sound set, all synthesized: countdown ticks that climb, tower bells, rocket whooshes, round firework
// booms with crackle, and an original little fanfare. Everything runs through one "show" bus so a skipped scene can be
// hushed at once (stop()), including notes that were already scheduled.
import { getGraph } from './engine';
import { sfxMuted } from './sfx';
import { midiHz as M } from './voices';

interface Bus { ctx: AudioContext; out: GainNode; noise: AudioBuffer }
let bus: GainNode | null = null;
function live(): Bus | null {
  const g = getGraph();
  if (!g || g.ctx.state !== 'running' || sfxMuted()) return null;
  if (!bus) { bus = g.ctx.createGain(); bus.gain.value = 1; bus.connect(g.sfxIn); }
  return { ctx: g.ctx, out: bus, noise: g.noise };
}

function tone(b: Bus, t: number, hz: number, dur: number, peak: number, type: OscillatorType = 'sine', attack = 0.005, slideTo?: number) {
  const o = b.ctx.createOscillator(), a = b.ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(hz, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  a.gain.setValueAtTime(0.0001, t); a.gain.linearRampToValueAtTime(peak, t + attack); a.gain.exponentialRampToValueAtTime(0.0001, t + attack + dur);
  o.connect(a).connect(b.out); o.start(t); o.stop(t + attack + dur + 0.05);
}
function hiss(b: Bus, t: number, type: BiquadFilterType, f0: number, f1: number, q: number, peak: number, attack: number, dur: number) {
  const n = b.ctx.createBufferSource(), f = b.ctx.createBiquadFilter(), a = b.ctx.createGain();
  n.buffer = b.noise; n.loop = true;
  f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + attack + dur);
  a.gain.setValueAtTime(0.0001, t); a.gain.linearRampToValueAtTime(peak, t + attack); a.gain.exponentialRampToValueAtTime(0.0001, t + attack + dur);
  n.connect(f).connect(a).connect(b.out); n.start(t, Math.random()); n.stop(t + attack + dur + 0.05);
}
/** A struck bell: a few inharmonic partials, the high ones dying first. */
function bell(b: Bus, t: number, m: number, peak: number, dur: number) {
  const f = M(m);
  for (const [r, g, d] of [[0.5, 0.5, 1.1], [1, 1, 1], [1.19, 0.32, 0.7], [2, 0.42, 0.6], [2.74, 0.24, 0.36], [4.1, 0.1, 0.2]]) tone(b, t, f * r, dur * d, peak * g, 'sine', 0.003);
}

export const festival = {
  /** One second of the countdown; `left` = the number being shouted. Each is a step higher and a little bigger. */
  count(left: number) {
    const b = live(); if (!b) return;
    const t = b.ctx.currentTime, m = [84, 81, 79, 76, 74, 72][Math.min(5, left)] ?? 72;
    tone(b, t, 150, 0.16, 0.34, 'sine', 0.003, 62);
    hiss(b, t, 'bandpass', 2600, 1800, 1.4, 0.1, 0.002, 0.05);
    tone(b, t, M(m), 0.34, 0.2, 'triangle'); tone(b, t, M(m + 12), 0.2, 0.08);
    hiss(b, t + 0.5, 'bandpass', 3400, 3000, 2, 0.045, 0.002, 0.035); // the off-beat tock
  },
  /** Midnight: the tower bell and a shimmer over it. */
  midnight() {
    const b = live(); if (!b) return;
    const t = b.ctx.currentTime;
    bell(b, t, 67, 0.3, 3.4); bell(b, t + 0.02, 79, 0.12, 2.2);
    [1.15, 2.3].forEach((d, i) => bell(b, t + d, i ? 72 : 67, 0.17, 2.6));
    [84, 88, 91, 96, 100, 103].forEach((m, i) => tone(b, t + 0.08 + i * 0.05, M(m), 0.6, 0.055));
  },
  /** A small hand bell (the arch, a stall). */
  chime(m = 84) { const b = live(); if (b) { const t = b.ctx.currentTime; bell(b, t, m, 0.13, 1.4); bell(b, t + 0.14, m + 7, 0.09, 1.2); } },
  /** The comet: a breathy climb with a whistle in it. */
  whoosh(sec = 1.1, k = 1, delay = 0) {
    const b = live(); if (!b) return;
    const t = b.ctx.currentTime + delay, f = 520 + Math.random() * 160;
    hiss(b, t, 'bandpass', 500, 3200, 1.1, 0.11 * k, sec * 0.7, sec * 0.3);
    tone(b, t, f, sec * 0.92, 0.035 * k, 'sine', sec * 0.25, f * 2.7);
  },
  /** The burst: a round thump, an airy bloom, then (optionally) crackle raining down. `delay` = seconds until it opens. */
  boom(size = 1, delay = 0, crackle = false) {
    const b = live(); if (!b) return;
    const t = b.ctx.currentTime + delay, k = Math.min(1.25, 0.55 + size * 0.4), d = 0.92 + Math.random() * 0.16;
    tone(b, t, 118 * d, 0.55 + size * 0.2, 0.42 * k, 'sine', 0.004, 38);
    tone(b, t, 230 * d, 0.16, 0.14 * k, 'triangle', 0.002, 90);
    hiss(b, t, 'lowpass', 1500, 190, 0.6, 0.24 * k, 0.006, 0.55 + size * 0.25);
    tone(b, t + 0.03, M(84 + ((Math.random() * 5) | 0) * 2), 0.5, 0.028 * k); // a glassy glint on top
    if (!crackle) return;
    for (let i = 0; i < 16; i++) hiss(b, t + 0.55 + Math.random() * 0.95, 'bandpass', 3000 + Math.random() * 2600, 2600, 2.4, 0.03 + Math.random() * 0.05, 0.001, 0.028);
  },
  /** Glitter falling (willows, stage jets). */
  shimmer(sec = 1.6, delay = 0) {
    const b = live(); if (!b) return;
    const t = b.ctx.currentTime + delay, notes = [96, 100, 103, 108, 105, 98];
    for (let i = 0; i < sec * 9; i++) tone(b, t + (i / 9) * (0.9 + Math.random() * 0.2), M(notes[(Math.random() * notes.length) | 0]), 0.22, 0.016);
  },
  /** An original eight-bar tune for the show: warm chords, a skipping melody and a bell on the downbeats. About 16 s. */
  fanfare(delay = 0) {
    const b = live(); if (!b) return;
    const t0 = b.ctx.currentTime + delay, beat = 0.5;
    const chords: [number, number[]][] = [[48, [60, 64, 67]], [55, [59, 62, 67]], [57, [60, 64, 69]], [53, [60, 65, 69]], [48, [60, 64, 67]], [52, [59, 64, 67]], [53, [60, 65, 69]], [55, [59, 65, 67]]];
    chords.forEach(([root, notes], bar) => {
      const t = t0 + bar * 4 * beat;
      tone(b, t, M(root), beat * 1.7, 0.13, 'triangle', 0.01); tone(b, t + beat * 2, M(root + 7), beat * 1.5, 0.09, 'triangle', 0.01);
      for (const n of notes) { tone(b, t, M(n), beat * 3.6, 0.035, 'triangle', 0.12); for (const o of [1, 1.5, 3, 3.5]) tone(b, t + o * beat, M(n + 12), 0.16, 0.022); }
      bell(b, t, notes[2] + 12, 0.05, 1.3);
    });
    // [beat, midi, length in beats]
    const tune: [number, number, number][] = [
      [0, 79, 1], [1, 76, 0.5], [1.5, 79, 0.5], [2, 84, 1.5], [3.5, 83, 0.5], [4, 81, 0.5], [4.5, 79, 0.5], [5, 83, 1], [6, 86, 1.8],
      [8, 84, 1], [9, 81, 0.5], [9.5, 84, 0.5], [10, 88, 1.5], [11.5, 86, 0.5], [12, 84, 1], [13, 81, 1], [14, 77, 0.75], [14.75, 79, 0.25], [15, 81, 1],
      [16, 79, 1], [17, 84, 0.5], [17.5, 88, 0.5], [18, 91, 1.5], [19.5, 88, 0.5], [20, 86, 0.5], [20.5, 88, 0.5], [21, 83, 1], [22, 79, 1.8],
      [24, 81, 0.5], [24.5, 84, 0.5], [25, 89, 1], [26, 88, 0.5], [26.5, 84, 0.5], [27, 81, 1], [28, 83, 0.5], [28.5, 86, 0.5], [29, 91, 1], [30, 89, 0.5], [30.5, 86, 0.5], [31, 83, 1],
    ];
    for (const [at, m, len] of tune) { const t = t0 + at * beat; tone(b, t, M(m), len * beat * 1.25, 0.085, 'triangle', 0.008); tone(b, t, M(m + 12), len * beat * 0.7, 0.028); }
    const end = t0 + 32 * beat;
    for (const n of [60, 67, 72, 76, 79, 84]) tone(b, end, M(n), 2.6, 0.055, 'triangle', 0.02);
    bell(b, end, 84, 0.1, 2.6);
  },
  /** A slow, warm rise for the first sunrise. About 9 s. */
  sunrise(delay = 0) {
    const b = live(); if (!b) return;
    const t = b.ctx.currentTime + delay;
    [[0, [48, 60, 64, 67]], [2.6, [53, 60, 65, 69]], [5.2, [48, 60, 67, 76]]].forEach(([d, ns]) => { for (const n of ns as number[]) tone(b, t + (d as number), M(n), 3.4, 0.05, 'triangle', 0.7); });
    [[0.6, 76], [1.3, 79], [2.0, 84], [3.2, 81], [3.9, 84], [4.6, 88], [5.8, 91], [6.6, 88], [7.2, 96]].forEach(([d, m]) => { tone(b, t + d, M(m), 1.3, 0.05); });
  },
  /** Two cups meet. */
  clink() { const b = live(); if (!b) return; const t = b.ctx.currentTime; for (const [d, m] of [[0, 100], [0.035, 105], [0.05, 112]]) tone(b, t + d, M(m), 0.5, 0.07, 'sine', 0.001); hiss(b, t + 0.12, 'highpass', 3800, 5200, 0.7, 0.03, 0.02, 0.4); },
  /** A lantern leaves your hands: a breath of air and three rising notes. */
  lantern() { const b = live(); if (!b) return; const t = b.ctx.currentTime; hiss(b, t, 'bandpass', 380, 1100, 0.8, 0.07, 0.35, 0.7); [72, 79, 84, 91].forEach((m, i) => tone(b, t + 0.2 + i * 0.2, M(m), 0.9, 0.07)); },
  /** Hush the whole show right away, scheduled notes included. */
  stop() {
    const old = bus; bus = null;
    if (!old) return;
    old.gain.setTargetAtTime(0, old.context.currentTime, 0.12);
    window.setTimeout(() => old.disconnect(), 900);
  },
};
