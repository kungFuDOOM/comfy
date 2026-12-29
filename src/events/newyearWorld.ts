// Twinkle New Year dressing: Sugarlily Square as a midnight festival. The Midnight Star Arch (newYearArch.ts) frames the
// fountain from the north; sparkler fountains stand on the basin's rim, rose, gold, pearl and violet strings run between
// the lamp posts, lanterns and banners line the plaza, and three little stalls hold the activities (newyear.ts). Every
// solid piece sits on its own blocked tile beside the paths; the small props cast no shadows and share a few draws.
import * as THREE from 'three';
import type { EventWorld } from '../events';
import { player } from '../player';
import { festive } from '../render/lighting';
import { getWorld, sceneActive } from '../render/stage';
import { Batch, G, makeLabel } from '../render/util';
import { getClock } from '../time';
import { TS } from '../world';
import { glowPool, ground, newRoot, scatter, stall } from './festivalKit';
import { ARCH, archShow, bulbString, cableMaterial, cableTone, createArch, GOLD, lampNight, overhead, paperDrift, PEARL, POSTS, ROSE, sparkFountains, starGeo, swag, VIOLET, type Bulb } from './newYearArch';
import { LAMPS } from './twinkleLayout';

/** The fountain stands at tile (48, 42); its basin covers x 47 to 49. */
export const SQUARE = { x: 48.5, z: 42.5 };
/** Activity stalls (tiles). Cider on the cocoa stall's old pitch, wish lanterns west, the sky launcher east. */
export const CIDER_TILES = [{ x: 46, y: 45 }, { x: 47, y: 45 }], LANTERN_TILE = { x: 43, y: 42 }, LAUNCH_TILE = { x: 53, y: 42 };

/** Everything in front of the arch that a cutscene clears out of its shots (put back by resetSquare). */
let front: THREE.Group | null = null;
let hideFront = false;
export function clearSquareFront(on: boolean) { hideFront = on; if (front) front.visible = !on; }

const at = new THREE.Vector3();
/** Keep the window in the strings (newYearArch.ts) over the player. Closed during scenes, which stage her elsewhere. */
function openOverhead(px: number, pz: number) {
  const canvas = document.getElementById('game') as HTMLCanvasElement | null;
  if (!canvas || sceneActive()) { overhead.value.z = 0; return; }
  const cam = getWorld().camera, H = canvas.height;
  at.set(px, ground(px, pz) + 1, pz);
  const d = at.distanceTo(cam.position);
  at.project(cam);
  overhead.value.set((at.x * 0.5 + 0.5) * canvas.width, (at.y * 0.5 + 0.5) * H, (1.3 * H) / (2 * Math.tan((cam.fov * Math.PI) / 360) * d), at.z * 0.5 + 0.5);
}

export function createNewYearWorld(): EventWorld {
  let arch: ReturnType<typeof createArch> | null = null, spark: ReturnType<typeof sparkFountains> | null = null, paper: ReturnType<typeof paperDrift> | null = null;
  let strings: ReturnType<typeof bulbString> | null = null, last = 0;
  const cableMat = cableMaterial();
  return {
    build() {
      const root = newRoot('event-newyear');
      arch = createArch();
      root.add(arch.group);

      // sparkler fountains on the four corners of the basin
      const tips = [[-1.02, -1.02], [1.02, -1.02], [-1.02, 1.02], [1.02, 1.02]].map(([dx, dz]) => new THREE.Vector3(SQUARE.x + dx, ground(SQUARE.x, SQUARE.z) + 0.62, SQUARE.z + dz));
      const cups = new Batch();
      for (const p of tips) cups.add(G.cyl(0.1, 0.07, 0.3, 10), '#5f4aa6', { x: p.x, y: p.y - 0.42, z: p.z }).add(G.torus(0.1, 0.025, 12), '#f2b94e', { x: p.x, y: p.y - 0.27, z: p.z, rx: Math.PI / 2 }).add(G.cyl(0.02, 0.02, 0.3, 5), '#f2b94e', { x: p.x, y: p.y - 0.14, z: p.z });
      root.add(cups.build(undefined, false));
      spark = sparkFountains(tips); root.add(spark.pts);
      paper = paperDrift(SQUARE.x, SQUARE.z - 0.6); root.add(paper.pts);

      // light on the snow
      glowPool(root, ARCH.x, ARCH.z + 0.5, 6.4, '#ffb45e', 0.36);
      for (const s of [-1, 1]) { glowPool(root, ARCH.x + s * 3.1, 41.8, 4.2, s < 0 ? '#ff9ec0' : '#c3a6ff', 0.34); glowPool(root, POSTS[s < 0 ? 0 : 1].x, 40.8, 3.4, '#ffbe7a', 0.34); }
      scatter(root, [{ x: SQUARE.x, z: SQUARE.z, rad: 3.6, n: 46 }], [GOLD, ROSE, '#ffffff', '#c9b4ff', '#ffc3da'], 3103, 0.1);

      // ---- in front of the arch ----
      front = new THREE.Group(); front.name = 'ny-front'; front.visible = !hideFront;
      const wire = new Batch(), cable = new Batch(), bulbs: Bulb[] = [];
      const top = (l: { x: number; z: number }, y: number) => new THREE.Vector3(l.x + 0.5, ground(l.x + 0.5, l.z + 0.5) + y, l.z + 0.5);
      const zero = () => 0;
      swag(cable, bulbs, top(LAMPS[0], 1.95), top(LAMPS[1], 1.95), 0.35, 14, [GOLD, PEARL], zero);
      const post = POSTS.map((p, i) => new THREE.Vector3(p.x, ground(ARCH.x, 42) + 2.5, p.z + (i ? 0 : 0)));
      // nothing hangs across the south way in: that is where the player walks up, right under the lens
      swag(cable, bulbs, post[0], top(LAMPS[2], 1.9), 0.4, 13, [ROSE, PEARL, VIOLET], zero); // round the plaza: post to south lamp, both sides
      swag(cable, bulbs, post[1], top(LAMPS[3], 1.9), 0.4, 13, [VIOLET, PEARL, ROSE], zero);
      // pennants under both side strings
      for (const [a, b] of [[post[0], top(LAMPS[2], 1.9)], [post[1], top(LAMPS[3], 1.9)]]) for (let i = 1; i < 10; i++) {
        const k = (i + 0.5) / 11, p = new THREE.Vector3().lerpVectors(a, b, k);
        cable.add(G.cone(0.12, 0.22, 3), ['#ff9ec0', '#7d63c9', '#ffd98a', '#fff1e2'][i % 4], { x: p.x, y: p.y - 0.4 * 4 * k * (1 - k) - 0.13, z: p.z, rx: Math.PI, s: [1, 1, 0.12] });
      }
      // paper lanterns standing in the snow round the plaza
      for (const [x, z, c] of [[45.3, 41.2, '#ff9f7a'], [51.7, 41.2, '#c79bff'], [45.3, 43.9, '#ffc46b'], [51.7, 43.9, '#ff8fb6'], [47.3, 47.4, '#c79bff'], [50.7, 47.4, '#ffc46b'], [47.3, 50.4, '#ff8fb6'], [50.7, 50.4, '#ff9f7a']] as [number, number, string][]) {
        const y = ground(x, z);
        wire.add(G.cyl(0.12, 0.14, 0.05, 12), '#f2b94e', { x, y: y + 0.03, z }).add(G.cyl(0.1, 0.12, 0.05, 12), '#f2b94e', { x, y: y + 0.42, z });
        bulbs.push({ x, y: y + 0.23, z, r: 0.17, color: c, order: 0 });
        glowPool(front, x, z, 1.7, c, 0.3);
      }
      // the wish lantern rack
      {
        const x = LANTERN_TILE.x + 0.5, z = LANTERN_TILE.y + 0.5, y = ground(x, z);
        for (const s of [-1, 1]) wire.add(G.cyl(0.035, 0.045, 1.5, 8), '#5f4aa6', { x: x + s * 0.42, y: y + 0.75, z }).add(G.ball(0.07, 8), '#f2b94e', { x: x + s * 0.42, y: y + 1.53, z });
        wire.add(G.rbox(1.0, 0.07, 0.09, 0.03), '#7d63c9', { x, y: y + 1.42, z }).add(G.rbox(0.94, 0.3, 0.5, 0.06), '#ffd3e2', { x, y: y + 0.17, z }).add(G.rbox(1.0, 0.05, 0.56, 0.02), '#fff4ea', { x, y: y + 0.34, z });
        ['#ff9f7a', '#ffc46b', '#c79bff'].forEach((c, i) => { wire.add(G.cyl(0.008, 0.008, 0.2, 4), '#f2b94e', { x: x + (i - 1) * 0.27, y: y + 1.3, z }); bulbs.push({ x: x + (i - 1) * 0.27, y: y + 1.08, z, r: 0.115, color: c, order: 0 }); });
      }
      // the sky launcher: a painted box with three star-tipped rockets
      {
        const x = LAUNCH_TILE.x + 0.5, z = LAUNCH_TILE.y + 0.5, y = ground(x, z);
        wire.add(G.rbox(0.86, 0.36, 0.56, 0.08), '#5f4aa6', { x, y: y + 0.2, z }).add(G.rbox(0.92, 0.07, 0.62, 0.03), '#f2b94e', { x, y: y + 0.38, z }).add(starGeo(0.13, 0.03), '#fff0b8', { x, y: y + 0.2, z: z + 0.29 });
        ['#ff7fae', '#fff4ea', '#ffc95c'].forEach((c, i) => {
          const px = x + (i - 1) * 0.27, h = i === 1 ? 0.62 : 0.5;
          wire.add(G.cyl(0.085, 0.085, h, 12), c, { x: px, y: y + 0.4 + h / 2, z }).add(G.cone(0.115, 0.17, 12), '#7d63c9', { x: px, y: y + 0.48 + h, z }).add(G.torus(0.087, 0.018, 12), '#f2b94e', { x: px, y: y + 0.55, z, rx: Math.PI / 2 });
          bulbs.push({ x: px, y: y + 0.6 + h, z, r: 0.05, color: GOLD, order: 0 });
        });
      }
      const cider = stall(front, 47, 45.5, '#7d63c9', '#ffe3ec', '#ffc95c');
      { // a golden bowl of sparkle cider, three cups and the charm tray
        const c = new Batch();
        c.add(G.lathe([[0.001, 0], [0.12, 0], [0.09, 0.05], [0.24, 0.16], [0.27, 0.27], [0.24, 0.27], [0.001, 0.22]], 20), '#fff4ea', { x: -0.45, y: 0.63 }).add(G.cyl(0.235, 0.235, 0.02, 20), '#ffc95c', { x: -0.45, y: 0.88 });
        for (const x of [-0.05, 0.12, 0.29]) c.add(G.cyl(0.055, 0.03, 0.15, 10), '#ffe3ec', { x, y: 0.71, z: 0.08 }).add(G.cyl(0.048, 0.048, 0.012, 10), '#ffc95c', { x, y: 0.785, z: 0.08 });
        c.add(G.rbox(0.36, 0.05, 0.3, 0.02), '#5f4aa6', { x: 0.64, y: 0.655, z: 0.04 });
        for (const [x, z] of [[0.55, 0], [0.66, 0.1], [0.74, -0.02]]) c.add(starGeo(0.05, 0.02), '#ffd98a', { x, y: 0.7, z, rx: -Math.PI / 2 });
        cider.add(c.build(undefined, false));
      }
      const label = makeLabel('Sparkle Cider & Charms', 1.9); label.position.set(47, ground(47, 45.5) + 1.8, 45.55); front.add(label);
      glowPool(front, 47, 46.2, 3.4, '#ffcf8a', 0.36); glowPool(front, 43.5, 42.7, 2.4, '#ffb38a', 0.34); glowPool(front, 53.5, 42.7, 2.4, '#c3a6ff', 0.34);
      front.add(wire.build(undefined, false), cable.build(cableMat, false));
      strings = bulbString(bulbs); front.add(strings.mesh);
      root.add(front);
      root.traverse((o) => { if (o !== arch!.group.children[0] && o.parent !== cider) o.castShadow = false; }); // only the arch body and the stall throw shadows
      return root;
    },
    update(t) {
      if (!arch || !spark || !paper || !strings) return;
      const w = archShow.clock ?? t, dt = Math.min(0.1, Math.max(0, t - last)); last = t;
      const px = player.x / TS, pz = player.y / TS;
      arch.update(t, getClock().hour, archShow.lit === null && pz > 36.4 && pz < 40.3 && Math.abs(px - ARCH.x) < 1.7, dt);
      strings.update(t, 1, lampNight(), 0);
      cableTone(cableMat, lampNight()); openOverhead(px, pz);
      // the square is full of small lights: near it (and for the show) the big ones step back
      festive.k = archShow.lit !== null ? 0.2 : Math.max(0, Math.min(1, (20 - Math.hypot(px - SQUARE.x, pz - SQUARE.z)) / 9));
      spark.u.uTime.value = paper.u.uTime.value = w;
      spark.u.uAmount.value = archShow.lit === null ? 0.7 : 0.25 + 0.75 * archShow.blaze + 0.3 * archShow.lit;
      paper.u.uAmount.value = archShow.confetti ?? 0.3;
    },
  };
}
