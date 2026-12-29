// Things to do in the midnight square on both days (Dec 31 and Jan 1): let wish lanterns go, send up fireworks, pour
// sparkle cider for toasts, draw a daily fortune, and visit the arch to play the countdown or the first sunrise. Lanterns
// and rockets borrow the camera for a few seconds to look up (the normal view never sees the sky), then hand it back.
import * as THREE from 'three';
import { startAct } from '../actions';
import { itemIcon } from '../art/icons';
import { festival } from '../audio';
import { bus, toast } from '../bus';
import { applyPose, blendPose, newPose, personHull, pointAt, solve, type Pose } from '../cutscene/framing';
import { CURRENCY, ITEMS } from '../data';
import { bumpEvent, chapterOpen, eventCounter, eventFlag, grantEventItem, hasClaimed, isEventActive, isPeakDay, setEventFlag, type EventSpot } from '../events';
import { addItem, count, earn, spend } from '../inventory';
import { player } from '../player';
import { twinkleAt } from '../render/celebrate';
import { fireworks, textAspect, type ShellKind } from '../render/fireworks';
import { setSkyDeep } from '../render/lighting';
import { skyLanterns } from '../render/skyLanterns';
import { getWorld, sceneActive } from '../render/stage';
import { state } from '../state';
import { getClock } from '../time';
import { btn, h, openPanel } from '../ui/dom';
import { TS } from '../world';
import { dayStamp, doneToday, firstTodayFor, ground } from './festivalKit';
import { GOLD, ROSE, VIOLET } from './newYearArch';
import { EVENING, startNewYear, startNewYearDawn } from './newYearScene';
import { NEWYEAR, NEWYEAR_COUNTER } from './newyearIds';

const CREAM = '#fff0c8';
const smooth = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

// ---------- looking up ----------
let looking = false;
/** Ease the camera down behind the player and up at the sky for `sec`, then back. Walking off ends it early. */
function lookUp(sec: number, dark: number): Pose {
  const world = getWorld(), px = player.x / TS, pz = player.y / TS, y = ground(px, pz);
  const tall = window.innerHeight > window.innerWidth;
  const up = solve({ az: 0, pitch: -6, fov: tall ? 58 : 48, hull: personHull(px, pz, y, 1.9), box: tall ? { x0: 0.3, x1: 0.7, y0: 0.6, y1: 0.8 } : { x0: 0.3, x1: 0.7, y0: 0.6, y1: 0.92 } }, window.innerWidth / window.innerHeight, newPose());
  if (looking) return up;
  looking = true; document.body.classList.add('ny-look');
  const cam = world.camera, home = newPose(), now = newPose(), fov0 = cam.fov;
  home.pos.copy(cam.position); home.quat.copy(cam.quaternion); home.fov = fov0;
  let t = 0, back = -1;
  // only the strip between the lens and her: nothing stands in the way of the view
  world.clearSight([{ x0: px - 1.8, z0: pz + 0.9, x1: px + 1.8, z1: Math.max(pz + 6, up.pos.z + 2) }]);
  world.setDirector({
    shoot(camera, _focus, f) {
      t += f.dt;
      if (back < 0 && (t > sec || (t > 0.6 && f.player.moving))) back = t;
      const k = back < 0 ? smooth(t / 1.0) : 1 - smooth((t - back) / 0.9);
      setSkyDeep(dark * k);
      applyPose(camera, blendPose(home, up, k, now));
      if (back >= 0 && t - back >= 0.9) {
        looking = false; document.body.classList.remove('ny-look'); setSkyDeep(0);
        world.clearSight(null); world.setDirector(null); // also drops the lens shift
        camera.fov = fov0; camera.updateProjectionMatrix();
      }
    },
  });
  return up;
}
const darkSky = () => (getClock().hour > 18.5 || getClock().hour < 6 ? 0.7 : 0.92); // by day the sky dims for a moment, just for the show
const busy = () => looking || sceneActive();
const hero = () => ({ x: player.x / TS, z: player.y / TS });

// ---------- wish lanterns ----------
const WISHES: { id: string; name: string; hint: string; color: string; said: string }[] = [
  { id: 'cozy', name: 'A cozy wish', hint: 'Warm socks, warm soup, warm friends.', color: '#ff9f7a', said: 'Your cozy wish drifts up over the rooftops. It already feels a bit warmer.' },
  { id: 'brave', name: 'A brave wish', hint: 'For one thing you have been putting off.', color: '#c79bff', said: 'Your brave wish goes straight up without wobbling once.' },
  { id: 'sweet', name: 'A sweet wish', hint: 'For somebody else, kept secret.', color: '#ff8fb6', said: 'Your sweet wish floats off to find its person.' },
  { id: 'bright', name: 'A bright wish', hint: 'For the whole new year.', color: '#ffc46b', said: 'Your bright wish joins the stars. You can still see it if you squint.' },
];
export function openWishLanterns() {
  if (busy()) return;
  openPanel('Wish Lanterns 🏮', (body, api) => {
    body.append(h('div', 'muted', `Pick a wish, whisper it into the paper and let go. Lanterns released: ${eventCounter(NEWYEAR, 'wishes')}`));
    for (const w of WISHES) {
      const dot = h('span', 'ny-dot'); dot.style.background = w.color;
      body.append(h('div', 'card row-card', dot, h('div', 'grow', h('b', '', w.name), h('div', 'muted', w.hint)), btn('Let it go', () => { api.close(); releaseWish(w); })));
    }
  });
}
function releaseWish(w: (typeof WISHES)[number]) {
  const { x, z } = hero(), y = ground(x, z);
  startAct('cheer', 1.6);
  lookUp(5.2, darkSky());
  skyLanterns.release(x, y + 1.75, z + 0.05, { color: w.color, delay: 0.7, speed: 0.95, size: 1.15, life: 16 });
  // a few more from around town keep it company
  for (let i = 0; i < 6; i++) skyLanterns.release(x + (i - 2.5) * 2.1, y + 2.4 + (i % 3) * 0.9, z - 7 - (i % 2) * 2, { delay: 0.9 + i * 0.25, speed: 0.6 + (i % 3) * 0.08, size: 0.95, life: 15 });
  festival.lantern();
  toast(w.said);
  bumpEvent(NEWYEAR, 'wishes', 1);
}

// ---------- fireworks ----------
const SHELLS: { kind: ShellKind; icon: string; name: string; hint: string; a: string; b: string }[] = [
  { kind: 'chrys', icon: '🌼', name: 'Golden Chrysanthemum', hint: 'Big, round and very pleased with itself.', a: GOLD, b: ROSE },
  { kind: 'heart', icon: '💗', name: 'Sweetheart', hint: 'A heart, inside a heart.', a: '#ff5f97', b: '#ffc2d8' },
  { kind: 'star', icon: '⭐', name: 'Wishing Star', hint: 'Five points and a glittery middle.', a: GOLD, b: CREAM },
  { kind: 'ring', icon: '🪐', name: 'Ribbon Ring', hint: 'One tidy loop of violet light.', a: VIOLET, b: CREAM },
  { kind: 'willow', icon: '🌿', name: 'Honey Willow', hint: 'Long golden trails that take their time.', a: GOLD, b: '#ff9a5c' },
  { kind: 'crackle', icon: '🍬', name: 'Popping Candy', hint: 'Mint outside, crackle inside.', a: '#6fe3c0', b: CREAM },
];
export function openLauncher() {
  if (busy()) return;
  openPanel('Sky Launcher 🎆', (body, api) => {
    const sent = eventCounter(NEWYEAR, 'shells');
    body.append(h('div', 'muted', `Marlo checked every fuse twice. Pick a rocket and look up! Rockets sent up: ${sent}`));
    for (const s of SHELLS) body.append(h('div', 'card row-card', h('span', 'ny-ico', s.icon), h('div', 'grow', h('b', '', s.name), h('div', 'muted', s.hint)), btn('Launch', () => { api.close(); launchShells([s]); })));
    const open = sent >= 3;
    body.append(h('div', 'card row-card', h('span', 'ny-ico', '🎇'), h('div', 'grow', h('b', '', 'The Big Finish'), h('div', 'muted', open ? 'Five rockets and the new year, written in light.' : 'Send up three rockets first.')), btn('Launch', () => { api.close(); launchShells(SHELLS, true); }, '', !open)));
  });
}
function launchShells(list: typeof SHELLS, big = false) {
  const { x, z } = hero(), y = ground(x, z), aspect = window.innerWidth / window.innerHeight;
  const up = lookUp(big ? 8.6 : 5, darkSky());
  startAct('cheer', big ? 4 : 2);
  fireworks.poolAt(x, y + 0.06, z);
  const at = new THREE.Vector3(), Z = z - 9;
  const send = (kind: ShellKind, u: number, v: number, r: number, a: string, b: string, delay: number, text?: string) => {
    const wide = text ? textAspect(text) : 1, rad = Math.min(r, (0.46 * aspect) / 1); // in screen heights, never wider than the screen
    const cu = Math.max(rad / aspect + 0.02, Math.min(1 - rad / aspect - 0.02, u)), cv = Math.max(rad / wide + 0.03, v);
    const span = pointAt(up, aspect, cu, cv, Z, at);
    fireworks.launch({ kind, at: at.clone(), size: rad * span, color: a, color2: b, from: new THREE.Vector3(x + (at.x - x) * 0.4, y + 0.8, Z + 3), rise: 1.1, delay, text });
    festival.whoosh(1.1, 0.8, delay); festival.boom(0.6 + r * 2, delay + 1.1, kind === 'crackle' || kind === 'willow');
  };
  if (!big) { const s = list[0]; send(s.kind, 0.5, 0.29, 0.25, s.a, s.b, 0.8); }
  else {
    [[0.2, 0.3], [0.8, 0.3], [0.36, 0.26], [0.66, 0.3], [0.5, 0.28]].forEach(([u, v], i) => { const s = list[(i * 2 + 1) % list.length]; send(s.kind, u, v, 0.2, s.a, s.b, 0.7 + i * 0.45); });
    send('text', 0.5, 0.28, 0.36, GOLD, '#ff86b4', 4.3, '2027');
  }
  bumpEvent(NEWYEAR, 'shells', big ? 2 : 1);
}

// ---------- cider and fortunes ----------
const FORTUNES = [
  'Something small will turn out to be the best part of the day.',
  'A friend is about to tell you a very long story. Stay for the end.',
  'You will find the other sock.',
  'This year, the good chair is yours.',
  'Say yes to the second cookie.',
  'A door you walk past every day is about to be interesting.',
  'Someone thinks of you every time the kettle hums.',
  'Rest counts. Rest counts double in January.',
];
export function openCiderStall() {
  if (busy()) return;
  const id = 'sparkle_cider';
  openPanel('Sparkle Cider & Charms 🥂', (body, api) => {
    const cost = ITEMS[id].buy ?? 0, free = !doneToday(NEWYEAR, 'cup');
    body.append(h('div', 'muted', 'Pour a cup, then serve it to a friend for a New Year toast. Every friend you toast counts once.'));
    body.append(h('div', 'card row-card', itemIcon(id, 40), h('div', 'grow', h('b', '', ITEMS[id].name), h('div', 'muted', ITEMS[id].desc)), h('span', 'own', `own ${count(id)}`),
      btn(free ? 'Free cup' : `${cost} ${CURRENCY}`, () => {
        if (!firstTodayFor(NEWYEAR, 'cup') && !spend(cost)) { toast('Not enough pips yet.'); return; }
        addItem(id); festival.clink(); startAct('sip', 1.5);
        toast('Fizz! One Midnight Sparkle Cider, star side up 🥂');
        api.rerender();
      }, '', !free && state.coins < cost)));
    const drawn = doneToday(NEWYEAR, 'fortune');
    body.append(h('div', 'card row-card', itemIcon('fortune_star', 40), h('div', 'grow', h('b', '', 'Fortune tray'), h('div', 'muted', drawn ? `Today's fortune: "${fortune()}"` : 'Close your eyes and draw one. Once a day.')),
      btn(drawn ? 'Drawn' : 'Draw', () => {
        if (!firstTodayFor(NEWYEAR, 'fortune')) return;
        festival.chime(86);
        toast(`Your fortune: "${fortune()}"`);
        if (!eventFlag(NEWYEAR, 'charm')) { setEventFlag(NEWYEAR, 'charm'); grantEventItem(NEWYEAR, 'fortune_star'); } else earn(20);
        bumpEvent(NEWYEAR, 'fortunes', 1);
        api.rerender();
      }, '', drawn)));
  });
}
/** Today's fortune: the same one all day. */
const fortune = () => FORTUNES[[...dayStamp()].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % FORTUNES.length];

/** Serving a cup of sparkle cider to somebody new is a toast. */
bus.on('gift', (g: { villager: string; item: string }) => {
  if (g.item !== 'sparkle_cider' || !isEventActive(NEWYEAR) || eventFlag(NEWYEAR, `toast_${g.villager}`)) return;
  setEventFlag(NEWYEAR, `toast_${g.villager}`);
  festival.clink();
  const { x, z } = hero();
  twinkleAt(new THREE.Vector3(x, ground(x, z) + 1.4, z));
  toast('Clink! A New Year toast, one friend closer to midnight 🥂');
  bumpEvent(NEWYEAR, 'toasts', 1);
});

// ---------- the arch ----------
export function openArch() {
  if (busy()) return;
  const day = chapterOpen(NEWYEAR, 'day'), eve = isPeakDay(NEWYEAR) && !day, late = getClock().hour >= EVENING;
  openPanel('Midnight Star Arch ⭐', (body, api) => {
    const seen = hasClaimed(NEWYEAR, NEWYEAR_COUNTER);
    body.append(h('div', 'muted', day ? 'The bell is still humming from last night.' : 'Twelve little gold dots, one bell, and a star that lights up when everybody counts.'));
    const canCount = day || (eve && late);
    body.append(h('div', 'card row-card', h('span', 'ny-ico', '🎆'), h('div', 'grow', h('b', '', 'Midnight Countdown'), h('div', 'muted', canCount ? (day && !seen ? 'Slept through it? Everyone will happily do it again.' : 'Gather everyone and count down together.') : 'Friends gather once evening comes, from half past five.')),
      btn(day || seen ? 'Relive it' : 'Count down', () => { api.close(); startNewYear(); }, '', !canCount)));
    body.append(h('div', 'card row-card', h('span', 'ny-ico', '🌅'), h('div', 'grow', h('b', '', 'First Sunrise'), h('div', 'muted', day ? 'Lanterns, a quiet wish, and the first sun of the year.' : 'On New Year\'s Day, meet here for the first sunrise.')),
      btn('Watch', () => { api.close(); startNewYearDawn(); }, '', !day)));
  });
}

export const newYearSpots: EventSpot[] = [
  { id: 'ny-arch', rect: [46.1, 40.1, 50.9, 40.9], reach: 22, approach: [{ x: 48, y: 40 }, { x: 47, y: 40 }, { x: 49, y: 40 }], label: 'Midnight Star Arch', prompt: 'Look up at the clock', run: openArch },
  { id: 'ny-lanterns', rect: [43, 42, 44, 43], reach: 36, approach: [{ x: 43, y: 43 }, { x: 44, y: 42 }, { x: 42, y: 42 }], label: 'Wish Lanterns', prompt: 'Make a wish', run: openWishLanterns },
  { id: 'ny-launcher', rect: [53, 42, 54, 43], reach: 36, approach: [{ x: 53, y: 43 }, { x: 52, y: 42 }], label: 'Sky Launcher', prompt: 'Send up a rocket', run: openLauncher },
  { id: 'ny-cider', rect: [46, 45, 48, 46], reach: 40, approach: [{ x: 46, y: 46 }, { x: 47, y: 46 }, { x: 48, y: 45 }], label: 'Sparkle Cider & Charms', prompt: 'Visit the stall', run: openCiderStall },
];
