// The big 5-4-3-2-1. Its place is worked out from the shot it appears in (open sky beside the arch on wide screens, a band
// kept free above the star on tall ones) and it is posed from scene time, so it is right after a ?seek= jump too.
import * as THREE from 'three';
import { project } from '../cutscene/framing';
import { ARCH } from './newYearArch';
import type { ShotName, Stage } from './newYearStage';

const TONES: Record<number, [string, string]> = { 5: ['#8f74e8', '#5f4aa6'], 4: ['#59b9e0', '#2f86b4'], 3: ['#e56d9d', '#bf4a7c'], 2: ['#5fc9a4', '#3a9c7c'], 1: ['#f0a93c', '#c47f1c'] };

export function createCount(stage: Stage, shot: ShotName) {
  const el = document.createElement('div');
  el.className = 'ny-count'; el.setAttribute('aria-hidden', 'true');
  document.getElementById('ui')?.append(el);
  let at = -1, n = 0, key = '';
  function place() {
    const k = `${window.innerWidth}x${window.innerHeight}`;
    if (k === key) return;
    key = k;
    const pose = stage.pose(shot), W = window.innerWidth, H = window.innerHeight, c = stage.ui.clear;
    const left = project(pose, stage.aspect, new THREE.Vector3(ARCH.x - 2.5, 3, ARCH.z)).u, tip = project(pose, stage.aspect, new THREE.Vector3(ARCH.x, ARCH.tip, ARCH.z)).v;
    const roofs = project(pose, stage.aspect, new THREE.Vector3(41.5, 4.75, 34)).v; // clear of the café roof and its sign
    const box = stage.portrait ? { x0: c.x0, x1: c.x1, y0: c.y0, y1: tip - 0.01 } : { x0: c.x0, x1: left, y0: c.y0, y1: roofs };
    const w = (box.x1 - box.x0) * W, h = (box.y1 - box.y0) * H;
    el.style.left = `${((box.x0 + box.x1) / 2) * W}px`; el.style.top = `${((box.y0 + box.y1) / 2) * H}px`;
    el.style.fontSize = `${Math.round(Math.max(48, Math.min(260, h * 0.92, w * 0.7)))}px`;
  }
  return {
    show(num: number, tt: number) {
      n = num; at = tt; el.textContent = String(num);
      const [a, b] = TONES[num] ?? TONES[1];
      el.style.textShadow = `0 .025em 0 ${a}, 0 .055em 0 ${b}, 0 0 .22em rgba(255,214,140,.7)`;
    },
    /** Pop in, sit, lift away. */
    update(tt: number) {
      if (!n) return;
      place();
      const a = tt - at, inn = Math.min(1, a / 0.2), out = Math.max(0, Math.min(1, (a - 0.74) / 0.2));
      const pop = inn < 1 ? 0.45 + 0.7 * inn : 1 + 0.15 * Math.exp(-(a - 0.2) * 12);
      el.style.opacity = String(a > 1.1 ? 0 : inn * (1 - out));
      el.style.transform = `translate(-50%, -50%) translateY(${(-0.1 * out).toFixed(3)}em) scale(${(pop + out * 0.12).toFixed(3)})`;
    },
    destroy() { el.remove(); },
  };
}
