// The two Twinkle New Year scenes, both in Sugarlily Square round the Midnight Star Arch (newYearArch.ts).
//
// `new-year` (Dec 31): friends hurry in, the arch lights up notch by notch through 5, 4, 3, 2, 1, the bell swings and the
// whole sky goes off, then a quiet toast. Plays by itself once per save on the evening of the peak day; the arch can play
// it again (and on Jan 1 for anyone who slept through it). Watched or skipped, a real play pays the `night` milestone once.
// `new-year-dawn` (Jan 1): everyone lets a wish lantern go and the first sun of the year comes up. Pays `dawn` once.
//
// Staging, framing and clean-up live in newYearStage.ts; the beat loop, UI and skip handling in cutscene/runner.ts.
// Previews (?cutscene=new-year / new-year-dawn, with &seek=<s> and &hold=1) never mark seen, never pay, never save.
import * as THREE from 'three';
import { festival, setMusicDuck, sfx } from '../audio';
import { toast } from '../bus';
import { hourRamp, isRunnerPlaying, playCutscene, type Beat } from '../cutscene/runner';
import { pointAt, project } from '../cutscene/framing';
import { bumpEvent, eventCounter, hasClaimed, isEventActive, isPeakDay } from '../events';
import { eventAttended } from '../friends';
import { presentNpcs } from '../npc';
import { sceneActive } from '../render/stage';
import { hasSeenCutscene } from '../save';
import { getClock } from '../time';
import { getWorld } from '../render/stage';
import { reducedMotion, fireworks, type ShellKind } from '../render/fireworks';
import { setSkyDeep } from '../render/lighting';
import { skyLanterns } from '../render/skyLanterns';
import { cutsceneParam } from '../cutscene/presets';
import { isPanelOpen } from '../ui/dom';
import { ARCH, archShow, GOLD, ROSE, VIOLET } from './newYearArch';
import { createCount } from './newYearCount';
import { ease01, groupShot, skyShot, speakerShot, Stage, titleShot, call, wait, type ShotDef } from './newYearStage';
import { NEWYEAR, NEWYEAR_COUNTER } from './newyearIds';
import { ground } from './festivalKit';

export const NEW_YEAR_ID = 'new-year', DAWN_ID = 'new-year-dawn';
let playing = false;
export const newYearPlaying = () => playing;

/** Real plays wait for the evening; the scene itself always renders the midnight sky. */
export const EVENING = 17.5;
const owed = () => !playing && !hasSeenCutscene(NEW_YEAR_ID) && isEventActive(NEWYEAR) && isPeakDay(NEWYEAR);
const readyNow = () => !isPanelOpen() && !sceneActive() && !isRunnerPlaying();

/**
 * Called from startGame. Quietly polls (no retry cap: the night is long and a panel can stay open) until the scene has
 * been watched, the night is over, or the screen is clear on a Dec 31 evening. One timer at a time.
 */
let boot = 0;
export function maybeStartNewYear(blocked: () => boolean) {
  if (boot || cutsceneParam) return;
  const go = () => {
    boot = 0;
    if (!owed()) return;
    if (blocked() || !readyNow() || getClock().hour < EVENING) { boot = window.setTimeout(go, 5000); return; }
    startNewYear();
  };
  boot = window.setTimeout(go, 2400);
}

type Line = { ids: string[]; text: string };
/** Lines paired with whoever of the friends living here can say them; anyone present is the last resort. */
function speakers(cast: string[], lines: Line[]) {
  return lines.map((l) => ({ who: [...l.ids, ...cast].find((id) => cast.includes(id)) ?? '', text: l.text }));
}
const MINT = '#6fe3c0', SKYBLUE = '#7cc4ff', CREAM = '#fff0c8';
/** The show: [seconds after midnight that it opens, kind, x, y, size, colour, second colour]. x, y, size are shares of the free sky. */
const SHOW: [number, ShellKind, number, number, number, string, string][] = [
  [0, 'chrys', 0.5, 0.5, 1, GOLD, ROSE],
  [1.5, 'ring', 0.2, 0.45, 0.72, ROSE, CREAM], [2.0, 'ring', 0.8, 0.45, 0.72, VIOLET, CREAM],
  [3.3, 'star', 0.26, 0.5, 0.78, GOLD, CREAM], [3.9, 'heart', 0.74, 0.5, 0.78, '#ff5f97', '#ffc2d8'],
  [5.5, 'crackle', 0.5, 0.45, 0.92, MINT, CREAM],
  [6.6, 'cross', 0.18, 0.5, 0.7, SKYBLUE, ROSE], [7.1, 'cross', 0.82, 0.5, 0.7, ROSE, SKYBLUE],
  [9.4, 'text', 0.5, 0.45, 0.92, GOLD, '#ff86b4'],
  [13.2, 'willow', 0.28, 0.32, 0.86, GOLD, '#ff9a5c'], [13.6, 'willow', 0.72, 0.32, 0.86, GOLD, '#ff9a5c'],
  [15.4, 'peony', 0.14, 0.5, 0.66, ROSE, CREAM], [15.65, 'chrys', 0.86, 0.5, 0.7, VIOLET, SKYBLUE], [15.9, 'peony', 0.38, 0.4, 0.74, MINT, CREAM],
  [16.15, 'ring', 0.64, 0.45, 0.76, SKYBLUE, CREAM], [16.5, 'chrys', 0.5, 0.5, 1, GOLD, ROSE], [16.8, 'crackle', 0.2, 0.4, 0.7, '#ff5f97', GOLD], [17.05, 'crackle', 0.8, 0.4, 0.7, VIOLET, GOLD],
];
const SHOW_LEN = 19;

/** Friends arrive from the road behind the arch (wide) or stroll in from both sides (tall screens' front row). */
function entrances(stage: Stage, castIds: string[]): Beat[] {
  return [...castIds, 'player'].map((id, i): Beat => ({ type: 'walk', who: id, to: stage.spots.get(id)!, speed: 1.9 + (i % 3) * 0.2, wait: false }));
}
function placeForEntrance(stage: Stage, castIds: string[]) {
  castIds.forEach((id, i) => { const s = stage.spots.get(id)!, side = Math.sign(s.x - ARCH.x) || 1; if (s.front) stage.place(id, s.x + side * (3.2 + (i % 2)), s.z + 0.1); else stage.place(id, s.x - side * Math.min(0.9, Math.abs(s.x - ARCH.x) * 0.14), 38.7 - (i % 3) * 0.35); });
}

/** Play it. `preview` = the ?cutscene= debug play: any day, never marked seen, never paid. */
export function startNewYear(onDone?: () => void, preview = false) {
  if (playing || isRunnerPlaying()) return;
  playing = true;
  const cast = presentNpcs().map((n) => n.def.id);
  const L = speakers(cast, [
    { ids: ['mimsy', 'nimbus'], text: '*yawn* Almost midnight, and I am still awake. Look at me go. Come stand with us, sunbeam.' },
    { ids: ['tuppi', 'zuzu'], text: 'The star is not lit yet! It needs all of us! You have to count REALLY loud, okay?' },
    { ids: ['oolie', 'marlo'], text: 'Deep breath, everyone. Let us count the last seconds of the year together.' },
    { ids: ['tuppi', 'zuzu'], text: 'HAPPY NEW YEAR! It wrote the year in the SKY! Did you see? Did you SEE?' },
    { ids: ['marlo', 'nimbus'], text: 'One light for the old year, one for the new, and one for all of us right here.' },
    { ids: ['mimsy', 'oolie'], text: 'Happy New Year, sunbeam. Let us keep each other cozy this year, too.' },
  ]);
  const shots: Record<string, ShotDef> = {
    title: titleShot, group: groupShot, sky: skyShot(0.5, 0.52), finale: skyShot(0.62, 0.6, -3),
    count: (s, u) => {
      const c = s.ui.clear, band = s.portrait ? Math.min(0.2, 170 / window.innerHeight) : 0; // tall screens keep a band free over the star for the numerals
      return { az: 0, pitch: s.portrait ? 14 : -7, fov: s.portrait ? 50 : 42, hull: [...s.archHull(), ...s.castHull()], box: { ...c, y0: c.y0 + band }, push: 0.12 * (1 - u), rest: 1 };
    },
  };
  L.forEach((l) => { shots[`who:${l.who}`] = speakerShot(l.who); });
  const stage = new Stage({ cast, speakers: ['tuppi', 'mimsy', 'oolie', 'marlo', ...L.map((l) => l.who)].filter((v, i, a) => a.indexOf(v) === i), lines: L.map((l) => l.text), shots });

  let count: ReturnType<typeof createCount> | null = null;
  let litFrom = 0.12, litTo = 0.12, litAt = 0, litDur = 1, midnight = -1;
  const light = (to: number, dur: number) => { litFrom = lit(); litTo = to; litAt = stage.tt; litDur = dur; };
  const lit = () => litFrom + (litTo - litFrom) * ease01((stage.tt - litAt) / litDur);
  let hand = 5, handAt = -1;

  const line = (i: number, on?: () => void): Beat[] => L[i].who ? [
    call(() => { stage.shot(`who:${L[i].who}`, 1.0, 5); stage.gaze = L[i].who; }), wait(0.75),
    { type: 'say', who: L[i].who, text: L[i].text, on },
  ] : [];
  const tick = (n: number): Beat[] => [
    call(() => { count?.show(n, stage.tt); festival.count(n); stage.pulse(); hand = n; handAt = stage.tt; light(0.34 + (5 - n) * 0.125, 0.35); }),
    wait(1),
  ];
  const launch = (at: number, shot: string, s: (typeof SHOW)[number], rise = 1.1) => stage.after(Math.max(0, at - rise), () => stage.shell(shot, s[1], s[2], s[3], s[4], s[5], s[6], { rise, text: s[1] === 'text' ? '2027' : undefined }));

  const beats: Beat[] = [
    ...entrances(stage, cast),
    call(() => light(0.24, 3)),
    wait(4.3),
    call(() => { stage.shot('group', 1.8, 4); }), wait(1.7),
    ...line(0), ...line(1, () => stage.pulse()), ...line(2),
    call(() => { stage.shot('count', 1.9, 8.5); stage.gaze = 'cam'; setMusicDuck(0.3); light(0.3, 1.5); }), wait(2.1),
    ...tick(5), ...tick(4), ...tick(3),
    // the first rocket leaves on "2", so it opens exactly on the stroke of midnight
    call(() => { for (const s of SHOW) if (!reducedMotion || s[0] < 14) launch(2 + s[0], 'sky', s, s[0] === 0 ? 1.6 : 1.1); stage.after(0.9, () => stage.shot('sky', 1.5, 16)); }),
    ...tick(2), ...tick(1),
    call((c) => {
      midnight = stage.tt; hand = 0; handAt = stage.tt; light(1, 0.12);
      festival.midnight(); festival.fanfare(0.5); setMusicDuck(0);
      stage.pulse(); stage.after(0.5, () => { stage.gaze = 'sky'; });
      for (const s of [-1, 1]) {
        const x = ARCH.x + s * ARCH.half, y = ground(ARCH.x, 42);
        fireworks.jet(new THREE.Vector3(x, y + ARCH.spring + 0.5, ARCH.z - 0.3), 1.7, 3.2, GOLD, CREAM);
        for (const d of [4, 9, 14.8]) fireworks.jet(new THREE.Vector3(ARCH.x + s * 0.98, y + 0.7, 42.5), 1.5, 2.2, s < 0 ? ROSE : VIOLET, CREAM, d);
      }
      festival.shimmer(2.4, 0.4);
      c.fx('confetti', { x: ARCH.x, z: ARCH.z + 0.4 }, 3.2);
    }),
    wait(3), call(() => { stage.gaze = 'cam'; stage.cheer(6); }),
    wait(6.4), call(() => { stage.gaze = 'sky'; }), wait(3.8),
    call((c) => { stage.gaze = 'cam'; stage.cheer(5.6); c.fx('welcome', 'all'); }),
    wait(SHOW_LEN - 13.2),
    ...line(3, () => stage.cheer(1.8)), ...line(4, () => festival.chime(79)), ...line(5, () => festival.clink()),
    call((c) => {
      stage.shot('finale', 2.2, 7); stage.gaze = 'cam'; stage.after(1.2, () => stage.cheer(4)); c.fx('welcome', 'all');
      const end: typeof SHOW = [[2.2, 'chrys', 0.5, 0.45, 1, GOLD, ROSE], [2.9, 'heart', 0.15, 0.5, 0.8, '#ff5f97', '#ffc2d8'], [3.3, 'star', 0.85, 0.5, 0.8, GOLD, CREAM], [4.2, 'willow', 0.5, 0.35, 0.95, GOLD, '#ff9a5c']];
      for (const s of end) launch(s[0], 'finale', s);
    }),
    wait(6),
  ];

  const ok = playCutscene({
    id: NEW_YEAR_ID, preview, beats,
    title: { name: 'Twinkle New Year', sub: 'Sugarlily Square, almost midnight' },
    player: { x: stage.portrait ? ARCH.x : ARCH.x + 4.6, z: stage.portrait ? 49.4 : 38.7, facing: 'down' },
    hour: 23.6,
    timing: { lead: 0.5, titleFrom: 0.6, titleTo: 4.3, endHold: 0.6 },
    setup(c) {
      stage.setup(c);
      placeForEntrance(stage, cast);
      setSkyDeep(0.9);
      count = createCount(stage, 'count');
      archShow.lit = 0.12; archShow.confetti = 0; archShow.clock = 0; archShow.toMidnight = 6;
      stage.shot('title', 0, 5);
    },
    stage(_c, f) {
      const tt = stage.tt, since = midnight < 0 ? -1 : tt - midnight;
      archShow.clock = tt; archShow.lit = lit();
      archShow.toMidnight = handAt < 0 ? 6 - Math.min(1, tt / 24) : hand + 1 - ease01((tt - handAt) / 0.22); // the minute hand jumps a notch per count
      if (hand === 0 && handAt >= 0) archShow.toMidnight = Math.max(0, 1 - ease01((tt - handAt) / 0.16));
      archShow.blaze = since < 0 ? 0 : Math.min(1, since / 0.15) * (0.4 + 0.6 * Math.exp(-Math.max(0, since - 5) * 0.35));
      archShow.ring = since < 0 ? 0 : Math.exp(-since * 0.28);
      archShow.confetti = since < 0 ? 0 : Math.min(1, since / 2.5);
      stage.stage(f.dt); count?.update(tt);
    },
    shoot: (_c, camera, focus) => stage.shoot(camera, focus),
    onFinish({ skipped, completed }) {
      finish();
      if (preview) return;
      // Watching to the end and skipping both count as attending; the keepsake is paid once, only while the event is on.
      const attended = completed || skipped;
      if (!attended || !isEventActive(NEWYEAR)) return;
      eventAttended('newyear:night');
      if (!hasClaimed(NEWYEAR, NEWYEAR_COUNTER)) {
        bumpEvent(NEWYEAR, NEWYEAR_COUNTER, 1);
        toast('Happy New Year! 🎆 Check your wardrobe for a little midnight star.');
        sfx.quest();
      }
    },
    onDone,
  });
  function finish() { playing = false; stage.restore(); count?.destroy(); count = null; }
  if (!ok) finish();
}

/** The first sun of the year: a soft toy sun with a halo, hung far behind the island. */
function createSun() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d')!, gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,236,190,1)'); gr.addColorStop(0.3, 'rgba(255,206,130,.62)'); gr.addColorStop(0.62, 'rgba(255,160,130,.2)'); gr.addColorStop(1, 'rgba(255,150,150,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd98c').multiplyScalar(1.12), fog: false }));
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false })); halo.position.z = -0.4;
  const group = new THREE.Group(); group.add(halo, disc);
  return { group, halo, dispose() { group.removeFromParent(); for (const m of [disc, halo]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } tex.dispose(); } };
}

/** Jan 1: wish lanterns and the first sunrise. */
export function startNewYearDawn(onDone?: () => void, preview = false) {
  if (playing || isRunnerPlaying()) return;
  playing = true;
  const cast = presentNpcs().map((n) => n.def.id);
  const L = speakers(cast, [
    { ids: ['nimbus', 'oolie'], text: 'Good morning, first morning. Hold your lantern close and tell it one small wish.' },
    { ids: ['tuppi', 'zuzu'], text: 'Mine is a secret! It has sprinkles in it! Okay, that is the only hint!' },
    { ids: ['mimsy', 'marlo'], text: 'Oh... look at that. A brand new sun. And I was awake for it. Happy New Year, sunbeam.' },
  ]);
  const shots: Record<string, ShotDef> = {
    title: titleShot, group: groupShot, lanterns: skyShot(0.52, 0.56, 2),
    // wide: low and level, so the sun climbs inside the arch; tall: from above, so it crowns the star
    sunrise: (s, u) => ({ ...skyShot(0.94, 0.6, 0)(s, u), pitch: s.portrait ? 11 : -1.5, fov: s.portrait ? 54 : 34, push: 0.1 * (1 - u) }),
  };
  L.forEach((l) => { shots[`who:${l.who}`] = speakerShot(l.who); });
  const stage = new Stage({ cast, speakers: ['nimbus', 'tuppi', 'mimsy', ...L.map((l) => l.who)].filter((v, i, a) => a.indexOf(v) === i), lines: L.map((l) => l.text), shots });
  const sun = createSun();
  let sunAt = -1;
  const line = (i: number, on?: () => void): Beat[] => L[i].who ? [
    call(() => { stage.shot(`who:${L[i].who}`, 1.0, 5); stage.gaze = L[i].who; }), wait(0.75),
    { type: 'say', who: L[i].who, text: L[i].text, on },
  ] : [];
  const COLORS = ['#ff9f7a', '#ff8fb6', '#ffc46b', '#c79bff', '#8fd8c4'];
  /** Everybody lets one go, one after another from the middle outwards. */
  const release = (gap: number, size = 1) => {
    const ids = stage.ids.sort((a, b) => Math.abs(stage.spots.get(a)!.x - ARCH.x) - Math.abs(stage.spots.get(b)!.x - ARCH.x));
    ids.forEach((id, i) => { const s = stage.spots.get(id)!; skyLanterns.release(s.x, ground(s.x, s.z) + 1.85, s.z + 0.1, { color: COLORS[i % 5], delay: i * gap, speed: 0.95 + (i % 3) * 0.1, size, life: 24 }); });
    festival.lantern();
  };

  const beats: Beat[] = [
    ...entrances(stage, cast),
    wait(4.2),
    call(() => stage.shot('group', 1.8, 4)), wait(1.7),
    ...line(0), ...line(1, () => stage.pulse()),
    call(() => { stage.shot('lanterns', 1.8, 9); stage.gaze = 'cam'; setMusicDuck(0.45); }), wait(1.5),
    call(() => { stage.armsUp = 1; release(0.16); }), wait(2.4),
    call(() => { stage.armsUp = 0; }), wait(2.6),
    call(() => { // a second flight from the far side of town keeps the sky full
      for (let i = 0; i < 12; i++) skyLanterns.release(ARCH.x + (i - 5.5) * 1.5, 2.2 + (i % 4) * 0.7, 34 - (i % 3) * 1.5, { color: COLORS[i % 5], delay: i * 0.13, speed: 0.7 + (i % 4) * 0.08, size: 1.1 });
    }), wait(2),
    call(() => { stage.shot('sunrise', 2.6, 10); sunAt = stage.tt + 1; festival.sunrise(1); }), wait(3.2),
    call(() => { stage.gaze = 'sky'; }), wait(5),
    call((c) => { stage.gaze = 'cam'; stage.cheer(2.6); festival.chime(84); c.fx('welcome', 'all'); }), wait(3),
    ...line(2),
    call((c) => { stage.shot('sunrise', 2, 6); stage.gaze = 'cam'; stage.after(1, () => stage.cheer(2.2)); c.fx('welcome', 'all'); release(0.1, 0.9); }), wait(4.6),
  ];

  const ok = playCutscene({
    id: DAWN_ID, preview, beats,
    title: { name: 'First Sunrise', sub: 'New Year\'s Day in Sugarlily Square' },
    player: { x: stage.portrait ? ARCH.x : ARCH.x + 4.6, z: stage.portrait ? 49.4 : 38.7, facing: 'down' },
    hour: hourRamp(5.5, 7.3, 12, 24),
    timing: { lead: 0.5, titleFrom: 0.6, titleTo: 4.3, endHold: 0.6 },
    setup(c) {
      stage.setup(c);
      placeForEntrance(stage, cast);
      archShow.lit = 1; archShow.confetti = 0.12; archShow.clock = 0; archShow.toMidnight = 330;
      getWorld().scene.add(sun.group);
      stage.shot('title', 0, 5);
    },
    stage(_c, f) {
      const tt = stage.tt;
      archShow.clock = tt; archShow.lit = 1; archShow.toMidnight = 330 - tt * 2.2;
      stage.stage(f.dt);
      // where the sun belongs on screen in the sunrise shot: through the arch, or in the sky over its star
      const pose = stage.pose('sunrise'), k = sunAt < 0 ? 0 : ease01((tt - sunAt) / 7), c = stage.ui.clear;
      const mid = project(pose, stage.aspect, new THREE.Vector3(ARCH.x, 2.75, ARCH.z)), tip = project(pose, stage.aspect, new THREE.Vector3(ARCH.x, ARCH.tip, ARCH.z)).v;
      const goal = stage.portrait ? (c.y0 + tip) / 2 + 0.02 : mid.v, low = stage.portrait ? tip + 0.12 : goal + 0.24;
      const span = pointAt(pose, stage.aspect, mid.u, low + (goal - low) * k, -70, sun.group.position);
      const tan = project(pose, stage.aspect, new THREE.Vector3(ARCH.x, 3, ARCH.z)).v - project(pose, stage.aspect, new THREE.Vector3(ARCH.x, 4, ARCH.z)).v; // one unit at the arch, in screen heights
      sun.group.scale.setScalar(span * Math.min(stage.portrait ? (tip - c.y0) * 0.3 : 9, tan * (stage.portrait ? 1.1 : 1.32)));
      sun.group.visible = sunAt >= 0 && tt > sunAt;
      (sun.halo.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.55 * k;
      setSkyDeep(0.9 - 0.5 * k, 'dawn'); // violet and rose before the sun, softer once it is up
    },
    shoot: (_c, camera, focus) => { stage.shoot(camera, focus); sun.group.quaternion.copy(camera.quaternion); },
    onFinish({ skipped, completed }) {
      finish();
      if (preview || !(completed || skipped) || !isEventActive(NEWYEAR)) return;
      eventAttended('newyear:dawn');
      if (!eventCounter(NEWYEAR, 'dawn')) { bumpEvent(NEWYEAR, 'dawn', 1); sfx.quest(); }
    },
    onDone,
  });
  function finish() { playing = false; stage.restore(); sun.dispose(); }
  if (!ok) finish();
}
