// Looking up: wish lanterns and rockets borrow the camera for a few seconds (the normal view never sees the sky). While it
// lasts, body.ny-look fades the HUD. Whoever takes the camera next, our own ending or a cutscene, world3d.ts tells this
// director it was dropped, and that one place puts everything back, so the HUD and the "looking" flag can never be stranded.
import { applyPose, blendPose, newPose, personHull, solve, type Pose } from '../cutscene/framing';
import { player } from '../player';
import { setSkyDeep } from '../render/lighting';
import { getWorld } from '../render/stage';
import { TS } from '../world';
import { ground } from './festivalKit';

const smooth = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
let looking = false;
export const isLookingUp = () => looking;
/** Hand the camera back right now (a scene is about to start). Safe to call any time. */
export function cancelLookUp() { if (looking) getWorld().setDirector(null); }

/** Ease the camera down behind the player and up at the sky for `sec`, then back. Walking off ends it early. */
export function lookUp(sec: number, dark: number): Pose {
  const world = getWorld(), px = player.x / TS, pz = player.y / TS, y = ground(px, pz);
  const tall = window.innerHeight > window.innerWidth;
  const up = solve({ az: 0, pitch: -6, fov: tall ? 58 : 48, hull: personHull(px, pz, y, 1.9), box: tall ? { x0: 0.3, x1: 0.7, y0: 0.6, y1: 0.8 } : { x0: 0.3, x1: 0.7, y0: 0.6, y1: 0.92 } }, window.innerWidth / window.innerHeight, newPose());
  if (looking) return up;
  const cam = world.camera, home = newPose(), now = newPose(), fov0 = cam.fov;
  home.pos.copy(cam.position); home.quat.copy(cam.quaternion); home.fov = fov0;
  let t = 0, back = -1, over = false;
  world.setDirector({
    shoot(camera, _focus, f) {
      if (over) return;
      t += f.dt;
      if (back < 0 && (t > sec || (t > 0.6 && f.player.moving))) back = t;
      const k = back < 0 ? smooth(t / 1.0) : 1 - smooth((t - back) / 0.9);
      setSkyDeep(dark * k);
      applyPose(camera, blendPose(home, up, k, now));
      if (back >= 0 && t - back >= 0.9) world.setDirector(null); // also drops the lens shift
    },
    dropped() {
      over = true; looking = false;
      document.body.classList.remove('ny-look');
      setSkyDeep(0); world.clearSight(null);
      cam.clearViewOffset(); cam.fov = fov0; cam.updateProjectionMatrix();
    },
  });
  // after the hand-over, so an earlier director's clean-up cannot undo it
  looking = true; document.body.classList.add('ny-look');
  // only the strip between the lens and her: nothing stands in the way of the view
  world.clearSight([{ x0: px - 1.8, z0: pz + 0.9, x1: px + 1.8, z1: Math.max(pz + 6, up.pos.z + 2) }]);
  return up;
}
