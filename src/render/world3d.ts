// Three.js world: renderer, camera rig, lights, picking, and per-frame sync with game state.
import * as THREE from 'three';
import type { Facing } from '../art/characters';
import type { Look } from '../clothes/types';
import type { Act } from '../actions';
import { bus } from '../bus';
import { VILLAGERS } from '../data';
import { npcs, type Npc } from '../npc';
import type { Season } from '../time';
import type { FootSurface } from '../audio';
import { MAP_H, MAP_W, TS } from '../world';
import { createPlayerMesh, createVillagerMesh, type ActorMesh, type Expression } from './actors';
import { createPetMesh } from './petMesh';
import type { PetPose } from '../pet';
import { createDynamic } from './dynamic';
import { visualSeason } from '../events';
import { createEventLayer } from './eventLayer';
import { createMerchantLayer } from './merchant3d';
import { createLightRig } from './lighting';
import { createSky } from './sky';
import { stepWind } from './wind';
import { PALETTE } from './materials';
import { createBeach } from './beach';
import { celebrate, confettiAt, heartsPopAt, petHeartsAt, poofAt, Shape, twinkleAt, welcomeAt, welcomeTrickle } from './celebrate';
import { birthdayFriends, unreadLetters } from '../friends';
import { createNature, inZone, type SightZone } from './nature';
import { sceneFx, updateSceneFx } from './sceneFx';
import { createParticles } from './particles';
import { createPlayerActs } from './playerActs';
import { createPost } from './post';
import { animateStructures, createStructures } from './structures';
import { createTownHomesLayer } from './townHomesLayer';
import { createTerrain, heightAtUnits } from './terrain';
import { createWeatherLayer } from './weatherLayer';
import { view } from '../weather';

export interface FrameInput {
  t: number;
  dt: number;
  hour: number;
  season: Season;
  /** Draw the island in exactly this season, skipping the event dressing (a cutscene holding autumn until the first snow). */
  seasonLook?: Season;
  player: { x: number; y: number; facing: Facing; moving: boolean; running?: boolean; surface?: FootSurface };
  /** What the player is wearing (or trying on). */
  look: Look;
  /** Worn accessory item id (see boutique.currentAccessory). Omitted = none. */
  accessory?: string | null;
  /** Show the weather (rain, snow, puddles, grey sky). Omitted = clear skies, for the title screen and cutscenes. */
  weather?: boolean;
  /** What the player is busy doing (fishing, watering...); omitted = nothing, so menus and cutscenes ease back to idle. */
  act?: Act | null;
  /** The pet companion this frame (omitted / null = not adopted, or a scene that should not show her). */
  pet?: PetPose | null;
  npcs: Npc[];
  talkedToday(id: string): boolean;
  /** Photo mode (photo.ts): her face, and how far she turns away from the camera (radians; 0 = facing it). Omitted = normal play. */
  photo?: { expression: Expression; turn: number };
}

export type Pick =
  | { kind: 'npc'; id: string }
  | { kind: 'station'; id: string }
  | { kind: 'pet' }
  | { kind: 'ground'; wx: number; wy: number }; // world pixels (1 tile = TS)

// Camera: high three-quarter view. Offset is relative to the follow target, in tile units.
const CAM_BACK = 10;
const CAM_UP = 12; // slightly shallower pitch so rooftop shop signs stay in frame
const FOV = 36;
const MAX_DPR = 2;
const MAX_DPR_TOUCH = 1.5;

export interface World3D {
  resize(): void;
  render(f: FrameInput): void;
  pick(sx: number, sy: number, npcs: Npc[]): Pick | null;
  snapCamera(px: number, py: number): void;
  /** Nudge the camera (radians / zoom units). Yaw, pitch and zoom are clamped so it can't flip or enter the player. */
  orbit(dYaw: number, dTilt: number, dZoom: number): void;
  resetCamera(): void;
  /** Photo mode: a free camera (full orbit, low angles, close-ups) centred on the player. Leaving it eases back to the follow cam. */
  setPhotoCamera(on: boolean): void;
  /** Render a fresh frame and copy it to a new 2D canvas (long side capped at `maxSide`). Null if the copy fails. */
  capture(maxSide: number): HTMLCanvasElement | null;
  /** Show the little tap marker at a ground point (world px); null hides it. */
  marker(wx: number | null, wy?: number): void;
  /** Current (smoothed) yaw: 0 = camera south of the player looking north; + moves the camera east. */
  yaw(): number;
  /** For scripted scenes (main menu, cutscenes): add props here, and drive the camera with a Director. */
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  playerMesh: ActorMesh;
  villager(id: string): ActorMesh | undefined;
  /** While set, the director owns the camera (and may re-pose actors). Pass null to return to the follow camera. */
  setDirector(d: Director | null): void;
  /**
   * Clear a cutscene's line of sight: trees, grass tufts, posts, signs and the merchant's stall standing inside the rectangles (tiles)
   * are hidden. null puts everything back; the runner always does that when a scene ends, watched or skipped.
   */
  clearSight(zones: readonly SightZone[] | null): void;
}

export interface Director {
  /** Called after actors are placed on the ground; move/rotate/hide them here. */
  stage?(f: FrameInput): void;
  /** Set camera.position + orientation, and `focus` to the point of interest (shadows and particles follow it). */
  shoot(camera: THREE.PerspectiveCamera, focus: THREE.Vector3, f: FrameInput): void;
  /** Something else took the camera (or it was handed back): undo anything this director left switched on. */
  dropped?(): void;
}

const YAW_MAX = 1.0;
const TILT_MAX = 0.2; // +/- radians around the default pitch
const ZOOM_MIN = 0.6, ZOOM_MAX = 1.45;
// photo mode: the whole circle, from near the ground to nearly top-down, and from a close-up out to a wide view
const PHOTO = { yaw: Infinity, tiltMin: -0.72, tiltMax: 0.5, zoomMin: 0.16, zoomMax: 1.8 };

export function createWorld3D(canvas: HTMLCanvasElement): World3D {
  // No canvas MSAA: the post stack renders into its own multisampled HDR target.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.sky); // sky + fog colors are driven by the light rig
  scene.fog = new THREE.Fog(PALETTE.sky, 45, 95);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 260);
  const rig = createLightRig(scene); // day/night key + fill, lamp point lights, glow materials
  const sky = createSky(); // gradient, soft clouds, sun/moon (follows the camera)
  scene.add(sky.object);
  const post = createPost(renderer, scene, camera); // HDR -> lamp bloom -> grade -> tone map

  const terrain = createTerrain();
  const nature = createNature();
  const beach = createBeach();
  const structures = createStructures();
  const dynamic = createDynamic();
  const particles = createParticles(); // after structures: reads the café steam vents
  const eventLayer = createEventLayer(); // seasonal event decorations (events.ts)
  const weather = createWeatherLayer(); // rain / snow, puddles, cloud shadows (driven by the weather view)
  const merchantLayer = createMerchantLayer(); // the traveling merchant's stall (merchant.ts)
  const townHomes = createTownHomesLayer(); // friends' little houses, only once they have moved in (townHomes.ts)
  const merchantWrap = new THREE.Group(); // so clearSight can hide the stall without touching the layer's own visibility
  merchantWrap.add(merchantLayer.group);
  scene.add(terrain.group, nature.group, beach, structures, dynamic.group, eventLayer.group, merchantWrap, townHomes.group, particles.group, weather.group, celebrate.group, sceneFx);

  // A friend moving in (bus 'friendArrived', only from a live unlock, never a save restore): a burst of hearts at
  // their spot, then a gentle trickle for a few seconds so the welcome is still there if the camera is elsewhere.
  const trickle = { at: new THREE.Vector3(), left: 0, acc: 0 };
  bus.on('friendArrived', (id: string) => {
    const n = npcs.find((x) => x.def.id === id);
    const def = n?.def ?? VILLAGERS.find((v) => v.id === id);
    if (!def) return;
    const ux = n ? n.x / TS : def.home.x + 0.5, uz = n ? n.y / TS : def.home.y + 1;
    const at = new THREE.Vector3(ux, heightAtUnits(ux, uz) + 0.6, uz);
    welcomeAt(at);
    trickle.at.copy(at); trickle.left = 6; trickle.acc = 0;
  });

  // Friendship (bus 'celebrate' from friends.ts): hearts over the friend for a new heart, confetti for a birthday or ten hearts.
  const friendAt = (id: string) => {
    const n = npcs.find((x) => x.def.id === id);
    if (!n) return null;
    const ux = n.x / TS, uz = n.y / TS;
    return new THREE.Vector3(ux, heightAtUnits(ux, uz) + 1.0, uz);
  };
  bus.on('celebrate', (e: { id: string; kind: 'heart' | 'max' | 'birthday' }) => {
    const at = friendAt(e.id);
    if (!at) return;
    if (e.kind === 'heart') heartsPopAt(at);
    else { confettiAt(at); welcomeAt(at); }
  });
  let birthdayAcc = 0;
  // the mailbox flag stands up while a letter is waiting (cheap: re-read only when the game state changes)
  let mailUnread = unreadLetters();
  bus.on('change', () => { mailUnread = unreadLetters(); });
  let mailFlag: THREE.Object3D | undefined;

  // A region party hat was earned: confetti over the player.
  bus.on('partyHat', () => {
    const p = player.root.position;
    confettiAt(new THREE.Vector3(p.x, p.y + 0.8, p.z));
  });

  // A Collection Log set was completed: confetti and twinkles over the player.
  bus.on('setComplete', () => {
    const p = player.root.position, at = new THREE.Vector3(p.x, p.y + 0.8, p.z);
    confettiAt(at); twinkleAt(at);
  });

  const player = createPlayerMesh();
  scene.add(player.root);
  const acts = createPlayerActs(player); // activity poses, held props, fishing line and splashes
  scene.add(acts.group);
  const petMesh = createPetMesh(); // hidden until a frame carries a pet pose
  scene.add(petMesh.root);
  const petUnits = (x: number, y: number) => new THREE.Vector3(x / TS, heightAtUnits(x / TS, y / TS) + 0.35, y / TS);
  bus.on('petHearts', (p: { x: number; y: number }) => petHeartsAt(petUnits(p.x, p.y)));
  bus.on('petPoof', (p: { x: number; y: number }) => poofAt(petUnits(p.x, p.y), 0.8));
  bus.on('petAdopted', (p: { x: number; y: number }) => welcomeAt(petUnits(p.x, p.y)));
  const villagers = new Map<string, ActorMesh>();

  let seasonId = '';
  const target = new THREE.Vector3(48, 0, 46);
  const camPos = new THREE.Vector3();
  let aspect = 1;
  const actorY = new Map<ActorMesh, number>();
  let director: Director | null = null;

  function resize() {
    // cap the pixel ratio (lower on touch devices): the HDR MSAA target + bloom scale with it
    const dpr = Math.min(matchMedia('(pointer: coarse)').matches ? MAX_DPR_TOUCH : MAX_DPR, window.devicePixelRatio || 1);
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    post.setSize(window.innerWidth, window.innerHeight, dpr);
    canvas.style.width = window.innerWidth + 'px';
    canvas.style.height = window.innerHeight + 'px';
    aspect = window.innerWidth / window.innerHeight;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }

  // player-controlled camera offsets (smoothed toward their targets)
  const cam = { yaw: 0, yawT: 0, tilt: 0, tiltT: 0, zoom: 1, zoomT: 1, lift: 0 };
  let photoCam = false;
  let lastNight = 0;
  const basePitch = Math.atan2(CAM_UP, CAM_BACK), baseDist = Math.hypot(CAM_UP, CAM_BACK);

  function placeCamera() {
    // pull back on narrow/portrait screens so the same amount of town fits
    const k = (aspect < 1 ? 1 + (1 - aspect) * 0.9 : 1) * cam.zoom;
    const pitch = basePitch + cam.tilt, d = baseDist * k;
    const horiz = Math.cos(pitch) * d;
    camPos.set(target.x + Math.sin(cam.yaw) * horiz, target.y + cam.lift + Math.sin(pitch) * d, target.z + Math.cos(cam.yaw) * horiz);
    camera.position.copy(camPos);
    camera.lookAt(target.x, target.y + cam.lift, target.z);
  }

  function place(a: ActorMesh, px: number, py: number) {
    const ux = px / TS, uz = py / TS;
    const gy = heightAtUnits(ux, uz);
    const cur = actorY.get(a) ?? gy;
    const ny = cur + (gy - cur) * 0.25;
    actorY.set(a, ny);
    a.root.position.set(ux, ny, uz);
  }

  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const bufSize = new THREE.Vector2();
  // tap marker: a soft pink ring that pulses and fades
  const markerMat = new THREE.MeshBasicMaterial({ color: '#ff8fb6', transparent: true, opacity: 0, depthTest: false, side: THREE.DoubleSide });
  const markerMesh = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.34, 28), markerMat);
  markerMesh.rotation.x = -Math.PI / 2;
  markerMesh.renderOrder = 10;
  markerMesh.visible = false;
  scene.add(markerMesh);
  let markerT = -1;
  let sightHidden: THREE.Object3D[] = [];

  return {
    resize,
    snapCamera(px, py) { target.set(px / TS, 0, py / TS); placeCamera(); },
    orbit(dYaw, dTilt, dZoom) {
      const L = photoCam ? PHOTO : { yaw: YAW_MAX, tiltMin: -TILT_MAX, tiltMax: TILT_MAX, zoomMin: ZOOM_MIN, zoomMax: ZOOM_MAX };
      cam.yawT = Math.max(-L.yaw, Math.min(L.yaw, cam.yawT + dYaw));
      cam.tiltT = Math.max(L.tiltMin, Math.min(L.tiltMax, cam.tiltT + dTilt));
      cam.zoomT = Math.max(L.zoomMin, Math.min(L.zoomMax, cam.zoomT + dZoom));
    },
    setPhotoCamera(on) {
      if (on === photoCam) return;
      photoCam = on;
      if (on) { cam.tiltT = -0.2; cam.zoomT = 0.55; return; } // start close on her, a little lower than the follow cam
      // back to the follow camera: take the shortest way round, then ease into the normal limits
      const turns = Math.round(cam.yawT / (Math.PI * 2)) * Math.PI * 2;
      cam.yaw -= turns; cam.yawT -= turns;
      cam.yawT = Math.max(-YAW_MAX, Math.min(YAW_MAX, cam.yawT));
      cam.tiltT = Math.max(-TILT_MAX, Math.min(TILT_MAX, cam.tiltT));
      cam.zoomT = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, cam.zoomT));
    },
    capture(maxSide) {
      markerMesh.visible = false;
      post.render(lastNight); // a fresh frame, drawn and copied in the same task so the buffer is still valid
      const src = renderer.domElement;
      if (!src.width || !src.height) return null;
      const k = Math.min(1, maxSide / Math.max(src.width, src.height));
      const out = document.createElement('canvas');
      out.width = Math.max(1, Math.round(src.width * k)); out.height = Math.max(1, Math.round(src.height * k));
      const g = out.getContext('2d');
      if (!g) return null;
      g.drawImage(src, 0, 0, out.width, out.height);
      return out;
    },
    marker(wx, wy = 0) {
      if (wx === null) { markerT = -1; markerMesh.visible = false; return; }
      const ux = wx / TS, uz = wy / TS;
      markerMesh.position.set(ux, heightAtUnits(ux, uz) + 0.08, uz);
      markerT = 0; markerMesh.visible = true;
    },
    resetCamera() {
      const turns = Math.round(cam.yaw / (Math.PI * 2)) * Math.PI * 2; // after a photo-mode spin, take the short way home
      cam.yaw -= turns;
      cam.yawT = 0; cam.tiltT = 0; cam.zoomT = 1;
    },
    yaw: () => cam.yaw,
    scene, camera, playerMesh: player,
    villager: (id) => villagers.get(id),
    clearSight(zones) {
      for (const o of sightHidden) o.visible = true;
      sightHidden = [];
      nature.clear(zones); terrain.clear(zones);
      merchantWrap.visible = !zones || !inZone(zones, 56, 42.5); // her pitch (merchant.ts)
      particles.group.visible = !zones; // fireflies and drifting motes would float right past the lens
      if (!zones) return;
      for (const o of structures.children) if (o.visible && inZone(zones, o.position.x, o.position.z)) { o.visible = false; sightHidden.push(o); }
    },
    setDirector(d) {
      const old = director;
      director = d;
      if (old && old !== d) old.dropped?.(); // before the new owner sets anything up
      if (!d) { player.root.visible = true; camera.clearViewOffset(); target.y = 0; }
    },
    render(f) {
      // an active seasonal event can dress the island in another season's look (Twinkle Season is snowy from late November)
      const season = f.seasonLook ?? visualSeason(f.season);
      if (season.id !== seasonId) { seasonId = season.id; terrain.setSeason(season); nature.setSeason(season); particles.setSeason(season); }

      player.setLook(f.look);
      player.setAccessory(f.accessory ?? null);
      place(player, f.player.x, f.player.y);
      player.setFacing(f.player.facing, f.dt);
      player.animate(f.t, f.player.moving, !!f.player.running);
      player.setExpression(f.photo?.expression ?? 'sweet');
      if (f.photo) player.model.rotation.y = cam.yaw + f.photo.turn; // face the lens (the camera can be anywhere round her)
      acts.update(f.t, f.dt, f.act);
      particles.dust(f.dt, !!f.player.running, player.root.position, f.player.surface ?? 'grass');
      if (f.pet) {
        petMesh.root.visible = true;
        place(petMesh, f.pet.x, f.pet.y);
        petMesh.setPose(f.pet, f.t, f.dt);
      } else petMesh.root.visible = false;
      for (const [id, v] of villagers) v.root.visible = f.npcs.some((n) => n.def.id === id); // absent villagers (e.g. Nimbus by day) hide
      for (const n of f.npcs) {
        let v = villagers.get(n.def.id);
        if (!v) { v = createVillagerMesh(n.def); villagers.set(n.def.id, v); scene.add(v.root); }
        place(v, n.x, n.y);
        v.setFacing(n.facing, f.dt);
        v.animate(f.t, n.moving);
        v.setAlert?.(!f.talkedToday(n.def.id));
      }
      if (markerT >= 0) {
        markerT += f.dt;
        const m = markerT < 0.18 ? markerT / 0.18 : 1;
        markerMesh.scale.setScalar(0.7 + 0.3 * m + 0.08 * Math.sin(markerT * 8));
        markerMat.opacity = Math.max(0, 0.95 * Math.min(1, (1.6 - markerT) / 0.5));
        if (markerT > 1.6) { markerT = -1; markerMesh.visible = false; }
      }
      dynamic.update(f.t);
      animateStructures(f.t);
      eventLayer.update(f.t);
      townHomes.update();
      merchantLayer.update(f.t, f.dt, f.player.x, f.player.y);
      nature.update(f.t, target.x, target.z);
      terrain.update(f.t);

      director?.stage?.(f);

      // follow cam (smoothed, clamped to the island)
      const ahead = photoCam ? 0 : 1.2; // the follow cam looks a touch ahead (north) of the player; photo mode centres on her
      const tx = Math.max(6, Math.min(MAP_W - 6, f.player.x / TS)), tz = Math.max(6, Math.min(MAP_H - 6, f.player.y / TS - ahead));
      const k = 1 - Math.pow(0.001, f.dt);
      const ck = 1 - Math.pow(0.0005, f.dt);
      cam.lift += ((photoCam ? 0.75 : 0) - cam.lift) * ck;
      cam.yaw += (cam.yawT - cam.yaw) * ck; cam.tilt += (cam.tiltT - cam.tilt) * ck; cam.zoom += (cam.zoomT - cam.zoom) * ck;
      if (director) director.shoot(camera, target, f);
      else { target.x += (tx - target.x) * k; target.z += (tz - target.z) * k; placeCamera(); }
      // continuous (not bucketed) so dawn/dusk blend smoothly and the shadow frustum follows the camera
      rig.update(f.hour, target, camera.position.distanceTo(target), season.id);
      weather.group.visible = !!f.weather;
      if (f.weather) { weather.update(f.t, target); weather.grade(rig, scene); }
      sky.update(camera.position, f.t, rig, season.id);
      const gust = f.weather ? 1 + view.rain * 0.55 + view.over * 0.12 - view.snow * 0.3 : 1;
      stepWind(f.t, Math.max(0.4, gust));
      const pxScale = renderer.getDrawingBufferSize(bufSize).y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
      particles.update(f.t, rig.night, target, pxScale, heightAtUnits, f.weather ? view.rain + view.snow * 0.5 : 0);
      if (trickle.left > 0) {
        trickle.left -= f.dt; trickle.acc += f.dt;
        while (trickle.acc >= 0.3) { trickle.acc -= 0.3; welcomeTrickle(trickle.at); }
      }
      // birthdays: a friend whose day it is keeps a soft trickle of hearts and confetti over their head
      birthdayAcc += f.dt;
      if (birthdayAcc > 1.2) {
        birthdayAcc = 0;
        for (const d of birthdayFriends()) {
          const n = f.npcs.find((x) => x.def.id === d.id);
          if (!n) continue;
          const ux = n.x / TS, uz = n.y / TS;
          const at = new THREE.Vector3(ux, heightAtUnits(ux, uz) + 1.5, uz);
          welcomeTrickle(at);
          celebrate.burst(at, { count: 3, colors: ['#ff9ec0', '#ffe27a', '#8fe0c0', '#c9a8ff', '#9bd4ff'], shapes: [Shape.Dot, Shape.Star], spread: 0.3, speed: 0.5, up: 1.0, gravity: 1.0, size: [0.1, 0.17], life: [1.2, 1.7] });
        }
      }
      if (!mailFlag) mailFlag = structures.getObjectByName('mailFlag');
      if (mailFlag) { const want = mailUnread > 0 ? 0 : -Math.PI / 2 + 0.2; mailFlag.rotation.z += (want - mailFlag.rotation.z) * Math.min(1, f.dt * 5); }
      celebrate.update(f.dt, pxScale);
      updateSceneFx(f.dt, pxScale);
      lastNight = rig.night;
      post.render(rig.night, { warm: rig.warm, cool: rig.skyNight, over: f.weather ? view.over : 0, glow: rig.glow });
    },
    pick(sx, sy, npcs) {
      const r = canvas.getBoundingClientRect();
      ndc.set(((sx - r.left) / r.width) * 2 - 1, -(((sy - r.top) / r.height) * 2 - 1));
      // villagers: forgiving screen-space test on their torso
      let best: Npc | null = null, bd = 38;
      for (const n of npcs) {
        tmp.set(n.x / TS, heightAtUnits(n.x / TS, n.y / TS) + 0.7, n.y / TS).project(camera);
        const d = Math.hypot(((tmp.x - ndc.x) * r.width) / 2, ((tmp.y - ndc.y) * r.height) / 2);
        if (d < bd) { bd = d; best = n; }
      }
      // the pet: small, so a forgiving test on her middle. Villagers win ties (she trots right beside them and the
      // player), a direct hit on her beats a station behind her, and a near-miss only counts if nothing else was hit.
      let dp = Infinity;
      if (petMesh.root.visible) {
        const q = petMesh.root.position;
        tmp.set(q.x, q.y + 0.3, q.z).project(camera);
        dp = Math.hypot(((tmp.x - ndc.x) * r.width) / 2, ((tmp.y - ndc.y) * r.height) / 2);
      }
      if (best && dp + 6 >= bd) return { kind: 'npc', id: best.def.id };
      if (dp < 18 || best) return { kind: 'pet' }; // (best here means the pet was clearly closer than the villager)
      ray.setFromCamera(ndc, camera);
      const sh = ray.intersectObjects(structures.children, true).find((i) => i.object.userData.stationId !== undefined);
      if (sh) return { kind: 'station', id: sh.object.userData.stationId };
      if (dp < 36) return { kind: 'pet' };
      if (!ray.ray.intersectPlane(plane, hit)) return null;
      return { kind: 'ground', wx: hit.x * TS, wy: hit.z * TS };
    },
  };
}


let shared: World3D | null = null;
/** The one renderer for the page: gameplay, the main menu backdrop and cutscenes all draw through it. */
export function sharedWorld3D(canvas: HTMLCanvasElement): World3D {
  return (shared ??= createWorld3D(canvas));
}
