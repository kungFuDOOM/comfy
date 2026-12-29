// Day/night light rig, driven by the game clock (time.ts: darkness()).
// Morning and evening stay warm (the cool night eases in only after that warmth fades). Night is a
// readable cool blue, with the street lamps doing the warmth. The sky dome reads the colors stashed
// on the rig; fog uses the horizon so the far island melts into that sky.
import * as THREE from 'three';
import { darkness } from '../time';
import { props } from '../world';
import { applyNightToMaterials, lampCurve, lightPool, PALETTE, shadeUniforms } from './materials';
import { graphicsQuality, shadowMapSize } from './quality';
import { tileHeight } from './terrain';
import { waterLight } from './water';

interface Look {
  key: THREE.Color; keyI: number;       // sun / moon
  sky: THREE.Color; ground: THREE.Color; fillI: number; // hemisphere fill (this is what colors the shadows)
  bg: THREE.Color;                       // horizon + distance fog
  rim: THREE.Color; rimI: number;
  ao: THREE.Color;
  unlit: THREE.Color;                    // tint for unlit sign labels
  fogNear: number; fogSpan: number;      // fog starts this far *behind the camera focus* and is opaque fogSpan later
  zenith: THREE.Color;                   // top of the sky dome
  cloud: THREE.Color;
}
const look = (key: string, keyI: number, sky: string, ground: string, fillI: number, bg: string, rim: string, rimI: number, ao: string, unlit: string, fogNear: number, fogSpan: number, zenith: string, cloud: string): Look => ({
  key: new THREE.Color(key), keyI, sky: new THREE.Color(sky), ground: new THREE.Color(ground), fillI, bg: new THREE.Color(bg),
  rim: new THREE.Color(rim), rimI, ao: new THREE.Color(ao), unlit: new THREE.Color(unlit), fogNear, fogSpan,
  zenith: new THREE.Color(zenith), cloud: new THREE.Color(cloud),
});

/** Tunable looks. Intensities are physical-ish: (keyI + fillI) / PI ~= brightness of a sunlit white surface. */
// Day: creamy peach sun, lilac-blue sky fill so shade reads soft lavender (never grey), warm peach ground bounce.
// Morning: warm (~3500K) peach key and a pink zenith. Evening: deeper amber (~2700K) so the hour actually
// colors the ground, not just the fog. Night: cool blue moon, still bright enough to read faces and paths.
export const LOOKS = {
  day: look('#fff0dc', 1.76, '#e7f0ff', '#ffdccc', 1.5, '#c7eaf6', '#fff4ee', 0.42, '#dac4d6', '#ffffff', 24, 60, '#8fd0f0', '#fffdfb'),
  morning: look('#ffd7b0', 1.74, '#ffe6ee', '#ffd0b4', 1.32, '#ffd2be', '#fff0e4', 0.5, '#e4c6c4', '#fff6ee', 16, 52, '#f2b4cc', '#fff1ea'),
  evening: look('#ffb06e', 1.92, '#ffd4d0', '#ffc09a', 1.1, '#ffb492', '#ffe0b0', 0.58, '#e0b6b0', '#ffe8d6', 12, 46, '#e48aaa', '#ffe6dc'),
  night: look('#b7c6ff', 0.56, '#9eb4ff', '#7e88c8', 0.86, '#243868', '#d0dcff', 0.36, '#b4b8d4', '#8e98c0', 14, 44, '#121a38', '#8a98c0'),
};

/**
 * Coloured light thrown over the island by something big in the sky (fireworks.ts). `k` = 0 leaves the rig untouched. It
 * tints the fill light instead of adding lamps, so nothing recompiles and it costs a phone nothing.
 */
export const skyGlow = { color: new THREE.Color('#ffffff'), k: 0 };
/**
 * A square hung with dozens of lights adds up to white snow. While `k` > 0 the street lamps, ground pools, moonlight and
 * bloom step back so the small lights carry the night instead. Set every frame by whoever wants it (events/newyearWorld.ts);
 * the rig uses it once and clears it, so it can never outlive the event.
 */
export const festive = { k: 0 };
/** A scene can deepen the night sky into jewel tones so fireworks and lanterns read crisply (k: 0 = the normal sky). `back`: 0..1 backlight from a low sun ahead of the lens. */
export const skyDeep = { k: 0, back: 0, zenith: new THREE.Color(), horizon: new THREE.Color(), cloud: new THREE.Color() };
const DEEP = { midnight: ['#0d0a33', '#4c2f86', '#33276a'], dawn: ['#2f2f86', '#ff8a6e', '#c56aa4'], sunup: ['#5b78d6', '#ffae5e', '#ff9a8c'] } as const;
const deepTo = new THREE.Color();
/** `to` + `mix`: on the way from one mood to another. */
export function setSkyDeep(k: number, mood: keyof typeof DEEP = 'midnight', to: keyof typeof DEEP = mood, mix = 0, back = 0) {
  skyDeep.k = k; skyDeep.back = k > 0 ? back : 0;
  if (k > 0) [skyDeep.zenith, skyDeep.horizon, skyDeep.cloud].forEach((c, i) => c.set(DEEP[mood][i]).lerp(deepTo.set(DEEP[to][i]), mix));
}

const SHADOW_HALF = 23;    // half-size of the shadow frustum, tile units
const SHADOW_MAP = shadowMapSize(graphicsQuality()); // 1024 on phone-class devices, 2048 on desktop
const SHADOW_DIST = 50;

/** Smooth 0..1 bump centered on an hour, zero outside `width`. */
function warmBump(hour: number, center: number, width: number): number {
  const t = Math.max(0, 1 - Math.abs(hour - center) / width);
  return t * t * (3 - 2 * t);
}

export interface SkyColors {
  zenith: THREE.Color;
  horizon: THREE.Color;
  cloud: THREE.Color;
  sun: THREE.Color;
  sunDir: THREE.Vector3;
}

export interface LightRig {
  /** hour: 0..24 game clock. focus: point the camera is looking at (shadow frustum follows it).
   *  camDist: camera-to-focus distance, so the horizon fog always starts behind whatever the camera is framing.
   *  seasonId: optional whisper of season on the key and the sky (blossom / cocoa / snowfluff). */
  update(hour: number, focus: THREE.Vector3, camDist?: number, seasonId?: string): void;
  /** 0..1 clock darkness from the last update (lamps, bloom, fireflies). */
  night: number;
  /** 0..1 how far the sun and sky have moved into night. Warm hours hold this back so dusk stays amber. */
  skyNight: number;
  /** 0..1 morning + evening warmth, for the grade pass. */
  warm: number;
  /** Bloom scale for the post stack (1 = normal). */
  glow: number;
  sky: SkyColors;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  lamps: THREE.PointLight[];
}

export function createLightRig(scene: THREE.Scene): LightRig {
  const hemi = new THREE.HemisphereLight('#ffffff', '#ffffff', 1);
  const sun = new THREE.DirectionalLight('#ffffff', 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -SHADOW_HALF; sc.right = sc.top = SHADOW_HALF; sc.near = 1; sc.far = SHADOW_DIST * 2;
  sc.updateProjectionMatrix();
  // Prefer normalBias (world units along the normal) over a constant depth bias. A near-zero bias keeps
  // shadows planted on the ground (no peter-panning); the normal offset kills acne on the curved toy meshes.
  // radius is the PCF spread — r187 uses a fixed tap count, so this stays soft without extra samples.
  sun.shadow.bias = -0.00018;
  sun.shadow.normalBias = 0.026;
  sun.shadow.radius = 3.2;
  // Let a little key light through shadows: they read as soft pastel shade instead of flat grey cut-outs.
  sun.shadow.intensity = 0.8;
  scene.add(hemi, sun, sun.target);

  // Street lamps: a warm point light above each bulb plus a soft additive pool on the ground.
  const lamps: THREE.PointLight[] = [];
  for (const p of props) {
    if (p.type !== 'lamp') continue;
    const y = tileHeight(p.x, p.y);
    const l = new THREE.PointLight(PALETTE.lampGlow, 0, 7.5, 1.6);
    l.position.set(p.x + 0.5, y + 2.3, p.y + 0.5);
    lamps.push(l);
    const pool = lightPool(6.4, 6.4, '#ffca82', 0.3);
    pool.position.set(p.x + 0.5, y + 0.05, p.y + 0.5);
    scene.add(l, pool);
  }

  const cur = look('#fff', 1, '#fff', '#fff', 1, '#fff', '#fff', 0, '#fff', '#fff', 0, 1, '#fff', '#fff');
  const mixLook = (a: Look, b: Look, t: number) => {
    cur.key.lerpColors(a.key, b.key, t); cur.keyI = a.keyI + (b.keyI - a.keyI) * t;
    cur.sky.lerpColors(a.sky, b.sky, t); cur.ground.lerpColors(a.ground, b.ground, t); cur.fillI = a.fillI + (b.fillI - a.fillI) * t;
    cur.bg.lerpColors(a.bg, b.bg, t); cur.rim.lerpColors(a.rim, b.rim, t); cur.rimI = a.rimI + (b.rimI - a.rimI) * t;
    cur.ao.lerpColors(a.ao, b.ao, t); cur.unlit.lerpColors(a.unlit, b.unlit, t);
    cur.fogNear = a.fogNear + (b.fogNear - a.fogNear) * t; cur.fogSpan = a.fogSpan + (b.fogSpan - a.fogSpan) * t;
    cur.zenith.lerpColors(a.zenith, b.zenith, t); cur.cloud.lerpColors(a.cloud, b.cloud, t);
  };
  const seasonTint = new THREE.Color(), goldRim = new THREE.Color('#ffc271');
  const dir = new THREE.Vector3(), moonDir = new THREE.Vector3(0.45, 0.95, 0.4).normalize();
  const right = new THREE.Vector3(), up = new THREE.Vector3(), c = new THREE.Vector3();
  const texel = (SHADOW_HALF * 2) / SHADOW_MAP;

  const rig: LightRig = {
    sun, hemi, lamps, night: 0, skyNight: 0, warm: 0, glow: 1,
    sky: { zenith: new THREE.Color(), horizon: new THREE.Color(), cloud: new THREE.Color(), sun: new THREE.Color(), sunDir: new THREE.Vector3() },
    update(hour, focus, camDist = 18, seasonId = '') {
      const clockNight = darkness(hour);
      const morn = warmBump(hour, 7.1, 1.9);
      const eve = warmBump(hour, 18.35, 2.2);
      const warm = Math.max(morn, eve);
      // Hold the cool night back while morning or evening is up, so those hours stay warm instead of
      // sliding through grey. Lamps still follow the clock, so they glow under an amber sky.
      const held = Math.max(0, clockNight - warm * 0.75);
      const skyNight = held * held * (3 - 2 * held);
      rig.night = clockNight;
      rig.skyNight = skyNight;
      rig.warm = warm * (1 - skyNight);
      mixLook(LOOKS.day, LOOKS.morning, morn);
      mixLook(cur, LOOKS.evening, eve);
      const fest = Math.min(1, festive.k) * clockNight; festive.k = 0;
      const toNight = skyNight + (clockNight - skyNight) * fest; // a festive evening goes properly dark a little sooner
      if (toNight > 0) mixLook(cur, LOOKS.night, toNight);
      if (seasonId === 'blossom') cur.zenith.lerp(seasonTint.set('#f6c4da'), 0.14);
      else if (seasonId === 'cocoa') {
        cur.key.lerp(seasonTint.set('#ffc4a0'), 0.12);
        cur.bg.lerp(seasonTint.set('#ffd0b4'), 0.1);
      } else if (seasonId === 'snowfluff') {
        cur.key.lerp(seasonTint.set('#d5e4ff'), 0.16);
        cur.sky.lerp(seasonTint.set('#d5e2ff'), 0.16);
        cur.zenith.lerp(seasonTint.set('#d5e6f8'), 0.2);
        cur.bg.lerp(seasonTint.set('#e7f2fb'), 0.12);
      }

      sun.color.copy(cur.key); sun.intensity = cur.keyI;
      hemi.color.copy(cur.sky); hemi.groundColor.copy(cur.ground); hemi.intensity = cur.fillI;
      (scene.background as THREE.Color).copy(cur.bg);
      rig.sky.zenith.copy(cur.zenith);
      rig.sky.horizon.copy(cur.bg);
      rig.sky.cloud.copy(cur.cloud);
      rig.sky.sun.copy(cur.key);
      const fog = scene.fog as THREE.Fog | null;
      if (fog) {
        // fog hugs the horizon: it begins past the framed subject (gameplay ~16-28 units, menu ~40+), so characters and
        // the mid-ground are never milked, while the far sea and island edges melt softly into the sky
        fog.color.copy(cur.bg);
        fog.near = camDist + cur.fogNear;
        fog.far = fog.near + cur.fogSpan;
      }
      shadeUniforms.uRimColor.value.copy(cur.rim);
      shadeUniforms.uRimStrength.value = cur.rimI;
      shadeUniforms.uAoTint.value.copy(cur.ao);
      shadeUniforms.uRainWet.value = 0;
      shadeUniforms.uSnowTint.value = 0;
      rig.glow = 1 - 0.55 * fest;
      applyNightToMaterials(clockNight, cur.unlit, 1 - 0.62 * fest);
      const e = lampCurve(clockNight);
      for (const l of lamps) { l.intensity = e * 13 * (1 - 0.78 * fest); l.visible = e > 0.01; }

      // key direction: sun drifts left -> right through the day (always a little towards the camera so
      // fronts of things are lit), and hands over to a fixed moon at night
      const f = Math.max(0, Math.min(1, (hour - 6) / 13));
      dir.set(-0.62 * Math.cos(f * Math.PI) - 0.3, 0.8 + 0.35 * Math.sin(f * Math.PI), 0.48).normalize();
      dir.lerp(moonDir, skyNight).normalize();
      shadeUniforms.uKeyDir.value.copy(dir);
      rig.sky.sunDir.copy(dir);

      // shadow frustum follows the camera focus, snapped to shadow texels so edges don't crawl
      right.crossVectors(dir, c.set(0, 1, 0)).normalize(); up.crossVectors(right, dir).normalize();
      const rx = Math.round(focus.dot(right) / texel) * texel, uy = Math.round(focus.dot(up) / texel) * texel, dz = focus.dot(dir);
      c.set(0, 0, 0).addScaledVector(right, rx).addScaledVector(up, uy).addScaledVector(dir, dz);
      sun.target.position.copy(c);
      sun.position.copy(c).addScaledVector(dir, SHADOW_DIST);
      sun.target.updateMatrixWorld();

      waterLight.uSunColor.value.copy(cur.key).multiplyScalar(cur.keyI / Math.PI);
      waterLight.uSkyColor.value.copy(cur.sky).multiplyScalar(cur.fillI / Math.PI);
      waterLight.uGroundColor.value.copy(cur.ground).multiplyScalar(cur.fillI / Math.PI);
      waterLight.uSunDir.value.copy(dir);
      waterLight.uNight.value = skyNight;

      if (fest > 0) {
        sun.intensity *= 1 - 0.4 * fest; hemi.intensity *= 1 - 0.56 * fest;
        (scene.background as THREE.Color).multiplyScalar(1 - 0.3 * fest); rig.sky.horizon.multiplyScalar(1 - 0.3 * fest);
        if (fog) fog.color.multiplyScalar(1 - 0.3 * fest);
      }
      if (skyDeep.k > 0.002) {
        const dim = 1 - 0.5 * skyDeep.k * (1 - clockNight); // a rocket sent up by day dims the light with the sky
        sun.intensity *= dim; hemi.intensity *= dim;
        (scene.background as THREE.Color).lerp(skyDeep.horizon, skyDeep.k);
        if (fog) fog.color.lerp(skyDeep.horizon, skyDeep.k * 0.85);
        if (skyDeep.back > 0) { // facing the sunrise: less flat fill, a gold rim on everybody, and clear air
          const b = skyDeep.back;
          hemi.intensity *= 1 - 0.14 * b; hemi.color.lerp(goldRim, 0.22 * b); hemi.groundColor.lerp(goldRim, 0.3 * b);
          shadeUniforms.uRimColor.value.lerp(goldRim, 0.8 * b); shadeUniforms.uRimStrength.value += 0.45 * b;
          if (fog) { fog.near += 12 * b; fog.far += 45 * b; }
        }
      }
      if (skyGlow.k > 0.002) {
        const g = Math.min(1, skyGlow.k);
        hemi.color.lerp(skyGlow.color, 0.62 * g); hemi.groundColor.lerp(skyGlow.color, 0.3 * g);
        hemi.intensity += 0.85 * g;
        shadeUniforms.uRimColor.value.lerp(skyGlow.color, 0.6 * g);
        shadeUniforms.uRimStrength.value += 0.4 * g;
        waterLight.uSkyColor.value.lerp(skyGlow.color, 0.55 * g);
      }
    },
  };
  return rig;
}
