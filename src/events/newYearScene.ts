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
import { hourRamp, isRunnerPlaying, playCutscene, type Beat, type RunnerCtx } from '../cutscene/runner';
import { pointAt, project } from '../cutscene/framing';
import { bumpEvent, eventById, eventCounter, eventPhase, hasClaimed, isEventActive, isPeakDay } from '../events';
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
import { cancelLookUp, isLookingUp } from './newYearLook';
import { ground } from './festivalKit';

export const NEW_YEAR_ID = 'new-year', DAWN_ID = 'new-year-dawn';
let playing = false;
export const newYearPlaying = () => playing;

/** Real plays wait for the evening; the scene itself always renders the midnight sky. */
export const EVENING = 17.5;
const readyNow = () => !playing && !isPanelOpen() && !sceneActive() && !isRunnerPlaying() && !isLookingUp();

/**
 * Called from startGame. Quietly polls until the countdown has been watched or the event is over: once a minute while its
 * evening is still to come (a session can begin days before), every few seconds once it is. If the evening came while
 * something else had the screen, it stays due past midnight, for as long as the event is on. One timer at a time.
 */
let boot = 0;
export function maybeStartNewYear(blocked: () => boolean) {
  if (boot || cutsceneParam) return;
  const def = eventById(NEWYEAR);
  let due = false;
  const again = (ms: number) => { boot = window.setTimeout(go, ms); };
  const go = () => {
    boot = 0;
    if (!def || hasSeenCutscene(NEW_YEAR_ID) || eventPhase(def) === 'ended') return;
    const hour = getClock().hour;
    if (isPeakDay(NEWYEAR) && hour >= EVENING) due = true;
    if (!due) { again(isPeakDay(NEWYEAR) && hour > EVENING - 0.1 ? 5000 : 60000); return; }
    if (blocked() || !readyNow()) { again(5000); return; }
    startNewYear();
    again(60000); // stops by itself once the scene is marked seen
  };
  again(2400);
}

type Line = { ids: string[]; text: string };
/** Lines paired with whoever of the friends living here can say them; anyone present is the last resort. */
function speakers(cast: string[], lines: Line[]) {
  return lines.map((l) => ({ who: [...l.ids, ...cast].find((id) => cast.includes(id)) ?? '', text: l.text }));
}
/** The show's own palette: deeper than the square's lights, because sparks glow paler than their colour. */
const F = { gold: '#ffb01f', amber: '#ff7a2e', rose: '#ff3d86', blush: '#ff9cc4', violet: '#8f5cff', sky: '#2fa4ff', mint: '#1fe0a0', cream: '#ffeec2' };
/**
 * The show: [seconds after midnight that it opens, kind, x, y, size, colour, second colour]. x, y, size are shares of the
 * free sky. Volleys, each with a shape of its own; the year gets an empty sky; then willows, a barrage and three giants.
 */
type Cue = [number, ShellKind, number, number, number, string, string];
const SHOW: Cue[] = [
  // midnight: one on the stroke, then its two wings
  [0, 'chrys', 0.5, 0.45, 1.08, F.gold, F.rose], [0.22, 'peony', 0.17, 0.5, 0.9, F.rose, F.gold], [0.3, 'peony', 0.83, 0.5, 0.9, F.sky, F.violet],
  [0.85, 'palm', 0.33, 0.3, 0.8, F.gold, F.amber], [0.95, 'palm', 0.67, 0.3, 0.8, F.gold, F.amber],
  [1.75, 'ring', 0.14, 0.4, 0.85, F.rose, F.cream], [1.9, 'ring', 0.86, 0.4, 0.85, F.sky, F.cream], [2.05, 'chrys', 0.5, 0.45, 0.95, F.violet, F.sky],
  [3.7, 'star', 0.24, 0.5, 0.92, F.gold, F.cream], [4.1, 'heart', 0.76, 0.5, 0.92, F.rose, F.blush],
  [5.6, 'crackle', 0.5, 0.4, 1.05, F.mint, F.gold], [5.75, 'peony', 0.12, 0.6, 0.7, F.sky, F.violet], [5.9, 'peony', 0.88, 0.6, 0.7, F.rose, F.amber],
  [6.5, 'cross', 0.27, 0.35, 0.85, F.sky, F.rose], [6.7, 'cross', 0.73, 0.35, 0.85, F.rose, F.mint], [7.0, 'chrys', 0.5, 0.5, 0.9, F.gold, F.violet],
  [9.4, 'text', 0.5, 0.45, 1, F.gold, F.rose],
  // honey willows, wall to wall
  [13.3, 'willow', 0.2, 0.3, 1, F.gold, F.amber], [13.45, 'willow', 0.8, 0.3, 1, F.gold, F.amber], [13.8, 'willow', 0.5, 0.2, 1.05, F.gold, F.amber],
  // the barrage
  [15.3, 'peony', 0.1, 0.55, 0.8, F.rose, F.gold], [15.45, 'peony', 0.9, 0.55, 0.8, F.violet, F.rose], [15.6, 'crackle', 0.32, 0.3, 0.85, F.mint, F.gold], [15.75, 'crackle', 0.68, 0.3, 0.85, F.sky, F.gold],
  [15.95, 'chrys', 0.5, 0.5, 0.95, F.rose, F.gold], [16.1, 'ring', 0.18, 0.3, 0.85, F.gold, F.rose], [16.25, 'ring', 0.82, 0.3, 0.85, F.gold, F.violet], [16.45, 'palm', 0.38, 0.55, 0.85, F.amber, F.gold],
  [16.6, 'palm', 0.62, 0.55, 0.85, F.amber, F.gold], [16.8, 'peony', 0.08, 0.35, 0.8, F.sky, F.mint], [16.95, 'peony', 0.92, 0.35, 0.8, F.mint, F.sky], [17.1, 'crackle', 0.5, 0.25, 0.9, F.rose, F.gold],
  // and the three giants
  [17.7, 'chrys', 0.2, 0.42, 1.1, F.violet, F.rose], [17.8, 'chrys', 0.8, 0.42, 1.1, F.rose, F.violet], [18.05, 'willow', 0.5, 0.35, 1.15, F.gold, F.amber],
];
const SHOW_LEN = 21;

/** Confetti from the star, over everybody's heads: a burst at each friend would cover the faces in the front row. */
const overArch = (c: RunnerCtx) => c.fx('confetti', { x: ARCH.x, z: ARCH.z + 0.4 }, 3.4);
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
  cancelLookUp();
  const entitled = !preview && isEventActive(NEWYEAR); // decided now: the night may end while it plays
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
    title: titleShot, group: groupShot, sky: skyShot(0.45, 0.5), finale: skyShot(0.62, 0.6, -3),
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
    call(() => { stage.speak(L[i].who); stage.gaze = L[i].who; }), wait(0.6),
    { type: 'say', who: L[i].who, text: L[i].text, on },
  ] : [];
  const tick = (n: number): Beat[] => [
    call(() => { count?.show(n, stage.tt); festival.count(n); stage.pulse(); hand = n; handAt = stage.tt; light(0.34 + (5 - n) * 0.125, 0.35); }),
    wait(1),
  ];
  const launch = (at: number, shot: string, s: Cue, rise = 1.1, quiet = false) => stage.after(Math.max(0, at - rise), () => stage.shell(shot, s[1], s[2], s[3], s[4], s[5], s[6], { rise, quiet, text: s[1] === 'text' ? '2027' : undefined }));

  const beats: Beat[] = [
    ...entrances(stage, cast),
    call(() => light(0.24, 3)),
    wait(4.3),
    call(() => { stage.shot('group', 1.8, 4); }), wait(1.7),
    ...line(0), ...line(1, () => stage.pulse()), ...line(2),
    call(() => { stage.shot('count', 1.9, 8.5); stage.gaze = 'cam'; setMusicDuck(0.3); light(0.3, 1.5); }), wait(2.1),
    ...tick(5), ...tick(4), ...tick(3),
    // the first rocket leaves on "2", so it opens exactly on the stroke of midnight
    call(() => { SHOW.forEach((s, i) => { if (!reducedMotion || s[0] < 14) launch(2 + s[0], 'sky', s, s[0] < 0.5 ? 1.6 : 1.1, i % 2 === 1 && s[0] - SHOW[i - 1][0] < 0.18); }); stage.after(0.9, () => stage.shot('sky', 1.5, 16)); }),
    ...tick(2), ...tick(1),
    call((c) => {
      midnight = stage.tt; hand = 0; handAt = stage.tt; light(1, 0.12);
      festival.midnight(); festival.fanfare(0.5); setMusicDuck(0);
      stage.pulse(); stage.after(0.5, () => { stage.gaze = 'sky'; });
      for (const s of [-1, 1]) {
        const x = ARCH.x + s * ARCH.half, y = ground(ARCH.x, 42);
        fireworks.jet(new THREE.Vector3(x, y + ARCH.spring + 0.5, ARCH.z - 0.3), 1.7, 3.2, GOLD, F.cream);
        // stage flames along the plaza: once on the stroke, again under the barrage
        for (const [dx, h] of [[4.5, 2.6], [6.6, 3.4]]) for (const d of [0.1, 15.2]) fireworks.jet(new THREE.Vector3(ARCH.x + s * dx, y + 0.1, 39.6), h, d < 1 ? 1.6 : 3, s < 0 ? F.rose : F.violet, F.gold, d);
        for (const d of [4, 9, 14.8]) fireworks.jet(new THREE.Vector3(ARCH.x + s * 0.98, y + 0.7, 42.5), 1.5, 2.2, s < 0 ? ROSE : VIOLET, F.cream, d);
      }
      festival.shimmer(2.4, 0.4);
      c.fx('confetti', { x: ARCH.x, z: ARCH.z + 0.4 }, 3.2);
    }),
    wait(3), call(() => { stage.gaze = 'cam'; stage.cheer(6); }),
    wait(6.4), call(() => { stage.gaze = 'sky'; }), wait(3.8),
    call((c) => { stage.gaze = 'cam'; stage.cheer(5.6); overArch(c); }),
    wait(SHOW_LEN - 13.2),
    ...line(3, () => stage.cheer(1.8)), ...line(4, () => festival.chime(79)), ...line(5, () => festival.clink()),
    call((c) => {
      stage.shot('finale', 2.2, 7); stage.gaze = 'cam'; stage.after(1.2, () => stage.cheer(4)); overArch(c);
      const end: Cue[] = [[2.2, 'chrys', 0.5, 0.45, 1.05, F.gold, F.rose], [2.5, 'peony', 0.3, 0.3, 0.8, F.violet, F.rose], [2.65, 'peony', 0.7, 0.3, 0.8, F.sky, F.mint], [3.2, 'heart', 0.14, 0.5, 0.9, F.rose, F.blush], [3.45, 'star', 0.86, 0.5, 0.9, F.gold, F.cream], [4.3, 'willow', 0.5, 0.3, 1.05, F.gold, F.amber], [4.5, 'palm', 0.2, 0.4, 0.85, F.amber, F.gold], [4.65, 'palm', 0.8, 0.4, 0.85, F.amber, F.gold]];
      for (const s of end) launch(s[0], 'finale', s);
    }),
    wait(6),
  ];

  const ok = playCutscene({
    id: NEW_YEAR_ID, preview, beats,
    title: { name: 'Twinkle New Year', sub: 'Sugarlily Square, almost midnight' },
    player: { x: stage.portrait ? ARCH.x : ARCH.x + 4.6, z: stage.portrait ? 50.8 : 38.7, facing: 'down' },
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
      // Watching to the end and skipping both count as attending; the keepsake is paid once, if the event was on when it began.
      if (!entitled || !(completed || skipped)) return;
      eventAttended('newyear:night');
      if (!hasClaimed(NEWYEAR, NEWYEAR_COUNTER)) {
        bumpEvent(NEWYEAR, NEWYEAR_COUNTER, 1, true);
        toast('Happy New Year! 🎆 Check your wardrobe for a little midnight star.');
        sfx.quest();
      }
    },
    onDone,
  });
  function finish() { playing = false; stage.restore(); count?.destroy(); count = null; }
  if (!ok) finish();
}

/** The first sun of the year: a bright toy sun with an amber glow and slow storybook rays, hung far behind the island. */
function createSun() {
  const draw = (paint: (g: CanvasRenderingContext2D) => void) => { const cv = document.createElement('canvas'); cv.width = cv.height = 256; paint(cv.getContext('2d')!); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; };
  const radial = (g: CanvasRenderingContext2D, stops: [number, string][]) => { const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128); for (const [k, c] of stops) gr.addColorStop(k, c); return gr; };
  const glowTex = draw((g) => { g.fillStyle = radial(g, [[0, 'rgba(255,226,140,1)'], [0.23, 'rgba(255,206,104,.95)'], [0.36, 'rgba(255,164,84,.62)'], [0.62, 'rgba(255,126,104,.22)'], [1, 'rgba(255,120,120,0)']]); g.fillRect(0, 0, 256, 256); });
  const rayTex = draw((g) => {
    g.fillStyle = radial(g, [[0, 'rgba(255,240,190,.75)'], [0.3, 'rgba(255,226,150,.5)'], [1, 'rgba(255,200,130,0)']]);
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, w = i % 2 ? 0.045 : 0.1; g.beginPath(); g.moveTo(128, 128); g.arc(128, 128, 128, a - w, a + w); g.closePath(); g.fill(); }
  });
  const plane = (size: number, map: THREE.Texture, z: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false })); m.position.z = z; return m; };
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 56), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff0b0').multiplyScalar(1.5), fog: false }));
  const halo = plane(8.4, glowTex, -0.6), rays = plane(8, rayTex, -0.3);
  const group = new THREE.Group(); group.add(halo, rays, disc);
  return { group, halo, rays, dispose() { group.removeFromParent(); for (const m of [disc, halo, rays]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } glowTex.dispose(); rayTex.dispose(); } };
}

/** Jan 1: wish lanterns and the first sunrise. */
export function startNewYearDawn(onDone?: () => void, preview = false) {
  if (playing || isRunnerPlaying()) return;
  playing = true;
  cancelLookUp();
  const entitled = !preview && isEventActive(NEWYEAR); // decided now: the day may end while it plays
  const cast = presentNpcs().map((n) => n.def.id);
  const L = speakers(cast, [
    { ids: ['nimbus', 'oolie'], text: 'Good morning, first morning. Hold your lantern close and tell it one small wish.' },
    { ids: ['tuppi', 'zuzu'], text: 'Mine is a secret! It has sprinkles in it! Okay, that is the only hint!' },
    { ids: ['mimsy', 'marlo'], text: 'Oh... look at that. A brand new sun. And I was awake for it. Happy New Year, sunbeam.' },
  ]);
  const shots: Record<string, ShotDef> = {
    title: titleShot, group: groupShot, lanterns: skyShot(0.52, 0.56, 2),
    // room over the star for the whole sun: it comes up behind the arch and ends as its crown
    sunrise: (s, u) => ({ ...skyShot(0.62, 0.6, 0)(s, u), pitch: s.portrait ? 11 : 1, fov: s.portrait ? 54 : 36, push: 0.1 * (1 - u) }),
  };
  L.forEach((l) => { shots[`who:${l.who}`] = speakerShot(l.who); });
  const stage = new Stage({ cast, speakers: ['nimbus', 'tuppi', 'mimsy', ...L.map((l) => l.who)].filter((v, i, a) => a.indexOf(v) === i), lines: L.map((l) => l.text), shots });
  const sun = createSun();
  let sunAt = -1;
  const line = (i: number, on?: () => void): Beat[] => L[i].who ? [
    call(() => { stage.speak(L[i].who); stage.gaze = L[i].who; }), wait(0.6),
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
    call((c) => { stage.gaze = 'cam'; stage.cheer(2.6); festival.chime(84); overArch(c); }), wait(3),
    ...line(2),
    call((c) => { stage.shot('sunrise', 2, 6); stage.gaze = 'cam'; stage.after(1, () => stage.cheer(2.2)); overArch(c); release(0.1, 0.9); }), wait(4.6),
  ];

  const ok = playCutscene({
    id: DAWN_ID, preview, beats,
    title: { name: 'First Sunrise', sub: 'New Year\'s Day in Sugarlily Square' },
    player: { x: stage.portrait ? ARCH.x : ARCH.x + 4.6, z: stage.portrait ? 50.8 : 38.7, facing: 'down' },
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
      // where the sun belongs on screen in the sunrise shot: from behind the arch up into the open sky over its star
      const pose = stage.pose('sunrise'), k = sunAt < 0 ? 0 : ease01((tt - sunAt) / 6.5), c = stage.ui.clear;
      const top = project(pose, stage.aspect, new THREE.Vector3(ARCH.x, ARCH.tip, ARCH.z)), sky = top.v - c.y0;
      const r = Math.min(sky * 0.36, 0.42 * stage.aspect * 0.5), goal = c.y0 + sky * 0.5, low = top.v + r * 1.6; // in screen heights
      const span = pointAt(pose, stage.aspect, top.u, low + (goal - low) * k, -70, sun.group.position);
      sun.group.scale.setScalar(span * r);
      sun.group.visible = sunAt >= 0 && tt > sunAt;
      (sun.halo.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.45 * k;
      (sun.rays.material as THREE.MeshBasicMaterial).opacity = 0.6 * k; sun.rays.rotation.z = reducedMotion ? 0 : tt * 0.05;
      setSkyDeep(0.92, 'dawn', 'sunup', k, 0.35 + 0.65 * k); // indigo and rose before the sun, blue over gold once it is up
    },
    shoot: (_c, camera, focus) => { stage.shoot(camera, focus); sun.group.quaternion.copy(camera.quaternion); },
    onFinish({ skipped, completed }) {
      finish();
      if (!entitled || !(completed || skipped)) return;
      eventAttended('newyear:dawn');
      if (!eventCounter(NEWYEAR, 'dawn')) { bumpEvent(NEWYEAR, 'dawn', 1, true); sfx.quest(); }
    },
    onDone,
  });
  function finish() { playing = false; stage.restore(); sun.dispose(); }
  if (!ok) finish();
}
