// Big sky effects that live in the shared scene: fireworks and floating wish lanterns. world3d.ts adds the group and steps
// it every frame; the cutscene runner also steps it while a preview jumps ahead (?seek=).
import * as THREE from 'three';
import { celebrate } from './celebrate';
import { fireworks } from './fireworks';
import { skyLanterns } from './skyLanterns';

export const sceneFx = new THREE.Group();
sceneFx.name = 'scene-fx';
sceneFx.add(fireworks.group, skyLanterns.group);

export function updateSceneFx(dt: number, pxScale: number) {
  fireworks.update(dt, pxScale);
  skyLanterns.update(dt, pxScale);
}
/** Advance every particle system without drawing (a preview time jump). */
export function stepAllFx(dt: number) {
  celebrate.update(dt, 500);
  updateSceneFx(dt, 500);
  fireworks.resend();
}
